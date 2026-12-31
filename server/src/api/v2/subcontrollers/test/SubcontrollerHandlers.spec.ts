import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";

import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import {
  adoptESP32HandlerAsync,
  confirmESP32ProvisionedHandlerAsync,
  deleteSubcontrollerAsync,
  getSubcontrollerHandlerAsync,
  getSubcontrollerHotspotPasswordAsync,
  getSubcontrollerOnlineAsync,
  patchSubcontrollerHandlerAsync,
  postSubcontrollerHandlerAsync,
} from "../handlers/SubcontrollerHandlers";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { ISubcontrollersRepository } from "../../../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { MdnsService } from "../../../../system/MdnsService";
import { SensorList } from "../../../../sensors/list/SensorList";
import { OutputList } from "../../../../outputs/list/OutputList";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

const KEY_HEX = "a".repeat(64);

function esp32Row(overrides: Partial<SDBSubcontroller> = {}): SDBSubcontroller {
  return {
    id: 1,
    name: "Greenhouse",
    type: "ESP32",
    hostName: "sproot-a1b2c3.local",
    deviceKey: KEY_HEX,
    pendingDeviceKey: null,
    hotspotPassword: "hotspot-pass",
    pendingHotspotPassword: null,
    ...overrides,
  };
}

function setup(rows: SDBSubcontroller[] = [esp32Row()]) {
  const subcontrollers: sinon.SinonStubbedInstance<ISubcontrollersRepository> = {
    getAllAsync: sinon.stub<[], Promise<SDBSubcontroller[]>>().resolves(rows),
    addAsync: sinon.stub<[SDBSubcontroller], Promise<number>>().resolves(7),
    updateAsync: sinon.stub<[SDBSubcontroller], Promise<number>>().resolves(1),
    deleteAsync: sinon.stub<[number], Promise<number>>().resolves(1),
    setPendingDeviceKeyAsync: sinon.stub<[number, string, string], Promise<number>>().resolves(1),
    promotePendingDeviceKeyAsync: sinon.stub<[number, string], Promise<number>>().resolves(1),
    confirmPendingHotspotPasswordAsync: sinon.stub<[number, string], Promise<number>>().resolves(1),
  };
  const esp32Connections = sinon.createStubInstance(ESP32ConnectionRegistry);
  const mdnsService = sinon.createStubInstance(MdnsService);
  sinon.stub(mdnsService, "devices").get(() => [
    { name: "a", hostName: "sproot-a1b2c3.local", address: "10.0.0.2" },
    { name: "b", hostName: "sproot-ffffff", address: "10.0.0.2" },
  ]);
  const sensorList = { regenerateAsync: sinon.stub().resolves() };
  const outputList = { regenerateAsync: sinon.stub().resolves() };
  const services: Record<string, unknown> = {
    [DI_KEYS.SprootDB]: { subcontrollers },
    [DI_KEYS.ESP32Connections]: esp32Connections,
    [DI_KEYS.MdnsService]: mdnsService,
    [DI_KEYS.SensorList]: sensorList as unknown as SensorList,
    [DI_KEYS.OutputList]: outputList as unknown as OutputList,
  };
  const request = (params: Record<string, string> = {}, body: unknown = {}) =>
    ({
      app: { get: (key: string) => services[key] },
      params,
      body,
      originalUrl: "/api/v2/subcontrollers",
    }) as unknown as Request;
  const response = {
    locals: { defaultProperties: { timestamp: "now", requestId: "r" } },
  } as unknown as Response;
  return { subcontrollers, esp32Connections, sensorList, outputList, request, response };
}

function assertInternalServerError(result: SuccessResponse | ErrorResponse, message: string) {
  assert.deepEqual(result, {
    statusCode: 500,
    error: {
      name: "Internal Server Error",
      url: "/api/v2/subcontrollers",
      details: [message, "down"],
    },
    timestamp: "now",
    requestId: "r",
  });
}

describe("SubcontrollerHandlers.ts tests", function () {
  afterEach(() => sinon.restore());

  describe("getSubcontrollerHandlerAsync", function () {
    it("returns subcontrollers without their secrets, and unrecognized devices", async function () {
      const { request, response } = setup([
        esp32Row({ pendingDeviceKey: "b".repeat(64), pendingHotspotPassword: "pending-pass" }),
      ]);

      const result = (await getSubcontrollerHandlerAsync(request(), response)) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      const data = result.content!.data as {
        recognized: Record<string, unknown>[];
        unrecognized: { hostName: string }[];
      };
      assert.deepEqual(data.recognized, [
        { id: 1, name: "Greenhouse", type: "ESP32", hostName: "sproot-a1b2c3.local" },
      ]);
      assert.deepEqual(
        data.unrecognized.map((device) => device.hostName),
        ["sproot-ffffff"],
      );
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers } = setup();
      subcontrollers.getAllAsync.rejects(new Error("down"));

      const result = await getSubcontrollerHandlerAsync(request(), response);

      assertInternalServerError(result, "Failed to retrieve subcontrollers.");
    });
  });

  describe("getSubcontrollerOnlineAsync", function () {
    it("reports a connected device as online with its version and status", async function () {
      const { request, response, esp32Connections } = setup();
      const status = { state: "connected" as const, version: "1.2.0", since: "now" };
      esp32Connections.statusOf.returns(status);

      const result = (await getSubcontrollerOnlineAsync(
        request({ deviceId: "1" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.deepEqual(result.content!.data, { online: true, version: "1.2.0", status });
      assert.isTrue(esp32Connections.statusOf.calledOnceWith(1));
    });

    it("reports a device that is not connected as offline with the reason", async function () {
      const { request, response, esp32Connections } = setup();
      const status = { state: "oldFirmware" as const, since: "now" };
      esp32Connections.statusOf.returns(status);

      const result = (await getSubcontrollerOnlineAsync(
        request({ deviceId: "1" }),
        response,
      )) as SuccessResponse;

      assert.deepEqual(result.content!.data, { online: false, status });
    });

    it("reports a subcontroller without a connection as offline", async function () {
      const { request, response, esp32Connections } = setup();
      esp32Connections.statusOf.returns(undefined);

      const result = (await getSubcontrollerOnlineAsync(
        request({ deviceId: "1" }),
        response,
      )) as SuccessResponse;

      assert.deepEqual(result.content!.data, { online: false });
    });

    it("returns 404 for an unknown subcontroller", async function () {
      const { request, response } = setup();

      const result = await getSubcontrollerOnlineAsync(request({ deviceId: "99" }), response);

      assert.equal(result.statusCode, 404);
    });

    it("returns 503 when the database fails", async function () {
      const { request, response, subcontrollers } = setup();
      subcontrollers.getAllAsync.rejects(new Error("down"));

      const result = await getSubcontrollerOnlineAsync(request({ deviceId: "1" }), response);

      assert.equal(result.statusCode, 503);
    });
  });

  describe("getSubcontrollerHotspotPasswordAsync", function () {
    it("returns the hotspot password of the subcontroller", async function () {
      const { request, response } = setup();

      const result = (await getSubcontrollerHotspotPasswordAsync(
        request({ deviceId: "1" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.deepEqual(result.content!.data, { hotspotPassword: "hotspot-pass" });
    });

    it("returns null for a subcontroller that has not been adopted", async function () {
      const { request, response } = setup([esp32Row({ deviceKey: null, hotspotPassword: null })]);

      const result = (await getSubcontrollerHotspotPasswordAsync(
        request({ deviceId: "1" }),
        response,
      )) as SuccessResponse;

      assert.deepEqual(result.content!.data, { hotspotPassword: null });
    });

    it("returns 404 for an unknown subcontroller", async function () {
      const { request, response } = setup();

      const result = await getSubcontrollerHotspotPasswordAsync(
        request({ deviceId: "99" }),
        response,
      );

      assert.equal(result.statusCode, 404);
    });

    for (const deviceId of ["abc", "0", "1.5", ""]) {
      it(`returns 400 for the id "${deviceId}"`, async function () {
        const { request, response, subcontrollers } = setup();

        const result = (await getSubcontrollerHotspotPasswordAsync(
          request({ deviceId }),
          response,
        )) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.isTrue(subcontrollers.getAllAsync.notCalled);
      });
    }

    it("returns 503 when the database fails", async function () {
      const { request, response, subcontrollers } = setup();
      subcontrollers.getAllAsync.rejects(new Error("down"));

      const result = await getSubcontrollerHotspotPasswordAsync(
        request({ deviceId: "1" }),
        response,
      );

      assert.equal(result.statusCode, 503);
    });
  });

  describe("postSubcontrollerHandlerAsync", function () {
    it("adds a subcontroller without keys and builds its connection", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();

      const result = (await postSubcontrollerHandlerAsync(
        request({}, { name: "New", hostName: "sproot-000001" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 201);
      assert.deepEqual(result.content!.data, {
        id: 7,
        name: "New",
        hostName: "sproot-000001",
        type: "ESP32",
      });
      const added = subcontrollers.addAsync.firstCall.args[0];
      assert.isNull(added.deviceKey);
      assert.isNull(added.pendingDeviceKey);
      assert.isNull(added.hotspotPassword);
      assert.isTrue(esp32Connections.rebuildAsync.calledOnceWith(7));
    });

    it("returns 400 for missing fields", async function () {
      const { request, response, subcontrollers } = setup();

      const result = await postSubcontrollerHandlerAsync(request({}, {}), response);

      assert.equal(result.statusCode, 400);
      assert.isTrue(subcontrollers.addAsync.notCalled);
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();
      subcontrollers.addAsync.rejects(new Error("down"));

      const result = await postSubcontrollerHandlerAsync(
        request({}, { name: "New", hostName: "sproot-000001" }),
        response,
      );

      assertInternalServerError(result, "Failed to add subcontroller.");
      assert.isTrue(esp32Connections.rebuildAsync.notCalled);
    });
  });

  describe("patchSubcontrollerHandlerAsync", function () {
    it("renames a subcontroller and returns it without secrets, leaving its connection open", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup([
        esp32Row({ pendingDeviceKey: "b".repeat(64), pendingHotspotPassword: "pending-pass" }),
      ]);

      const result = (await patchSubcontrollerHandlerAsync(
        request({ deviceId: "1" }, { name: "Renamed" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.deepEqual(result.content!.data, {
        id: 1,
        name: "Renamed",
        type: "ESP32",
        hostName: "sproot-a1b2c3.local",
      });
      assert.equal(subcontrollers.updateAsync.firstCall.args[0].name, "Renamed");
      assert.isTrue(esp32Connections.rebuildAsync.notCalled);
      assert.isTrue(esp32Connections.removeAsync.notCalled);
    });

    it("returns 404 for an unknown subcontroller", async function () {
      const { request, response, esp32Connections } = setup();

      const result = await patchSubcontrollerHandlerAsync(
        request({ deviceId: "99" }, { name: "x" }),
        response,
      );

      assert.equal(result.statusCode, 404);
      assert.isTrue(esp32Connections.rebuildAsync.notCalled);
    });

    it("returns 400 for an invalid id or name", async function () {
      const { request, response } = setup();

      const invalidId = (await patchSubcontrollerHandlerAsync(
        request({ deviceId: "x" }, {}),
        response,
      )) as ErrorResponse;
      assert.equal(invalidId.statusCode, 400);
      assert.deepEqual(invalidId.error.details, ["Invalid 'id' parameter."]);
      assert.equal(
        (await patchSubcontrollerHandlerAsync(request({ deviceId: "1" }, { name: 5 }), response))
          .statusCode,
        400,
      );
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers } = setup();
      subcontrollers.updateAsync.rejects(new Error("down"));

      const result = await patchSubcontrollerHandlerAsync(
        request({ deviceId: "1" }, { name: "Renamed" }),
        response,
      );

      assertInternalServerError(result, "Failed to update subcontroller.");
    });
  });

  describe("deleteSubcontrollerAsync", function () {
    it("deletes a subcontroller and closes its connection", async function () {
      const { request, response, esp32Connections, sensorList, outputList } = setup();

      const result = await deleteSubcontrollerAsync(request({ deviceId: "1" }), response);

      assert.equal(result.statusCode, 200);
      assert.isTrue(esp32Connections.removeAsync.calledOnceWith(1));
      assert.isTrue(sensorList.regenerateAsync.calledOnce);
      assert.isTrue(outputList.regenerateAsync.calledOnce);
    });

    it("disposes the outputs of a connected device before closing its connection", async function () {
      const { request, response, esp32Connections, sensorList, outputList } = setup();
      esp32Connections.statusOf.returns({ state: "connected", since: "2026-12-16T00:00:00Z" });
      const calls: string[] = [];
      outputList.regenerateAsync.callsFake(async () => calls.push("outputs"));
      esp32Connections.removeAsync.callsFake(async () => {
        calls.push("remove");
      });

      const result = await deleteSubcontrollerAsync(request({ deviceId: "1" }), response);

      assert.equal(result.statusCode, 200);
      assert.isTrue(esp32Connections.statusOf.calledWith(1));
      assert.deepEqual(calls, ["outputs", "remove"]);
      assert.isTrue(esp32Connections.removeAsync.calledOnceWith(1));
      assert.isTrue(sensorList.regenerateAsync.calledOnce);
    });

    it("does not wait for the outputs of a device that is not connected", async function () {
      const { request, response, esp32Connections, outputList } = setup();
      esp32Connections.statusOf.returns({ state: "unreachable", since: "2026-12-16T00:00:00Z" });
      const calls: string[] = [];
      outputList.regenerateAsync.callsFake(async () => calls.push("outputs"));
      esp32Connections.removeAsync.callsFake(async () => {
        calls.push("remove");
      });

      const result = await deleteSubcontrollerAsync(request({ deviceId: "1" }), response);

      assert.equal(result.statusCode, 200);
      assert.deepEqual(calls, ["remove", "outputs"]);
    });

    it("returns 404 when nothing was deleted", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();
      subcontrollers.deleteAsync.resolves(0);

      const result = await deleteSubcontrollerAsync(request({ deviceId: "5" }), response);

      assert.equal(result.statusCode, 404);
      assert.isTrue(esp32Connections.removeAsync.notCalled);
    });

    it("returns 400 for an invalid id", async function () {
      const { request, response } = setup();

      const result = await deleteSubcontrollerAsync(request({ deviceId: "x" }), response);

      assert.equal(result.statusCode, 400);
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();
      subcontrollers.deleteAsync.rejects(new Error("down"));

      const result = await deleteSubcontrollerAsync(request({ deviceId: "1" }), response);

      assertInternalServerError(result, "Failed to delete subcontroller.");
      assert.isTrue(esp32Connections.removeAsync.notCalled);
    });
  });

  describe("adoptESP32HandlerAsync", function () {
    const validBody = { hostName: "sproot-000002", version: "1.0.0", protocol: PROTOCOL_VERSION };

    it("creates a subcontroller with a pending key and hotspot password", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();

      const result = (await adoptESP32HandlerAsync(
        request({}, { ...validBody, name: "Shed" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 201);
      const data = result.content!.data as { id: number; key: string; apPassword: string };
      assert.equal(data.id, 7);
      assert.match(data.key, /^[0-9a-f]{64}$/);
      assert.isAtLeast(data.apPassword.length, 8);
      assert.isAtMost(data.apPassword.length, 63);
      assert.deepEqual(subcontrollers.addAsync.firstCall.args[0], {
        name: "Shed",
        hostName: "sproot-000002.local",
        type: "ESP32",
        deviceKey: null,
        pendingDeviceKey: data.key,
        hotspotPassword: null,
        pendingHotspotPassword: data.apPassword,
      } as SDBSubcontroller);
      assert.isTrue(esp32Connections.rebuildAsync.calledOnceWith(7));
    });

    it("names a new subcontroller after its host name when no name is given", async function () {
      const { request, response, subcontrollers } = setup();

      await adoptESP32HandlerAsync(request({}, validBody), response);

      assert.equal(subcontrollers.addAsync.firstCall.args[0].name, "sproot-000002");
    });

    it("gives an existing subcontroller a new pending key", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();

      const result = (await adoptESP32HandlerAsync(
        request({}, { ...validBody, hostName: "sproot-a1b2c3" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      const data = result.content!.data as { id: number; key: string; apPassword: string };
      assert.equal(data.id, 1);
      assert.isTrue(
        subcontrollers.setPendingDeviceKeyAsync.calledOnceWith(1, data.key, data.apPassword),
      );
      assert.isTrue(subcontrollers.addAsync.notCalled);
      assert.isTrue(esp32Connections.rebuildAsync.calledOnceWith(1));
    });

    it("matches an existing subcontroller whether or not the host name ends in .local", async function () {
      for (const hostName of ["sproot-a1b2c3.local", "SPROOT-A1B2C3"]) {
        const { request, response, subcontrollers } = setup();

        const result = await adoptESP32HandlerAsync(
          request({}, { ...validBody, hostName }),
          response,
        );

        assert.equal(result.statusCode, 200, hostName);
        assert.isTrue(subcontrollers.setPendingDeviceKeyAsync.calledOnce, hostName);
      }
    });

    it("stores one .local suffix for a host name that already has it", async function () {
      const { request, response, subcontrollers } = setup();

      await adoptESP32HandlerAsync(
        request({}, { ...validBody, hostName: "sproot-000002.local" }),
        response,
      );

      assert.equal(subcontrollers.addAsync.firstCall.args[0].hostName, "sproot-000002.local");
      assert.equal(subcontrollers.addAsync.firstCall.args[0].name, "sproot-000002");
    });

    it("gives each adoption a different key", async function () {
      const { request, response } = setup();

      const first = (await adoptESP32HandlerAsync(
        request({}, validBody),
        response,
      )) as SuccessResponse;
      const second = (await adoptESP32HandlerAsync(
        request({}, validBody),
        response,
      )) as SuccessResponse;

      assert.notEqual(
        (first.content!.data as { key: string }).key,
        (second.content!.data as { key: string }).key,
      );
    });

    it("refuses a host name that belongs to another kind of subcontroller", async function () {
      const { request, response, subcontrollers } = setup([
        esp32Row({ type: "OTHER", hostName: "sproot-000002.local" }),
      ]);

      const result = await adoptESP32HandlerAsync(request({}, validBody), response);

      assert.equal(result.statusCode, 409);
      assert.isTrue(subcontrollers.setPendingDeviceKeyAsync.notCalled);
    });

    for (const [label, body] of [
      ["no body", undefined],
      ["missing host name", { version: "1.0.0", protocol: PROTOCOL_VERSION }],
      ["empty host name", { ...validBody, hostName: "" }],
      ["long host name", { ...validBody, hostName: "a".repeat(64) }],
      ["numeric host name", { ...validBody, hostName: 5 }],
      ["missing version", { hostName: "sproot-000002", protocol: PROTOCOL_VERSION }],
      ["long version", { ...validBody, version: "1".repeat(33) }],
      ["missing protocol", { hostName: "sproot-000002", version: "1.0.0" }],
      ["string protocol", { ...validBody, protocol: "1" }],
      ["fractional protocol", { ...validBody, protocol: 1.5 }],
      ["empty name", { ...validBody, name: "" }],
    ] as const) {
      it(`returns 400 for ${label}`, async function () {
        const { request, response, subcontrollers } = setup();

        const result = await adoptESP32HandlerAsync(request({}, body), response);

        assert.equal(result.statusCode, 400);
        assert.isTrue(subcontrollers.getAllAsync.notCalled);
      });
    }

    it("returns 400 naming both versions for another protocol", async function () {
      const { request, response } = setup();

      const result = (await adoptESP32HandlerAsync(
        request({}, { ...validBody, protocol: PROTOCOL_VERSION + 1 }),
        response,
      )) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.include(String(result.error.details), `protocol ${PROTOCOL_VERSION}`);
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers, esp32Connections } = setup();
      subcontrollers.getAllAsync.rejects(new Error("down"));

      const result = await adoptESP32HandlerAsync(request({}, validBody), response);

      assert.equal(result.statusCode, 500);
      assert.isTrue(esp32Connections.rebuildAsync.notCalled);
    });
  });

  describe("confirmESP32ProvisionedHandlerAsync", function () {
    const pendingRow = () =>
      esp32Row({ hotspotPassword: "old-pass", pendingHotspotPassword: "new-pass" });

    it("makes the pending hotspot password the hotspot password", async function () {
      const { request, response, subcontrollers } = setup([pendingRow()]);

      const result = (await confirmESP32ProvisionedHandlerAsync(
        request({ deviceId: "1" }, { apPassword: "new-pass" }),
        response,
      )) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.deepEqual(result.content!.data, { confirmed: true });
      assert.isTrue(
        subcontrollers.confirmPendingHotspotPasswordAsync.calledOnceWith(1, "new-pass"),
      );
    });

    it("returns 200 without a write when the password was already confirmed", async function () {
      const { request, response, subcontrollers } = setup([
        esp32Row({ hotspotPassword: "new-pass", pendingHotspotPassword: null }),
      ]);

      const result = await confirmESP32ProvisionedHandlerAsync(
        request({ deviceId: "1" }, { apPassword: "new-pass" }),
        response,
      );

      assert.equal(result.statusCode, 200);
      assert.isTrue(subcontrollers.confirmPendingHotspotPasswordAsync.notCalled);
    });

    it("returns 409 when the password is not the pending one", async function () {
      const { request, response, subcontrollers } = setup([pendingRow()]);
      subcontrollers.confirmPendingHotspotPasswordAsync.resolves(0);

      const result = (await confirmESP32ProvisionedHandlerAsync(
        request({ deviceId: "1" }, { apPassword: "superseded-pass" }),
        response,
      )) as ErrorResponse;

      assert.equal(result.statusCode, 409);
      assert.include(result.error.details[0], "newer setup");
    });

    it("returns 404 for an unknown subcontroller", async function () {
      const { request, response, subcontrollers } = setup([pendingRow()]);

      const result = await confirmESP32ProvisionedHandlerAsync(
        request({ deviceId: "99" }, { apPassword: "new-pass" }),
        response,
      );

      assert.equal(result.statusCode, 404);
      assert.isTrue(subcontrollers.confirmPendingHotspotPasswordAsync.notCalled);
    });

    it("returns 400 for an invalid id or a missing password", async function () {
      const { request, response, subcontrollers } = setup([pendingRow()]);

      for (const [params, body] of [
        [{ deviceId: "x" }, { apPassword: "new-pass" }],
        [{ deviceId: "0" }, { apPassword: "new-pass" }],
        [{ deviceId: "1" }, {}],
        [{ deviceId: "1" }, { apPassword: "" }],
        [{ deviceId: "1" }, { apPassword: 5 }],
      ] as const) {
        const result = await confirmESP32ProvisionedHandlerAsync(
          request(params as Record<string, string>, body),
          response,
        );
        assert.equal(result.statusCode, 400, JSON.stringify({ params, body }));
      }
      assert.isTrue(subcontrollers.confirmPendingHotspotPasswordAsync.notCalled);
    });

    it("returns 500 when the database fails", async function () {
      const { request, response, subcontrollers } = setup([pendingRow()]);
      subcontrollers.confirmPendingHotspotPasswordAsync.rejects(new Error("down"));

      const result = await confirmESP32ProvisionedHandlerAsync(
        request({ deviceId: "1" }, { apPassword: "new-pass" }),
        response,
      );

      assert.equal(result.statusCode, 500);
    });
  });
});
