import { Request, Response } from "express";
import { assert } from "chai";
import { OutputList } from "../../../../outputs/list/OutputList";
import { ControlMode, IOutputBase } from "../../../../outputs/base/IOutputBase";
import { addAsync, deleteAsync, get, updateAsync } from "../handlers/OutputHandlers";
import { toOutputResponse } from "../toOutputResponse";

import { OutputConfiguration } from "../../../../outputs/OutputConfiguration";
import sinon from "sinon";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { Models } from "@sproot/common/outputs/Models";
import { DeviceZoneNotFoundError } from "../../../../database/repositories/device-zones/IDeviceZonesRepository";
import { SubcontrollerNotFoundError } from "../../../../database/repositories/subcontrollers/ISubcontrollersRepository";

const LOG_TIME = "2026-05-10T12:00:00.000Z";
const LIVE_VALUES = {
  state: {
    controlMode: ControlMode.manual,
    manual: { controlMode: ControlMode.manual, value: 100, logTime: new Date(LOG_TIME) },
    automatic: { controlMode: ControlMode.automatic, value: 0, logTime: new Date(LOG_TIME) },
  } as IOutputBase["state"],
  actionWarnings: [],
  triggeredBy: [],
  activeConflict: null,
  power: null,
};
const existingOutput = (
  values: Partial<OutputConfiguration> = {},
): IOutputBase & OutputConfiguration => ({
  ...LIVE_VALUES,
  id: 1,
  model: Models.PCA9685,
  subcontrollerId: null,
  address: "0x40",
  name: "test output",
  pin: "0",
  deviceZoneId: 3,
  parentOutputId: null,
  isPwm: false,
  isInvertedPwm: false,
  color: "#FF0000",
  automationTimeout: 60,
  failsafeValue: 0,
  ...values,
});

describe("OutputHandlers.ts tests", () => {
  describe("get", () => {
    let outputList: sinon.SinonStubbedInstance<OutputList>;
    const outputData: Record<string, IOutputBase> = {
      1: existingOutput(),
      2: existingOutput({ id: 2, name: "test output 2", pin: "1" }),
    };
    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    beforeEach(() => {
      outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputData").value(outputData);
    });
    afterEach(() => {
      sinon.restore();
    });

    it("should return a 200 and one output", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => outputList,
        },
        params: { outputId: 1 },
      } as unknown as Request;

      const success = get(mockRequest, mockResponse) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal((success.content?.data as Array<OutputConfiguration>).length, 1);
      assert.deepEqual(success.content?.data, [toOutputResponse(outputData[1]!)]);
    });

    it("should return a 200 and all outputs", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => outputList,
        },
        params: {},
      } as unknown as Request;

      const success = get(mockRequest, mockResponse) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(
        (success.content?.data as Array<OutputConfiguration>).length,
        Object.keys(outputData).length,
      );
      assert.deepEqual(success.content?.data, Object.values(outputData).map(toOutputResponse));
    });

    it("should return a 404 and a 'Not Found' error", () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => outputList,
        },
        originalUrl: "/api/v2/outputs/-1",
        params: { outputId: -1 },
      } as unknown as Request;

      const error = get(mockRequest, mockResponse) as ErrorResponse;

      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/outputs/-1");
      assert.equal(error.error["details"].at(0), "Output with ID -1 not found.");
    });
  });

  describe("addAsync", () => {
    let outputList: sinon.SinonStubbedInstance<OutputList>;
    beforeEach(() => {
      outputList = sinon.createStubInstance(OutputList);
      outputList.addOutputAsync.resolves(1);
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 201 and add a new output", async () => {
      const newOutput = {
        id: 1,
        model: Models.PCA9685,
        address: "0x40",
        name: "test output",
        pin: "0",
        isPwm: true,
        isInvertedPwm: true,
        color: "#FF0000",
        automationTimeout: 60,
        failsafeValue: 0,
        subcontrollerId: null,
      } as OutputConfiguration;

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        body: newOutput,
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.deepEqual(success.content?.data, {
        ...newOutput,
        deviceZoneId: null,
        parentOutputId: null,
      });
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(outputList.addOutputAsync.calledOnce);
      assert.deepInclude(outputList.addOutputAsync.firstCall.args[0], {
        model: Models.PCA9685,
        address: "0x40",
        name: "test output",
        pin: "0",
        isPwm: true,
        isInvertedPwm: true,
        color: "#FF0000",
        automationTimeout: 60,
        failsafeValue: 0,
        subcontrollerId: null,
        deviceZoneId: null,
        parentOutputId: null,
      });
    });

    const validOutputBody = {
      model: Models.PCA9685,
      address: "0x40",
      name: "test output",
      pin: "0",
      isPwm: false,
      isInvertedPwm: false,
      color: "#FF0000",
      automationTimeout: 60,
    };

    it("should keep the device zone sent as a string or a number", async () => {
      for (const sentZoneId of ["2", 2]) {
        const mockRequest = {
          app: {
            get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
          },
          body: { ...validOutputBody, deviceZoneId: sentZoneId },
        } as unknown as Request;

        const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(success.statusCode, 201);
        assert.strictEqual(outputList.addOutputAsync.lastCall.args[0].deviceZoneId, 2);
      }
    });

    it("should store no device zone when the zone is cleared", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        body: { ...validOutputBody, deviceZoneId: null },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.isNull(outputList.addOutputAsync.firstCall.args[0].deviceZoneId);
    });

    it("should store a failsafe value of off when none is sent, and keep null or a value", async () => {
      for (const [sent, stored] of [
        [undefined, 0],
        [null, null],
        [75, 75],
      ] as const) {
        const mockRequest = {
          app: {
            get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
          },
          body: { ...validOutputBody, failsafeValue: sent },
        } as unknown as Request;

        const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(success.statusCode, 201);
        assert.strictEqual(outputList.addOutputAsync.lastCall.args[0].failsafeValue, stored);
      }
    });

    it("should return a 400 for an ESP32 model without a subcontroller", async () => {
      const mockRequest = {
        app: { get: () => outputList },
        body: { ...validOutputBody, model: Models.ESP32_PCA9685, subcontrollerId: null },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["Missing required field: subcontrollerId"]);
      assert.isTrue(outputList.addOutputAsync.notCalled);
    });

    it("should return a 400 for a blank name", async () => {
      const mockRequest = {
        app: { get: () => outputList },
        originalUrl: "/api/v2/outputs",
        body: { ...validOutputBody, name: " " },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["name must not be empty"]);
      assert.isTrue(outputList.addOutputAsync.notCalled);
    });

    it("should return a 400 for a blank address", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        body: { ...validOutputBody, address: " " },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["Missing required field: address"]);
      assert.isTrue(outputList.addOutputAsync.notCalled);
    });

    it("should accept an empty address for an output group", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        body: { ...validOutputBody, model: Models.OUTPUT_GROUP, address: "", pin: "" },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.isTrue(outputList.addOutputAsync.calledOnce);
    });

    it("should return a 400 for a device zone that does not exist", async () => {
      const mockRequest = {
        app: { get: () => outputList },
        originalUrl: "/api/v2/outputs",
        body: {
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          automationTimeout: 60,
          color: "#FF0000",
          deviceZoneId: 9,
        },
      } as unknown as Request;
      outputList.addOutputAsync.rejects(new DeviceZoneNotFoundError(9));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], ["Device zone with ID 9 not found."]);
    });

    it("should return a 400 for a subcontroller that does not exist", async () => {
      const mockRequest = {
        app: { get: () => outputList },
        originalUrl: "/api/v2/outputs",
        body: {
          model: Models.ESP32_PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          automationTimeout: 60,
          color: "#FF0000",
          subcontrollerId: 9,
        },
      } as unknown as Request;
      outputList.addOutputAsync.rejects(new SubcontrollerNotFoundError(9));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], ["Subcontroller with ID 9 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const newOutput = {
        model: Models.PCA9685,
        address: "0x40",
        name: "test output",
        pin: "0",
        isPwm: true,
        isInvertedPwm: true,
        automationTimeout: 60,
        color: "#FF0000",
      } as OutputConfiguration;

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        params: { outputId: 1 },
        body: newOutput,
      } as unknown as Request;

      outputList.addOutputAsync.rejects(new Error("DB Error"));

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], ["Failed to add output to database.", "DB Error"]);
      assert.isTrue(outputList.addOutputAsync.calledOnce);
    });
  });

  describe("updateAsync", () => {
    let outputList: sinon.SinonStubbedInstance<OutputList>;
    beforeEach(() => {
      outputList = sinon.createStubInstance(OutputList);
      outputList.updateOutputAsync.resolves();
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 200 and update an existing output", async () => {
      const updatedOutput = { 1: existingOutput() };
      sinon.stub(outputList, "outputData").value(updatedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        params: { outputId: 1 },
        body: updatedOutput,
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.deepEqual(success.content?.data, toOutputResponse(updatedOutput[1]));
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(outputList.updateOutputAsync.calledOnceWithExactly(updatedOutput[1]));
    });

    it("should allow nullable relationship fields to be cleared", async () => {
      const groupedOutput = existingOutput({ parentOutputId: 7 });
      sinon.stub(outputList, "outputData").value({ 1: groupedOutput });

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        params: { outputId: 1 },
        body: {
          deviceZoneId: null,
          parentOutputId: null,
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isTrue(outputList.updateOutputAsync.calledOnce);
      assert.deepEqual(outputList.updateOutputAsync.firstCall.args[0], {
        ...groupedOutput,
        deviceZoneId: null,
        parentOutputId: null,
      });
    });

    const updateRequest = (body: Record<string, unknown>) =>
      ({
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs/1",
        params: { outputId: "1" },
        body,
      }) as unknown as Request;

    it("should keep the device zone when it is not sent", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingOutput() });

      const success = (await updateAsync(
        updateRequest({ name: "renamed" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId, 3);
    });

    it("should return a 400 for a blank name", async () => {
      const output = existingOutput();
      sinon.stub(outputList, "outputData").value({ 1: output });

      const error = (await updateAsync(
        updateRequest({ name: " " }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["name must not be empty"]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
      assert.deepEqual(output, existingOutput());
    });

    const existingHostedOutput = () =>
      existingOutput({ model: Models.ESP32_PCA9685, subcontrollerId: 7, pin: "2" });

    it("should keep the host and pin when they are not sent", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingHostedOutput() });

      const success = await updateAsync(updateRequest({ name: "renamed" }), mockResponse);

      assert.equal(success.statusCode, 200);
      const updated = outputList.updateOutputAsync.firstCall.args[0];
      assert.strictEqual(updated.subcontrollerId, 7);
      assert.strictEqual(updated.pin, "2");
    });

    it("should move the output to another host", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingHostedOutput() });

      const success = await updateAsync(updateRequest({ subcontrollerId: 8 }), mockResponse);

      assert.equal(success.statusCode, 200);
      assert.strictEqual(outputList.updateOutputAsync.firstCall.args[0].subcontrollerId, 8);
    });

    for (const [sent, host] of Object.entries({
      "not sent": {},
      "sent as null": { subcontrollerId: null },
      "sent with its old value": { subcontrollerId: 7 },
    })) {
      it(`should drop a host the new model does not use when ${sent}`, async () => {
        sinon.stub(outputList, "outputData").value({ 1: existingHostedOutput() });

        const success = (await updateAsync(
          updateRequest({ model: Models.PCA9685, ...host }),
          mockResponse,
        )) as SuccessResponse;

        assert.equal(success.statusCode, 200);
        const expected = {
          ...existingHostedOutput(),
          model: Models.PCA9685,
          subcontrollerId: null,
        };
        assert.deepEqual(success.content?.data, toOutputResponse(expected));
        assert.deepEqual(outputList.updateOutputAsync.firstCall.args[0], expected);
      });
    }

    it("should return a 400 when null is sent for a host the model needs", async () => {
      const hostedOutput = existingHostedOutput();
      sinon.stub(outputList, "outputData").value({ 1: hostedOutput });

      const error = (await updateAsync(
        updateRequest({ subcontrollerId: null }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], ["Missing required field: subcontrollerId"]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
      assert.deepEqual(hostedOutput, existingHostedOutput());
    });

    it("should keep the failsafe value when it is not sent, and set null or a new value", async () => {
      sinon.stub(outputList, "outputData").value({ 1: { ...existingOutput(), failsafeValue: 40 } });

      await updateAsync(updateRequest({ name: "renamed" }), mockResponse);
      assert.strictEqual(outputList.updateOutputAsync.lastCall.args[0].failsafeValue, 40);

      await updateAsync(updateRequest({ failsafeValue: null }), mockResponse);
      assert.isNull(outputList.updateOutputAsync.lastCall.args[0].failsafeValue);

      await updateAsync(updateRequest({ failsafeValue: 100 }), mockResponse);
      assert.strictEqual(outputList.updateOutputAsync.lastCall.args[0].failsafeValue, 100);
    });

    it("should clear the device zone when an empty string is sent", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingOutput() });

      const success = (await updateAsync(
        updateRequest({ deviceZoneId: "" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isNull(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId);
    });

    it("should store a device zone sent as a string as a number", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingOutput() });

      const success = (await updateAsync(
        updateRequest({ deviceZoneId: "5" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId, 5);
    });

    it("should return a 400 for a blank address", async () => {
      const zonedOutput = existingOutput();
      sinon.stub(outputList, "outputData").value({ 1: zonedOutput });

      const error = (await updateAsync(
        updateRequest({ address: " " }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], ["Missing required field: address"]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
      assert.deepEqual(zonedOutput, existingOutput());
    });

    it("should accept an empty address for an output group", async () => {
      sinon
        .stub(outputList, "outputData")
        .value({ 1: { ...existingOutput(), model: Models.OUTPUT_GROUP, address: "" } });

      const success = (await updateAsync(
        updateRequest({ name: "renamed group" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isTrue(outputList.updateOutputAsync.calledOnce);
    });

    describe("parent output", () => {
      const group = (id: number, parentOutputId: number | null = null) =>
        existingOutput({ id, model: Models.OUTPUT_GROUP, address: "", parentOutputId });

      async function updateParentAsync(parentOutputId: number | null, outputs: IOutputBase[]) {
        sinon
          .stub(outputList, "outputData")
          .value(Object.fromEntries(outputs.map((output) => [output.id, output])));
        return updateAsync(updateRequest({ parentOutputId }), mockResponse);
      }

      const refusals = [
        {
          name: "the output itself",
          parentOutputId: 1,
          outputs: [group(1)],
          details: "Output cannot be its own parent.",
        },
        {
          name: "an output that does not exist",
          parentOutputId: 9,
          outputs: [existingOutput()],
          details: "Parent output with ID 9 not found.",
        },
        {
          name: "an output that is not a group",
          parentOutputId: 2,
          outputs: [existingOutput(), existingOutput({ id: 2 })],
          details: "Parent output with ID 2 is not an output group.",
        },
        {
          name: "a group as the parent of a group",
          parentOutputId: 2,
          outputs: [group(1), group(2)],
          details: "An output group cannot be in another output group.",
        },
      ];
      for (const { name, parentOutputId, outputs, details } of refusals) {
        it(`should return a 400 for ${name}`, async () => {
          const error = (await updateParentAsync(parentOutputId, outputs)) as ErrorResponse;

          assert.equal(error.statusCode, 400);
          assert.equal(error.error.name, "Bad Request");
          assert.deepEqual(error.error["details"], [details]);
          assert.isNull(outputs[0]!.parentOutputId);
          assert.isTrue(outputList.updateOutputAsync.notCalled);
        });
      }

      const accepted = [
        { name: "a group", parentOutputId: 2, outputs: [existingOutput(), group(2)] },
        {
          name: "the current parent while its group is unavailable",
          parentOutputId: 9,
          outputs: [existingOutput({ parentOutputId: 9 })],
        },
        {
          name: "no parent",
          parentOutputId: null,
          outputs: [existingOutput({ parentOutputId: 9 })],
        },
      ];
      for (const { name, parentOutputId, outputs } of accepted) {
        it(`should accept ${name}`, async () => {
          const success = (await updateParentAsync(parentOutputId, outputs)) as SuccessResponse;

          assert.equal(success.statusCode, 200);
          assert.equal(
            outputList.updateOutputAsync.firstCall.args[0].parentOutputId,
            parentOutputId,
          );
        });
      }

      describe("when the model changes to a group", () => {
        const toGroup = { model: Models.OUTPUT_GROUP, address: "" };

        function updateModelAsync(body: Record<string, unknown>) {
          const output = existingOutput({ parentOutputId: 2 });
          sinon.stub(outputList, "outputData").value({ 1: output, 2: group(2) });
          return updateAsync(updateRequest(body), mockResponse);
        }

        for (const [name, body] of [
          ["keeps its parent", toGroup],
          ["sends its parent again", { ...toGroup, parentOutputId: 2 }],
        ] as const) {
          it(`should return a 400 for an output that ${name}`, async () => {
            const error = (await updateModelAsync(body)) as ErrorResponse;

            assert.equal(error.statusCode, 400);
            assert.deepEqual(error.error["details"], [
              "An output group cannot be in another output group.",
            ]);
            assert.isTrue(outputList.updateOutputAsync.notCalled);
          });
        }

        it("should accept an output that leaves its parent", async () => {
          const success = (await updateModelAsync({
            ...toGroup,
            parentOutputId: null,
          })) as SuccessResponse;

          assert.equal(success.statusCode, 200);
          assert.isNull(outputList.updateOutputAsync.firstCall.args[0].parentOutputId);
        });
      });
    });

    it("should return a 404 and a 'Not Found' error", async () => {
      const updatedOutput = {
        1: {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          color: "#FF0000",
        } as OutputConfiguration,
      };
      sinon.stub(outputList, "outputData").value(updatedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs/-1",
        params: { outputId: -1 },
        body: updatedOutput,
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/outputs/-1");
      assert.deepEqual(error.error["details"], ["Output with ID -1 not found."]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
    });

    it("should return a 400 for a device zone that does not exist", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingOutput() });
      outputList.updateOutputAsync.rejects(new DeviceZoneNotFoundError(9));

      const error = (await updateAsync(
        updateRequest({ deviceZoneId: 9 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], ["Device zone with ID 9 not found."]);
    });

    it("should return a 400 for a subcontroller that does not exist", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingOutput() });
      outputList.updateOutputAsync.rejects(new SubcontrollerNotFoundError(9));

      const error = (await updateAsync(
        updateRequest({ model: Models.ESP32_PCA9685, subcontrollerId: 9 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], ["Subcontroller with ID 9 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const updatedOutput = {
        1: {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          color: "#FF0000",
          failsafeValue: 0,
        } as OutputConfiguration,
      };
      sinon.stub(outputList, "outputData").value(updatedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs/1",
        params: { outputId: 1 },
        body: updatedOutput,
      } as unknown as Request;

      outputList.updateOutputAsync.rejects(new Error("DB Error"));

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], [
        "Failed to update output in database.",
        "DB Error",
      ]);
      assert.isTrue(outputList.updateOutputAsync.calledOnceWithExactly(updatedOutput[1]));
    });
  });

  describe("deleteAsync", () => {
    let outputList: sinon.SinonStubbedInstance<OutputList>;
    beforeEach(() => {
      outputList = sinon.createStubInstance(OutputList);
      outputList.deleteOutputAsync.resolves();
    });

    afterEach(() => {
      sinon.restore();
    });

    const mockResponse = {
      locals: {
        defaultProperties: {
          timestamp: new Date().toISOString(),
          requestId: "1234",
        },
      },
    } as unknown as Response;

    it("should return a 200 and delete an existing output", async () => {
      const deletedOutput = {
        1: {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          color: "#FF0000",
        } as OutputConfiguration,
      };
      sinon.stub(outputList, "outputData").value(deletedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        params: { outputId: 1 },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.deepEqual(success.content?.data, "Output deleted successfully.");
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(outputList.deleteOutputAsync.calledOnceWithExactly(1));
    });

    it("should return a 404 and a 'Not Found' error", async () => {
      const deletedOutput = {
        1: {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          color: "#FF0000",
        } as OutputConfiguration,
      };
      sinon.stub(outputList, "outputData").value(deletedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs/-1",
        params: { outputId: -1 },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.equal(error.error.url, "/api/v2/outputs/-1");
      assert.deepEqual(error.error["details"], ["Output with ID -1 not found."]);
      assert.isTrue(outputList.deleteOutputAsync.notCalled);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const deletedOutput = {
        1: {
          id: 1,
          model: Models.PCA9685,
          address: "0x40",
          name: "test output",
          pin: "0",
          isPwm: true,
          isInvertedPwm: true,
          color: "#FF0000",
        } as OutputConfiguration,
      };
      sinon.stub(outputList, "outputData").value(deletedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs/1",
        params: { outputId: 1 },
      } as unknown as Request;

      outputList.deleteOutputAsync.rejects(new Error("DB Error"));

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], [
        "Failed to delete output from database.",
        "DB Error",
      ]);
      assert.isTrue(outputList.deleteOutputAsync.calledOnceWithExactly(1));
    });
  });
});
