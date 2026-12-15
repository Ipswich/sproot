import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";

import {
  firmwareDownloadUrl,
  getESP32FirmwareBinaryAsync,
  getESP32FirmwareUpdateStatusAsync,
  getESP32ManifestAsync,
  updateESP32FirmwareOTAAsync,
} from "../handlers/ESP32Handlers";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { FirmwareUpdateStatus } from "@sproot/common/esp32/FirmwareUpdate";
import { ESP32ConnectionRegistry } from "../../../../esp32/ESP32ConnectionRegistry";
import { ESP32RequestError } from "../../../../esp32/ESP32Connection";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { FirmwareManager } from "../../../../system/FirmwareManager";
import { ErrorResponse, SuccessResponse } from "@sproot/api/v2/Responses";
import { createReadStream } from "fs";

describe("ESP32Handlers.ts tests", function () {
  describe("getESP32ManifestAsync", function () {
    let sandbox: sinon.SinonSandbox;

    beforeEach(() => {
      sandbox = sinon.createSandbox();
    });

    afterEach(() => {
      sandbox.restore();
    });

    it("returns 200 and manifest data when FirmwareManager resolves", async () => {
      const fakeManifest = {
        version: "v1.0.0",
        path: "/firmware/esp32/firmware.bin",
        sha256: "abc123",
      };
      sandbox
        .stub(FirmwareManager.ESP32, "getESP32ManifestAsync")
        .resolves(JSON.stringify(fakeManifest));

      const req = {
        originalUrl: "/api/v2/subcontrollers/firmwareesp32/manifest",
      };

      const res = {
        locals: {
          defaultProperties: {
            requestId: "req-123",
            timestamp: "2023-01-01T00:00:00Z",
          },
        },
      };

      const result = (await getESP32ManifestAsync(
        req as Request,
        res as unknown as Response,
      )) as SuccessResponse;

      assert.isObject(result, "result should be an object");
      assert.strictEqual(result.statusCode, 200, "statusCode should be 200");
      assert.deepEqual(result.content?.data, JSON.stringify(fakeManifest));
      assert.equal(result.requestId, "req-123");
      assert.equal(result.timestamp, "2023-01-01T00:00:00Z");
    });

    it("returns 500 and error details when FirmwareManager throws", async () => {
      const err = new Error("ERROR!");
      sandbox.stub(FirmwareManager.ESP32, "getESP32ManifestAsync").rejects(err);

      const req = {
        originalUrl: "/api/v2/subcontrollers/firmwareesp32/manifest",
      };

      const res = {
        locals: {
          defaultProperties: {
            requestId: "req-123",
            timestamp: "2023-01-01T00:00:00Z",
          },
        },
      };

      const result = (await getESP32ManifestAsync(
        req as Request,
        res as unknown as Response,
      )) as ErrorResponse;

      assert.strictEqual(result.statusCode, 500, "statusCode should be 500");
      assert.strictEqual(result.error.name, "Internal Server Error");
      assert.strictEqual(result.error.url, req.originalUrl);
      assert.equal(result.error.details[0], `Failed to retrieve ESP32 manifest: ${err.message}`);
      assert.equal(result.requestId, "req-123");
      assert.equal(result.timestamp, "2023-01-01T00:00:00Z");
    });
  });

  describe("getESP32FirmwareBinaryAsync", function () {
    let req: Partial<Request>;
    let res: Partial<Response>;
    let sendSpy: sinon.SinonSpy;
    let jsonSpy: sinon.SinonSpy;
    let statusStub: sinon.SinonStub;
    let setHeaderSpy: sinon.SinonSpy;
    this.beforeEach(function () {
      sendSpy = sinon.spy();
      jsonSpy = sinon.spy();
      statusStub = sinon.stub().returns({ send: sendSpy, json: jsonSpy });
      setHeaderSpy = sinon.spy();

      req = {
        app: {},
        originalUrl: "/api/v2/subcontrollers/firmwareesp32/firmware.bin",
      } as unknown as Request;

      res = {
        status: statusStub,
        setHeader: setHeaderSpy,
        locals: {
          defaultProperties: { requestId: "test-id" },
        },
        on: sinon.stub(),
        once: sinon.stub(),
        emit: sinon.stub(),
      };
    });

    afterEach(function () {
      sinon.restore();
    });

    it("returns 200 and streams data when FirmwareManager resolves", async () => {
      const mockBinary = createReadStream("path/to/mock/binary.bin");
      sinon
        .stub(FirmwareManager.ESP32, "getESP32FirmwareBinaryAsync")
        .resolves({ stream: mockBinary, size: 80 });

      await getESP32FirmwareBinaryAsync(req as Request, res as Response);

      assert.isTrue(setHeaderSpy.calledWith("Content-Type", "application/octet-stream"));
      assert.isTrue(setHeaderSpy.calledWith("Content-Length", "80"));
      assert.isTrue(
        setHeaderSpy.calledWith("Content-Disposition", "attachment; filename=firmware.bin"),
      );
    });

    it("returns 500 and error details when FirmwareManager throws", async () => {
      const err = new Error("ERROR!");
      sinon.stub(FirmwareManager.ESP32, "getESP32FirmwareBinaryAsync").rejects(err);

      await getESP32FirmwareBinaryAsync(req as Request, res as Response);

      assert.strictEqual(statusStub.calledWith(500), true);
      assert.strictEqual(jsonSpy.calledOnce, true);

      const jsonResponse = jsonSpy.getCall(0).args[0];
      assert.strictEqual(jsonResponse.statusCode, 500);
      assert.strictEqual(jsonResponse.error.name, "Internal Server Error");
      assert.strictEqual(jsonResponse.error.url, req.originalUrl);
      assert.equal(jsonResponse.error.details[0], `Failed to retrieve ESP32: ${err.message}`);
      assert.equal(jsonResponse.requestId, "test-id");
    });
  });

  describe("firmware updates over the network", function () {
    const SHA256 = "f86d97e3b92b8503922fa3ae000f2395d4aee8369d234f7e4f43139e5377cfcd";
    const MANIFEST = {
      version: "v0.0.6",
      path: "/api/v2/subcontrollers/firmware/esp32/binary",
      size: 1092288,
      sha256: SHA256,
    };
    const ESP32: SDBSubcontroller = {
      id: 1,
      name: "Greenhouse",
      type: "ESP32",
      hostName: "sproot-a1b2.local",
      deviceKey: "11".repeat(32),
      pendingDeviceKey: null,
      hotspotPassword: null,
    };
    const CONNECTED: ConnectionStatus = {
      state: "connected",
      version: "v0.0.5",
      since: "2026-12-14T00:00:00.000Z",
    };
    const UPDATING: FirmwareUpdateStatus = {
      state: "updating",
      version: "v0.0.6",
      received: 0,
      size: 1092288,
      since: "2026-12-14T00:00:01.000Z",
    };

    let getAllAsync: sinon.SinonStub<[], Promise<SDBSubcontroller[]>>;
    let registry: {
      statusOf: sinon.SinonStub<[number], ConnectionStatus | undefined>;
      updateStatusOf: sinon.SinonStub<[number], FirmwareUpdateStatus | undefined>;
      startUpdateAsync: sinon.SinonStub<
        Parameters<ESP32ConnectionRegistry["startUpdateAsync"]>,
        Promise<void>
      >;
    };
    let manifestStub: sinon.SinonStub;

    beforeEach(function () {
      getAllAsync = sinon
        .stub<[], Promise<SDBSubcontroller[]>>()
        .resolves([ESP32, { ...ESP32, id: 2, type: "OTHER", hostName: "other.local" }]);
      registry = {
        statusOf: sinon.stub<[number], ConnectionStatus | undefined>().returns(CONNECTED),
        updateStatusOf: sinon.stub<[number], FirmwareUpdateStatus | undefined>().returns(UPDATING),
        startUpdateAsync: sinon
          .stub<Parameters<ESP32ConnectionRegistry["startUpdateAsync"]>, Promise<void>>()
          .resolves(),
      };
      manifestStub = sinon
        .stub(FirmwareManager.ESP32, "getESP32ManifestAsync")
        .resolves(MANIFEST as unknown as string);
    });

    afterEach(function () {
      sinon.restore();
    });

    function makeRequest(deviceId: string, headers: Record<string, string> = {}): Request {
      const services: Record<string, unknown> = {
        [DI_KEYS.SprootDB]: { subcontrollers: { getAllAsync } },
        [DI_KEYS.ESP32Connections]: registry,
      };
      const lowerHeaders: Record<string, string> = { host: "sproot.local:3000" };
      for (const [name, value] of Object.entries(headers)) {
        lowerHeaders[name.toLowerCase()] = value;
      }
      return {
        params: { deviceId },
        originalUrl: `/api/v2/subcontrollers/firmware/esp32/ota-update/${deviceId}`,
        app: { get: (key: string) => services[key] },
        get: (name: string) => lowerHeaders[name.toLowerCase()],
      } as unknown as Request;
    }

    const response = {
      locals: { defaultProperties: { requestId: "req-1", timestamp: "2026-12-14T00:00:00Z" } },
    } as unknown as Response;

    async function updateAsync(deviceId = "1", headers: Record<string, string> = {}) {
      return updateESP32FirmwareOTAAsync(makeRequest(deviceId, headers), response);
    }

    function details(result: SuccessResponse | ErrorResponse): string {
      return (result as ErrorResponse).error.details[0]!;
    }

    describe("updateESP32FirmwareOTAAsync", function () {
      it("returns 202 and sends the manifest's size and SHA-256 with a URL to this server", async function () {
        const result = (await updateAsync()) as SuccessResponse;

        assert.equal(result.statusCode, 202);
        assert.equal(result.requestId, "req-1");
        assert.deepEqual(result.content?.data, {
          message: "Updating sproot-a1b2.local to v0.0.6.",
          update: UPDATING,
        });
        assert.isTrue(
          registry.startUpdateAsync.calledOnceWith(
            1,
            {
              url: "http://sproot.local:3000/api/v2/subcontrollers/firmware/esp32/binary",
              size: 1092288,
              sha256: SHA256,
            },
            "v0.0.6",
          ),
        );
      });

      it("updates a device whose version does not parse", async function () {
        registry.statusOf.returns({ ...CONNECTED, version: "dev" });
        assert.equal((await updateAsync()).statusCode, 202);
        registry.statusOf.returns({ state: "connected", since: CONNECTED.since });
        assert.equal((await updateAsync()).statusCode, 202);
      });

      it("returns 400 for an invalid id", async function () {
        for (const id of ["abc", "0", "-1", "1.5"]) {
          const result = await updateAsync(id);
          assert.equal(result.statusCode, 400, id);
          assert.equal(details(result), "Invalid 'deviceId' parameter.");
        }
        assert.isTrue(registry.startUpdateAsync.notCalled);
      });

      it("returns 503 when the database fails", async function () {
        getAllAsync.rejects(new Error("down"));
        const result = await updateAsync();
        assert.equal(result.statusCode, 503);
        assert.equal(details(result), "Database connection failed.");
      });

      it("returns 404 for a subcontroller that does not exist", async function () {
        const result = await updateAsync("9");
        assert.equal(result.statusCode, 404);
        assert.equal(details(result), "Subcontroller with id 9 not found.");
      });

      it("returns 400 for a subcontroller that is not an ESP32", async function () {
        const result = await updateAsync("2");
        assert.equal(result.statusCode, 400);
        assert.equal(details(result), "Subcontroller with id 2 is not an ESP32.");
      });

      it("explains each way the device can be without a connection", async function () {
        const cases: [ConnectionStatus | undefined, number, string, string][] = [
          [
            { state: "handshakeFailed", detail: "wrong key", since: CONNECTED.since },
            502,
            "Handshake Failed",
            "sproot-a1b2.local refused Sproot's key: wrong key. Set it up over USB again.",
          ],
          [
            { state: "oldFirmware", since: CONNECTED.since },
            409,
            "Conflict",
            "sproot-a1b2.local runs firmware from before the encrypted connection. Flash it over USB.",
          ],
          [
            { state: "notAdopted", since: CONNECTED.since },
            409,
            "Conflict",
            "sproot-a1b2.local has not been set up. Set it up over USB.",
          ],
          [
            { state: "unreachable", detail: "no mDNS", since: CONNECTED.since },
            503,
            "Device Not Connected",
            "sproot-a1b2.local is not connected (unreachable: no mDNS).",
          ],
          [
            { state: "connecting", since: CONNECTED.since },
            503,
            "Device Not Connected",
            "sproot-a1b2.local is not connected (connecting).",
          ],
          [
            undefined,
            503,
            "Device Not Connected",
            "sproot-a1b2.local is not connected (no connection).",
          ],
        ];
        for (const [status, statusCode, name, detail] of cases) {
          registry.statusOf.returns(status);
          const result = (await updateAsync()) as ErrorResponse;
          assert.equal(result.statusCode, statusCode, status?.state);
          assert.equal(result.error.name, name);
          assert.equal(details(result), detail);
        }
        assert.isTrue(registry.startUpdateAsync.notCalled);
      });

      it("returns 500 when the manifest cannot be read", async function () {
        manifestStub.rejects(new Error("ENOENT: no such file"));
        const result = await updateAsync();
        assert.equal(result.statusCode, 500);
        assert.equal(details(result), "Failed to read the firmware manifest: ENOENT: no such file");
        assert.isTrue(registry.startUpdateAsync.notCalled);
      });

      it("returns 500 when the manifest is malformed", async function () {
        const cases: [unknown, string][] = [
          [{ ...MANIFEST, sha256: undefined }, "sha256 must be 64 hex characters"],
          [{ ...MANIFEST, size: undefined }, "size must be an integer from 1 to 1966080"],
          [{ ...MANIFEST, version: "latest" }, "version must look like v1.2.3"],
          ["not json", "the manifest is not a JSON object"],
        ];
        for (const [manifest, message] of cases) {
          manifestStub.resolves(manifest);
          const result = await updateAsync();
          assert.equal(result.statusCode, 500);
          assert.equal(details(result), `The firmware manifest is malformed: ${message}.`);
        }
        assert.isTrue(registry.startUpdateAsync.notCalled);
      });

      it("returns 409 when the device already runs the published version or a newer one", async function () {
        for (const version of ["v0.0.6", "v0.1.0"]) {
          registry.statusOf.returns({ ...CONNECTED, version });
          const result = await updateAsync();
          assert.equal(result.statusCode, 409);
          assert.equal(
            details(result),
            `sproot-a1b2.local already runs ${version}, and Sproot has v0.0.6.`,
          );
        }
        assert.isTrue(registry.startUpdateAsync.notCalled);
      });

      it("returns 400 without a usable Host header", async function () {
        for (const host of ["", "bad host"]) {
          const result = await updateAsync("1", { host });
          assert.equal(result.statusCode, 400);
          assert.equal(details(result), "The request's Host header does not name this server.");
        }
      });

      it("maps the device's replies and connection failures to API errors", async function () {
        const cases: [Error, number, string, string][] = [
          [
            new ESP32RequestError("busy", "An update is already in progress"),
            409,
            "Conflict",
            "An update is already in progress",
          ],
          [
            new ESP32RequestError("timeout", "update to sproot-a1b2.local timed out after 5000 ms"),
            504,
            "Gateway Timeout",
            "update to sproot-a1b2.local timed out after 5000 ms",
          ],
          [
            new ESP32RequestError("invalid_params", "url must be an http or https URL"),
            502,
            "Firmware Update Failed",
            "sproot-a1b2.local refused the update: invalid_params: url must be an http or https URL",
          ],
          [
            new ESP32RequestError("device_error", "Could not start the update task"),
            502,
            "Firmware Update Failed",
            "sproot-a1b2.local refused the update: device_error: Could not start the update task",
          ],
          [
            new Error("something else"),
            500,
            "Internal Server Error",
            "Failed to start the firmware update: something else",
          ],
        ];
        for (const [error, statusCode, name, detail] of cases) {
          registry.startUpdateAsync.rejects(error);
          const result = (await updateAsync()) as ErrorResponse;
          assert.equal(result.statusCode, statusCode, detail);
          assert.equal(result.error.name, name);
          assert.equal(details(result), detail);
        }
      });

      it("reports the connection's state when it drops while starting the update", async function () {
        registry.statusOf
          .onFirstCall()
          .returns(CONNECTED)
          .onSecondCall()
          .returns({ state: "connecting", detail: "reconnecting", since: CONNECTED.since });
        registry.startUpdateAsync.rejects(new ESP32RequestError("disconnected", "closed"));
        const result = await updateAsync();
        assert.equal(result.statusCode, 503);
        assert.equal(
          details(result),
          "sproot-a1b2.local is not connected (connecting: reconnecting).",
        );
      });
    });

    describe("getESP32FirmwareUpdateStatusAsync", function () {
      it("returns 200 and the device's update status", async function () {
        const result = (await getESP32FirmwareUpdateStatusAsync(
          makeRequest("1"),
          response,
        )) as SuccessResponse;
        assert.equal(result.statusCode, 200);
        assert.deepEqual(result.content?.data, UPDATING);
        assert.isTrue(registry.updateStatusOf.calledOnceWith(1));
      });

      it("returns idle for an ESP32 without a connection", async function () {
        registry.updateStatusOf.returns(undefined);
        const result = (await getESP32FirmwareUpdateStatusAsync(
          makeRequest("1"),
          response,
        )) as SuccessResponse;
        assert.equal(result.statusCode, 200);
        assert.equal((result.content?.data as FirmwareUpdateStatus).state, "idle");
      });

      it("returns 404, 400 and 503 like the update trigger", async function () {
        assert.equal(
          (await getESP32FirmwareUpdateStatusAsync(makeRequest("9"), response)).statusCode,
          404,
        );
        assert.equal(
          (await getESP32FirmwareUpdateStatusAsync(makeRequest("x"), response)).statusCode,
          400,
        );
        assert.equal(
          (await getESP32FirmwareUpdateStatusAsync(makeRequest("2"), response)).statusCode,
          400,
        );
        getAllAsync.rejects(new Error("down"));
        assert.equal(
          (await getESP32FirmwareUpdateStatusAsync(makeRequest("1"), response)).statusCode,
          503,
        );
      });
    });

    describe("firmwareDownloadUrl", function () {
      it("keeps the host and port the request came in on", function () {
        assert.equal(
          firmwareDownloadUrl(makeRequest("1", { host: "192.168.1.10:3000" }), "/f.bin"),
          "http://192.168.1.10:3000/f.bin",
        );
        assert.equal(
          firmwareDownloadUrl(makeRequest("1", { host: "sproot.local" }), "/f.bin"),
          "http://sproot.local/f.bin",
        );
        assert.equal(
          firmwareDownloadUrl(makeRequest("1", { host: "[fe80::1]:8080" }), "/f.bin"),
          "http://[fe80::1]:8080/f.bin",
        );
      });

      it("uses the gateway's plain HTTP port for a request that came in over HTTPS", function () {
        assert.equal(
          firmwareDownloadUrl(
            makeRequest("1", { host: "sproot.local:8443", "X-Forwarded-Proto": "https" }),
            "/f.bin",
          ),
          "http://sproot.local/f.bin",
        );
        assert.equal(
          firmwareDownloadUrl(
            makeRequest("1", { host: "sproot.local", "X-Forwarded-Proto": "https, http" }),
            "/f.bin",
          ),
          "http://sproot.local/f.bin",
        );
      });

      it("returns null without a usable host", function () {
        assert.isNull(firmwareDownloadUrl(makeRequest("1", { host: "" }), "/f.bin"));
        assert.isNull(firmwareDownloadUrl(makeRequest("1", { host: "a b" }), "/f.bin"));
      });
    });
  });
});
