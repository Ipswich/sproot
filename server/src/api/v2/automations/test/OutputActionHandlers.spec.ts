import { MockSprootDB } from "../../../../test/stubs";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import {
  addAsync,
  deleteAsync,
  getAsync,
  getByIdAsync,
  updateAsync,
} from "../handlers/OutputActionHandlers";
import { OutputCurve } from "@sproot/common/automation/OutputCurve";
import { OutputRange } from "@sproot/common/automation/OutputRange";
import { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { SDBNamedOutputAction, SDBOutputAction } from "@sproot/common/database/SDBOutputAction";

import { assert } from "chai";
import sinon from "sinon";
import { AutomationService } from "../../../../automation/AutomationService";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";
import { TimeExpressionResolver } from "../../../../automation/conditions/TimeExpressionResolver";
import { SDBAutomation } from "@sproot/common/database/SDBAutomation";
import winston from "winston";
import { MemoryEventBus } from "../../../../eventbus/MemoryEventBus";

const createStubSprootDB = () => {
  const sprootDB = createMockSprootDB();
  sprootDB.automations = {
    getAllAsync: sinon.stub(),
    getByIdAsync: sinon.stub(),
  } as unknown as MockSprootDB["automations"];
  sprootDB.automations = {
    getAllAsync: sinon.stub(),
    getByIdAsync: sinon.stub(),
    conditions: {
      sensor: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        getMostRecentViolationAsync: sinon.stub().resolves(null),
        deleteAsync: sinon.stub(),
      },
      output: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        getMostRecentViolationAsync: sinon.stub().resolves(null),
        deleteAsync: sinon.stub(),
      },
      time: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
      weekday: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
      month: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
      dateRange: {
        getAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
    },
    actions: {
      output: {
        getAllAsync: sinon.stub(),
        getAsync: sinon.stub(),
        getOutputActionAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub().resolves(),
        deleteAsync: sinon.stub(),
      },
      notification: {
        getAsync: sinon.stub(),
        getAllAsync: sinon.stub(),
        getNotificationActionByIdAsync: sinon.stub(),
        addAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
    },
  } as unknown as MockSprootDB["automations"];
  return sprootDB;
};

describe("OutputActionHandlers.ts tests", () => {
  let mockLogger: winston.Logger;

  const createAutomationServiceAsync = (sprootDB: MockSprootDB) =>
    AutomationService.createInstanceAsync(
      sprootDB.automations,
      new MemoryEventBus(mockLogger),
      sinon.createStubInstance(SensorList),
      sinon.createStubInstance(OutputList),
      TimeExpressionResolver.createNoop(),
      mockLogger,
    );

  before(() => {
    sinon.stub(winston, "createLogger").callsFake(
      () =>
        ({
          info: () => {},
          error: () => {},
          debug: () => {},
          warn: () => {},
          verbose: () => {},
          startTimer: () => ({ done: () => {} }) as winston.Profiler,
        }) as unknown as winston.Logger,
    );
    mockLogger = winston.createLogger();
  });

  after(() => {
    sinon.restore();
  });

  describe("getAsync", () => {
    it("should return a 200 and a list of all OutputActions", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getAllAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        } as SDBNamedOutputAction,
      ]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        query: {},
      } as unknown as Request;

      const success = (await getAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.isTrue(sprootDB.automations.actions.output.getAsync.notCalled);
      assert.isTrue(sprootDB.automations.actions.output.getAllAsync.calledOnce);
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, [
        {
          id: 1,
          outputId: 1,
          automationId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        },
      ]);
    });

    it("should return a 200 and a list of OutputActions for a specific automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        } as SDBNamedOutputAction,
      ]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        query: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.isTrue(sprootDB.automations.actions.output.getAsync.calledOnce);
      assert.isTrue(sprootDB.automations.actions.output.getAllAsync.notCalled);
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, [
        {
          id: 1,
          outputId: 1,
          automationId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        },
      ]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getAllAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        originalUrl: "/api/v2/output-action",
        query: {},
      } as unknown as Request;

      const error = (await getAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.url, mockRequest.originalUrl);
      assert.equal(error.error?.name, "Service Unavailable");
      assert.deepEqual(error.error?.details, ["Database unreachable"]);
    });
  });

  describe("getByIdAsync", () => {
    it("should return a 200 and the requested OutputAction", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        } as SDBNamedOutputAction,
      ]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
      } as unknown as Request;

      const success = (await getByIdAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        automationId: 1,
        outputId: 1,
        value: 100,
        precedence: "Normal",
        automationName: "Automation 1",
        curve: null,
        range: null,
        variation: null,
      });
    });

    it("should return a 400 and details for the invalid request", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "a",
        },
        originalUrl: "/api/v2/output-action/a",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Invalid or missing outputAction Id."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 404 if the outputAction does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
        originalUrl: "/api/v2/output-action/1",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["OutputAction with Id 1 not found."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getOutputActionAsync.rejects(
        new Error("Database unreachable"),
      );

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
        originalUrl: "/api/v2/output-action/1",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });
  });

  describe("addAsync", () => {
    it("should return a 201 and the created outputAction", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "or" } as SDBAutomation,
      ]);
      const outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputs").value({
        1: { id: 1, name: "test", type: "test", isPwm: true },
        2: { id: 2, name: "test2", type: "test", isPwm: false },
      });
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.output.addAsync.resolves(1);
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "High",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        } as SDBNamedOutputAction,
      ]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "outputList":
                return outputList;
              case "automationService":
                return automationService;
            }
          },
        },
        body: {
          automationId: "1",
          outputId: 1,
          value: 100,
          precedence: "High",
        },
      } as unknown as Request;

      let success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        automationId: 1,
        outputId: 1,
        value: 100,
        curve: null,
        range: null,
        variation: null,
        precedence: "High",
        automationName: "Automation 1",
      });

      // Not PWM, value should get adjusted to 100 since it's greater than 0
      mockRequest.body["outputId"] = 2;
      success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        automationId: 1,
        outputId: 2,
        value: 100,
        curve: null,
        range: null,
        variation: null,
        precedence: "High",
        automationName: "Automation 1",
      });
    });

    it("should return a 400 and details for the invalid request", async () => {
      const outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputs").value({ 1: { id: 1, name: "test", type: "test" } });
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return {};
              case "outputList":
                return outputList;
              case "automationService":
                return {};
            }
          },
        },
        body: {
          automationId: "a",
          outputId: "b",
          value: "c",
          precedence: "Unexpected",
        },
        originalUrl: "/api/v2/output-action",
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, [
        "Invalid or missing automation Id.",
        "Invalid or missing output Id.",
        "Invalid or missing value.",
        "Precedence must be one of: Normal, High, Emergency.",
      ]);
      assert.equal(error.error.url, mockRequest.originalUrl);

      mockRequest.body.value = -1;
      const error2 = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error2.statusCode, 400);
      assert.deepEqual(error2.error.details, [
        "Invalid or missing automation Id.",
        "Invalid or missing output Id.",
        "Value must be between 0 and 100.",
        "Precedence must be one of: Normal, High, Emergency.",
      ]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      const outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputs").value({ 1: { id: 1, name: "test", type: "test" } });
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([]);
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "outputList":
                return outputList;
              case "automationService":
                return automationService;
            }
          },
        },
        body: {
          automationId: "1",
          outputId: 1,
          value: 100,
          precedence: "Normal",
        },
        originalUrl: "/api/v2/output-action",
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });
  });

  describe("curves and updates", () => {
    const CURVE: OutputCurve = {
      input: "timeOfDay",
      points: [
        { time: "06:00", level: 0, transition: "easeOut" },
        { time: "12:00", level: 60, transition: "easeIn" },
      ],
    };
    const RANGE: OutputRange = {
      minimum: 0,
      maximum: 60,
      fit: "clamp",
      belowMinimum: "hold",
    };
    const VARIATION: OutputVariation = { seed: 7, drift: { amount: 10, everyMinutes: 30 } };
    const EXISTING = {
      id: 1,
      automationId: 1,
      outputId: 1,
      value: 40,
      curve: null,
      precedence: "Normal",
      automationName: "Automation 1",
      range: null,
      variation: null,
    } as SDBNamedOutputAction;

    const createHarnessAsync = async (body: object, outputActionId = "1") => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1" } as SDBAutomation,
      ]);
      sprootDB.automations.actions.output.addAsync.resolves(7);
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([EXISTING]);
      const outputList = sinon.createStubInstance(OutputList);
      const outputs: Record<number, { id: number; isPwm: boolean }> = {
        1: { id: 1, isPwm: true },
        2: { id: 2, isPwm: false },
      };
      sinon.stub(outputList, "outputs").value(outputs);
      const services: Record<string, unknown> = {
        sprootDB,
        outputList,
        sensorList: { sensors: { 5: { units: { temperature: "°C" } } } },
        automationService: await createAutomationServiceAsync(sprootDB),
      };
      const request = {
        app: { get: (key: string) => services[key] },
        params: { outputActionId },
        body,
        originalUrl: "/api/v2/output-actions",
      } as unknown as Request;
      const response = { locals: { defaultProperties: {} } } as unknown as Response;
      return { request, response, outputs, actions: sprootDB.automations.actions.output };
    };

    for (const outputId of [1, 2]) {
      it(`creates an action with a curve for output ${outputId}`, async () => {
        const { request, response, actions } = await createHarnessAsync({
          automationId: 1,
          outputId,
          curve: CURVE,
          range: { maximum: 60 },
          variation: VARIATION,
        });

        const result = (await addAsync(request, response)) as SuccessResponse;

        assert.equal(result.statusCode, 201);
        assert.deepEqual(result.content?.data, {
          id: 7,
          automationId: 1,
          outputId,
          value: null,
          curve: CURVE,
          range: RANGE,
          variation: VARIATION,
          precedence: "Normal",
          automationName: "Automation 1",
        });
        sinon.assert.calledOnceWithExactly(
          actions.addAsync,
          1,
          outputId,
          null,
          "Normal",
          CURVE,
          RANGE,
          VARIATION,
        );
      });
    }

    for (const [name, level, details] of [
      ["both", { value: 5, curve: CURVE }, ["Provide either a value or a curve, not both."]],
      ["neither", {}, ["Invalid or missing value."]],
      [
        "an invalid curve",
        { curve: { input: "timeOfDay", points: [] } },
        ["Curve must have 2 to 24 points."],
      ],
      [
        "an invalid range",
        { value: 5, range: { minimum: 61, maximum: 60 } },
        ["Range minimum cannot be above its maximum."],
      ],
      [
        "an invalid variation",
        { value: 5, variation: {} },
        ["Variation needs drift, events or both."],
      ],
    ] as const) {
      it(`refuses to create an action with ${name}`, async () => {
        const { request, response, actions } = await createHarnessAsync({
          automationId: 1,
          outputId: 1,
          ...level,
        });

        const result = (await addAsync(request, response)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.deepEqual(result.error.details, [...details]);
        sinon.assert.notCalled(actions.addAsync);
      });
    }

    it("needs a sensor that measures the reading to create or change a curve", async () => {
      const curve = {
        input: "sensor",
        sensorId: 5,
        readingType: "temperature",
        points: [
          { reading: 24, level: 0, transition: "linear" },
          { reading: 29, level: 100, transition: "linear" },
        ],
        fallbackLevel: 50,
      };
      for (const [changes, statusCode, details] of [
        [{}, 200, undefined],
        [{ sensorId: 6 }, 400, ["Curve sensor 6 not found."]],
        [{ readingType: "humidity" }, 400, ["Curve sensor 5 does not measure humidity."]],
      ] as const) {
        const { request, response } = await createHarnessAsync({
          automationId: 1,
          outputId: 1,
          curve: { ...curve, ...changes },
        });
        const created = await addAsync(request, response);
        const updated = await updateAsync(request, response);
        assert.equal(created.statusCode, statusCode === 200 ? 201 : statusCode);
        assert.equal(updated.statusCode, statusCode);
        for (const result of [created, updated]) {
          assert.deepEqual((result as ErrorResponse).error?.details, details?.slice());
        }
      }
    });

    it("needs a location to create or change a curve with events", async () => {
      const curve = {
        ...CURVE,
        points: [{ ...CURVE.points[0], time: "sunrise" }, CURVE.points[1]],
      };
      const details = [
        "Solar/lunar points require system.latitude and system.longitude to be configured.",
      ];
      const { request, response, actions } = await createHarnessAsync({
        automationId: 1,
        outputId: 1,
        curve,
      });
      for (const handler of [addAsync, updateAsync]) {
        const refused = (await handler(request, response)) as ErrorResponse;
        assert.equal(refused.statusCode, 400);
        assert.deepEqual(refused.error.details, details);
      }
      sinon.assert.notCalled(actions.addAsync);
      sinon.assert.notCalled(actions.updateAsync);

      const resolver = TimeExpressionResolver.createNoop();
      Object.defineProperty(resolver, "hasCoordinates", { value: true, configurable: true });
      try {
        assert.equal((await addAsync(request, response)).statusCode, 201);
        assert.equal((await updateAsync(request, response)).statusCode, 200);
      } finally {
        Reflect.deleteProperty(resolver, "hasCoordinates");
      }
    });

    for (const [name, body, expected] of [
      ["the precedence alone", { precedence: "High" }, { precedence: "High" }],
      ["a value to a curve", { curve: CURVE }, { value: null, curve: CURVE }],
      ["the range alone", { range: RANGE }, { range: RANGE }],
      ["the range to none", { range: null }, { range: null }],
      ["the variation alone", { variation: VARIATION }, { variation: VARIATION }],
      ["the variation to none", { variation: null }, { variation: null }],
      ["the value", { value: 0, curve: null }, { value: 0, curve: null }],
    ] as const) {
      it(`updates ${name}`, async () => {
        const { request, response, actions } = await createHarnessAsync(body);

        const result = (await updateAsync(request, response)) as SuccessResponse;

        const updated = { ...EXISTING, ...expected };
        assert.equal(result.statusCode, 200);
        assert.deepEqual(result.content?.data, updated);
        sinon.assert.calledOnceWithExactly(actions.updateAsync, 1, updated as SDBOutputAction);
      });
    }

    it("stores any positive value as 100 for a non-PWM output", async () => {
      const { request, response, outputs } = await createHarnessAsync({ value: 30 });
      outputs[1]!.isPwm = false;

      const result = (await updateAsync(request, response)) as SuccessResponse;

      assert.equal((result.content?.data as SDBOutputAction).value, 100);
    });

    it("keeps the value as sent when the output is not loaded", async () => {
      const { request, response, outputs } = await createHarnessAsync({ value: 30 });
      delete outputs[1];

      const result = (await updateAsync(request, response)) as SuccessResponse;

      assert.equal((result.content?.data as SDBOutputAction).value, 30);
    });

    it("refuses an update that is empty or invalid", async () => {
      for (const [body, details] of [
        [undefined, ["Provide a value, a curve, a range, a variation or a precedence."]],
        [
          { value: 101, precedence: "Low" },
          [
            "Value must be between 0 and 100.",
            "Precedence must be one of: Normal, High, Emergency.",
          ],
        ],
        [{ value: 5, curve: CURVE }, ["Provide either a value or a curve, not both."]],
        [{ value: 5, range: 60 }, ["Range must be an object."]],
        [{ variation: 60 }, ["Variation must be an object."]],
      ] as const) {
        const { request, response, actions } = await createHarnessAsync(body as object);
        const result = (await updateAsync(request, response)) as ErrorResponse;
        assert.equal(result.statusCode, 400);
        assert.deepEqual(result.error.details, [...details]);
        sinon.assert.notCalled(actions.updateAsync);
      }
    });

    it("refuses to update an invalid id", async () => {
      const { request, response } = await createHarnessAsync({ value: 5 }, "1abc");
      const result = (await updateAsync(request, response)) as ErrorResponse;
      assert.equal(result.statusCode, 400);
      assert.deepEqual(result.error.details, ["Invalid or missing output action Id."]);
    });

    it("returns a 404 when the action does not exist, or is deleted meanwhile", async () => {
      const { request, response, actions } = await createHarnessAsync({ value: 5 });
      actions.getOutputActionAsync.onSecondCall().resolves([]);
      assert.equal((await updateAsync(request, response)).statusCode, 404);

      actions.getOutputActionAsync.resolves([]);
      assert.equal((await updateAsync(request, response)).statusCode, 404);
      sinon.assert.notCalled(actions.updateAsync);
    });

    it("returns a 503 when the database is unreachable", async () => {
      const { request, response, actions } = await createHarnessAsync({ value: 5 });
      actions.updateAsync.rejects(new Error("Database unreachable"));
      const result = (await updateAsync(request, response)) as ErrorResponse;
      assert.equal(result.statusCode, 503);
      assert.deepEqual(result.error.details, ["Database unreachable"]);
    });
  });

  describe("deleteAsync", () => {
    it("should return a 200 if the outputAction was deleted successfully", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      const outputList = sinon.createStubInstance(OutputList);
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([
        { id: 1, automationId: 1, outputId: 1, value: 100 } as SDBNamedOutputAction,
        {
          id: 1,
          automationId: 1,
          outputId: 1,
          value: 100,
          precedence: "Normal",
          automationName: "Automation 1",
          curve: null,
          range: null,
          variation: null,
        } as SDBNamedOutputAction,
      ]);
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.output.deleteAsync.resolves();
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "outputList":
                return outputList;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, "Output action deleted successfully.");
    });

    it("should return a 400 and details for the invalid request", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return {};
              case "outputList":
                return {};
              case "automationService":
                return {};
            }
          },
        },
        params: {
          outputActionId: "a",
        },
        originalUrl: "/api/v2/output-action/a",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Invalid or missing output action Id."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 404 if the outputAction does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getOutputActionAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
        originalUrl: "/api/v2/output-action/1",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["OutputAction with Id 1 not found."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.output.getOutputActionAsync.rejects(
        new Error("Database unreachable"),
      );

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          outputActionId: "1",
        },
        originalUrl: "/api/v2/output-action/1",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });
  });
});

const createMockSprootDB = (): MockSprootDB => {
  const stub = () => sinon.stub();
  return {
    sensors: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      getDS18B20AddressesAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      updateSensorCalibrationAsync: stub(),
      deleteAsync: stub(),
      addSensorReadingAsync: stub(),
      getSensorReadingsAsync: stub(),
      getBucketedSensorReadingsAsync: stub(),
      getDataAsync: stub(),
    },
    outputs: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      updateLastOutputStateAsync: stub(),
      getLastOutputStateAsync: stub(),
      addOutputStateAsync: stub(),
      getOutputStatesAsync: stub(),
      getBucketedOutputStatesAsync: stub(),
      getDataAsync: stub(),
    },
    subcontrollers: {
      getAllAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    automations: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    actions: {
      output: {
        getAllAsync: stub(),
        getAsync: stub(),
        addAsync: stub(),
        getOutputActionAsync: stub(),
        getActionsByOutputIdAsync: stub(),
        updateAsync: stub(),
      },
      notification: {
        getAllAsync: stub(),
        getAsync: stub(),
        addAsync: stub(),
        getNotificationActionByIdAsync: stub(),
        updateAsync: stub(),
      },
    },
    conditions: {
      sensor: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      output: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      time: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      weekday: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      month: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
      dateRange: {
        getAsync: stub(),
        addAsync: stub(),
        updateAsync: stub(),
        deleteAsync: stub(),
      },
    },
    camera: {
      getAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    users: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      lockAdminIdsAsync: stub(),
      getByUsernameAsync: stub(),
      countAsync: stub(),
      addAsync: stub(),
    },
    userSessions: {
      addAsync: stub(),
      getActiveAsync: stub(),
      extendAsync: stub(),
      deleteAsync: stub(),
      deleteForUserAsync: stub(),
      deleteExpiredAsync: stub(),
    },
    deviceZones: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    system: {
      getAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
    },
    journals: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
      addAsync: stub(),
      updateAsync: stub(),
      deleteAsync: stub(),
      getJournalTagsAsync: stub(),
      addJournalTagAsync: stub(),
      updateJournalTagAsync: stub(),
      deleteJournalTagAsync: stub(),
      getJournalTagLookupsAsync: stub(),
      addJournalTagLookupAsync: stub(),
      deleteJournalTagLookupAsync: stub(),
      getJournalEntriesAsync: stub(),
      getJournalEntryAsync: stub(),
      addJournalEntryAsync: stub(),
      updateJournalEntryAsync: stub(),
      deleteJournalEntryAsync: stub(),
      getJournalEntryTagsAsync: stub(),
      addJournalEntryTagAsync: stub(),
      updateJournalEntryTagAsync: stub(),
      deleteJournalEntryTagAsync: stub(),
      getJournalEntryTagLookupsAsync: stub(),
      addJournalEntryTagLookupAsync: stub(),
      deleteJournalEntryTagLookupAsync: stub(),
    },
  } as unknown as MockSprootDB;
};
