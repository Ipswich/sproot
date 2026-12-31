import { Request, Response } from "express";
import { assert } from "chai";
import { OutputList } from "../../../../outputs/list/OutputList";
import { ControlMode } from "@sproot/common/outputs/IOutputBase";
import { addAsync, deleteAsync, get, updateAsync } from "../handlers/OutputHandlers";

import { SDBOutput } from "@sproot/common/database/SDBOutput";
import sinon from "sinon";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import { OutputBase } from "../../../../outputs/base/OutputBase";
import { Models } from "@sproot/common/outputs/Models";

describe("OutputHandlers.ts tests", () => {
  describe("get", () => {
    let outputList: sinon.SinonStubbedInstance<OutputList>;
    const outputData = {
      1: {
        id: 1,
        model: Models.PCA9685,
        address: "0x40",
        name: "test output 1",
        pin: "0",
        isPwm: true,
        isInvertedPwm: true,
        state: {
          value: 100,
          controlMode: ControlMode.manual,
        } as OutputBase,
      },
      2: {
        id: 2,
        model: Models.PCA9685,
        address: "0x40",
        name: "test output 2",
        pin: "1",
        isPwm: false,
        isInvertedPwm: false,
        state: {
          value: 50,
          controlMode: ControlMode.manual,
        },
      } as OutputBase,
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
      assert.equal((success.content?.data as Array<SDBOutput>).length, 1);
      assert.deepEqual(success.content?.data, [outputData[1]]);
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
        (success.content?.data as Array<SDBOutput>).length,
        Object.keys(outputData).length,
      );
      assert.deepEqual(success.content?.data, Object.values(outputData));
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
      } as SDBOutput;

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

    it("should return a 400 for a failsafe value that is not null or an integer from 0 to 100", async () => {
      for (const failsafeValue of [101, -1, 50.5, "hold"]) {
        const mockRequest = {
          app: {
            get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
          },
          originalUrl: "/api/v2/outputs",
          body: { ...validOutputBody, failsafeValue },
        } as unknown as Request;

        const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(error.statusCode, 400);
        assert.deepEqual(error.error["details"], [
          "Invalid failsafeValue: must be null or an integer from 0 to 100",
        ]);
      }
      assert.isTrue(outputList.addOutputAsync.notCalled);
    });

    it("should return a 400 for an empty address or an invalid device zone", async () => {
      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        body: { ...validOutputBody, address: "", deviceZoneId: "0" },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], [
        "Missing required field: address",
        "Invalid deviceZoneId: 0",
      ]);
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

    it("should return a 400 and details for each missing required field", async () => {
      const newOutput = {} as SDBOutput;

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        params: { outputId: "string" },
        body: newOutput,
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], [
        "Missing required field: model",
        "Missing required field: address",
        "Missing required field: name",
        "Missing required field: pin",
        "Missing required field: isPwm",
        "Missing required field: isInvertedPwm",
        "Missing required field: automationTimeout",
      ]);
      assert.isTrue(outputList.addOutputAsync.notCalled);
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
      } as SDBOutput;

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
          automationTimeout: 60,
          failsafeValue: 0,
        } as SDBOutput,
      };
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
      assert.deepEqual(success.content?.data, updatedOutput[1]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.isTrue(outputList.updateOutputAsync.calledOnceWithExactly(updatedOutput[1]));
    });

    it("should allow nullable relationship fields to be cleared", async () => {
      const existingOutput = {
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
        deviceZoneId: 3,
        parentOutputId: 7,
      } as SDBOutput;
      sinon.stub(outputList, "outputData").value({ 1: existingOutput });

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
        ...existingOutput,
        deviceZoneId: null,
        parentOutputId: null,
      });
    });

    const existingZonedOutput = (): SDBOutput => ({
      id: 1,
      model: Models.PCA9685,
      subcontrollerId: null,
      address: "0x40",
      name: "zoned output",
      pin: "0",
      deviceZoneId: 3,
      parentOutputId: null,
      isPwm: false,
      isInvertedPwm: false,
      color: "#FF0000",
      automationTimeout: 60,
      failsafeValue: 0,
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
      sinon.stub(outputList, "outputData").value({ 1: existingZonedOutput() });

      const success = (await updateAsync(
        updateRequest({ name: "renamed" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId, 3);
    });

    const existingHostedOutput = (): SDBOutput => ({
      ...existingZonedOutput(),
      model: Models.ESP32_PCA9685,
      subcontrollerId: 7,
      pin: "2",
    });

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
        assert.deepEqual(success.content?.data, expected);
        assert.deepEqual(outputList.updateOutputAsync.firstCall.args[0], expected);
      });
    }

    it("should return a 400 when null is sent for a host or pin the model needs", async () => {
      const existingOutput = existingHostedOutput();
      sinon.stub(outputList, "outputData").value({ 1: existingOutput });

      const error = (await updateAsync(
        updateRequest({ subcontrollerId: null, pin: null }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], [
        "Missing required field: subcontrollerId",
        "Missing required field: pin",
      ]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
      assert.deepEqual(existingOutput, existingHostedOutput());
    });

    it("should return a 400 when the model changes to one that is not supported", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingZonedOutput() });

      const error = (await updateAsync(
        updateRequest({ model: "TRIAC" }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.match(error.error["details"]![0]!, /^Invalid model: TRIAC\./);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
    });

    it("should keep the failsafe value when it is not sent, and set null or a new value", async () => {
      sinon
        .stub(outputList, "outputData")
        .value({ 1: { ...existingZonedOutput(), failsafeValue: 40 } });

      await updateAsync(updateRequest({ name: "renamed" }), mockResponse);
      assert.strictEqual(outputList.updateOutputAsync.lastCall.args[0].failsafeValue, 40);

      await updateAsync(updateRequest({ failsafeValue: null }), mockResponse);
      assert.isNull(outputList.updateOutputAsync.lastCall.args[0].failsafeValue);

      await updateAsync(updateRequest({ failsafeValue: 100 }), mockResponse);
      assert.strictEqual(outputList.updateOutputAsync.lastCall.args[0].failsafeValue, 100);
    });

    it("should return a 400 for an invalid failsafe value without updating", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingZonedOutput() });

      const error = (await updateAsync(
        updateRequest({ failsafeValue: 101 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.deepEqual(error.error["details"], [
        "Invalid failsafeValue: must be null or an integer from 0 to 100",
      ]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
    });

    it("should clear the device zone when an empty string is sent", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingZonedOutput() });

      const success = (await updateAsync(
        updateRequest({ deviceZoneId: "" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isNull(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId);
    });

    it("should store a device zone sent as a string as a number", async () => {
      sinon.stub(outputList, "outputData").value({ 1: existingZonedOutput() });

      const success = (await updateAsync(
        updateRequest({ deviceZoneId: "5" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.strictEqual(outputList.updateOutputAsync.firstCall.args[0].deviceZoneId, 5);
    });

    it("should return a 400 for an empty address or an invalid device zone", async () => {
      const existingOutput = existingZonedOutput();
      sinon.stub(outputList, "outputData").value({ 1: existingOutput });

      const error = (await updateAsync(
        updateRequest({ address: "", deviceZoneId: -1 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 400);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs/1");
      assert.deepEqual(error.error["details"], [
        "Missing required field: address",
        "Invalid deviceZoneId: -1",
      ]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
      assert.deepEqual(existingOutput, existingZonedOutput());
    });

    it("should accept an empty address for an output group", async () => {
      sinon
        .stub(outputList, "outputData")
        .value({ 1: { ...existingZonedOutput(), model: Models.OUTPUT_GROUP, address: "" } });

      const success = (await updateAsync(
        updateRequest({ name: "renamed group" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.isTrue(outputList.updateOutputAsync.calledOnce);
    });

    it("should return a 400 and details for the invalid request", async () => {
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
          automationTimeout: 60,
          failsafeValue: 0,
        } as SDBOutput,
      };
      sinon.stub(outputList, "outputData").value(updatedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        params: {},
        body: updatedOutput,
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], ["Invalid or missing output ID."]);
      assert.isTrue(outputList.updateOutputAsync.notCalled);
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
        } as SDBOutput,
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
        } as SDBOutput,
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
        } as SDBOutput,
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

    it("should return a 400 and details for the invalid request", async () => {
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
        } as SDBOutput,
      };
      sinon.stub(outputList, "outputData").value(deletedOutput);

      const mockRequest = {
        app: {
          get: (_dependency: string) => (_dependency === "outputList" ? outputList : undefined),
        },
        originalUrl: "/api/v2/outputs",
        params: {},
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.equal(error.error.url, "/api/v2/outputs");
      assert.deepEqual(error.error["details"], ["Invalid or missing output ID."]);
      assert.isTrue(outputList.deleteOutputAsync.notCalled);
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
        } as SDBOutput,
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
        } as SDBOutput,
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
