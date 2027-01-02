import { createConditionsRepositoryStub, MockSprootDB } from "../../../../test/stubs";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";

import { assert } from "chai";
import sinon from "sinon";
import { AutomationConfiguration } from "../../../../automation/AutomationConfiguration";
import { SensorConditionConfiguration } from "../../../../automation/conditions/SensorConditionConfiguration";
import {
  getAllAsync,
  getOneOfByTypeAsync,
  getByTypeAsync,
  addAsync,
  updateAsync,
  deleteAsync,
} from "../handlers/ConditionHandlers";
import { OutputConditionConfiguration } from "../../../../automation/conditions/OutputConditionConfiguration";
import { AutomationService } from "../../../../automation/AutomationService";
import { TimeExpressionResolver } from "../../../../automation/conditions/TimeExpressionResolver";
import { TimeConditionConfiguration } from "../../../../automation/conditions/TimeConditionConfiguration";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";

import { WeekdayConditionConfiguration } from "../../../../automation/conditions/WeekdayConditionConfiguration";
import { MonthConditionConfiguration } from "../../../../automation/conditions/MonthConditionConfiguration";
import { DateRangeConditionConfiguration } from "../../../../automation/conditions/DateRangeConditionConfiguration";
import winston from "winston";
import { MemoryEventBus } from "../../../../eventbus/MemoryEventBus";

const createStubSprootDB = () => {
  const sprootDB = createMockSprootDB();
  sprootDB.automations = {
    getAllAsync: sinon.stub(),
    getByIdAsync: sinon.stub().resolves([]),
  } as unknown as MockSprootDB["automations"];
  sprootDB.automations.conditions = createConditionsRepositoryStub();
  sprootDB.automations.actions = {
    output: {
      getAsync: sinon.stub(),
      getAllAsync: sinon.stub(),
      getOutputActionAsync: sinon.stub(),
      addAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
    notification: {
      getAsync: sinon.stub(),
      getAllAsync: sinon.stub(),
      getNotificationActionByIdAsync: sinon.stub(),
      addAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
    },
  } as unknown as MockSprootDB["automations"]["actions"];
  return sprootDB;
};

describe("ConditionHandlers.ts", () => {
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

  describe("getAllAsync", () => {
    afterEach(() => {
      sinon.restore();
    });
    it("should return a 200 and all of the conditions for a given automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        } as TimeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 4095, automationId: 1 } as MonthConditionConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getAllAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        sensor: {
          allOf: [
            {
              id: 1,
              groupType: "allOf",
              sensorId: 1,
              readingType: "temperature",
              operator: "equal",
              comparisonValue: 50,
              automationId: 1,
              sensorName: "Sensor 1",
              comparisonLookback: null,
            },
          ],
          anyOf: [],
          oneOf: [],
        },
        output: {
          allOf: [
            {
              id: 1,
              groupType: "allOf",
              outputId: 1,
              operator: "equal",
              comparisonValue: 50,
              automationId: 1,
              outputName: "Output 1",
              metric: "value",
              comparisonLookback: null,
            },
          ],
          anyOf: [],
          oneOf: [],
        },
        time: {
          allOf: [
            {
              id: 1,
              groupType: "allOf",
              startTime: "12:00",
              endTime: "13:00",
              automationId: 1,
              startOffsetSeconds: null,
              endOffsetSeconds: null,
              repeatInterval: null,
              repeatDuration: null,
              phaseAnchorType: null,
              phaseAnchorValue: null,
            },
          ],
          anyOf: [],
          oneOf: [],
        },
        weekday: {
          allOf: [{ id: 1, groupType: "allOf", weekdays: 127, automationId: 1 }],
          anyOf: [],
          oneOf: [],
        },
        month: {
          allOf: [{ id: 1, groupType: "allOf", months: 4095, automationId: 1 }],
          anyOf: [],
          oneOf: [],
        },
        dateRange: {
          allOf: [
            {
              id: 1,
              groupType: "allOf",
              startMonth: 1,
              startDate: 1,
              endMonth: 12,
              endDate: 31,
              automationId: 1,
            },
          ],
          anyOf: [],
          oneOf: [],
        },
      });
    });

    it("should return a 404 if the automation does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const error = (await getAllAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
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
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const error = (await getAllAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });

  describe("getTypeAsync", () => {
    it("should return a 200 and all of the conditions of a given type for a given automation (sensor)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(
        mockRequest,
        mockResponse,
        "sensor",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [
          {
            id: 1,
            groupType: "allOf",
            sensorId: 1,
            readingType: "temperature",
            operator: "equal",
            comparisonValue: 50,
            automationId: 1,
            sensorName: "Sensor 1",
            comparisonLookback: null,
          },
        ],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 200 and all of the conditions of a given type for a given automation (output)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(
        mockRequest,
        mockResponse,
        "output",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [
          {
            id: 1,
            groupType: "allOf",
            outputId: 1,
            operator: "equal",
            comparisonValue: 50,
            automationId: 1,
            outputName: "Output 1",
            metric: "value",
            comparisonLookback: null,
          },
        ],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 200 and all of the conditions of a given type for a given automation (time)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        } as TimeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(mockRequest, mockResponse, "time")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [
          {
            id: 1,
            groupType: "allOf",
            startTime: "12:00",
            endTime: "13:00",
            automationId: 1,
            startOffsetSeconds: null,
            endOffsetSeconds: null,
            repeatInterval: null,
            repeatDuration: null,
            phaseAnchorType: null,
            phaseAnchorValue: null,
          },
        ],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 200 and all of the conditions of a given type for a given automation (weekday)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(
        mockRequest,
        mockResponse,
        "weekday",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [{ id: 1, groupType: "allOf", weekdays: 127, automationId: 1 }],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 200 and all of the conditions of a given type for a given automation (month)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 4095, automationId: 1 } as MonthConditionConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(mockRequest, mockResponse, "month")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [{ id: 1, groupType: "allOf", months: 4095, automationId: 1 }],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 200 and all of the conditions of a given type for a given automation (date range)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const success = (await getByTypeAsync(
        mockRequest,
        mockResponse,
        "date-range",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        allOf: [
          {
            id: 1,
            groupType: "allOf",
            startMonth: 1,
            startDate: 1,
            endMonth: 12,
            endDate: 31,
            automationId: 1,
          } as DateRangeConditionConfiguration,
        ],
        anyOf: [],
        oneOf: [],
      });
    });

    it("should return a 404 if the automation does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const error = (await getByTypeAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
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
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
        },
      } as unknown as Request;

      const error = (await getByTypeAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });

  describe("getOneOfByTypeAsync", () => {
    it("should return a 200 and the condition of a given type and conditionId for a given automation (sensor)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "sensor",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        sensorId: 1,
        readingType: "temperature",
        operator: "equal",
        comparisonValue: 50,
        automationId: 1,
        sensorName: "Sensor 1",
        comparisonLookback: null,
      });
    });

    it("should return a 200 and the condition of a given type and conditionId for a given automation (output)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "output",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        outputId: 1,
        operator: "equal",
        comparisonValue: 50,
        automationId: 1,
        outputName: "Output 1",
        metric: "value",
        comparisonLookback: null,
      });
    });

    it("should return a 200 and the condition of a given type and conditionId for a given automation (time)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
        } as TimeConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
        } as TimeConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "time",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        startTime: "12:00",
        endTime: "13:00",
        repeatInterval: null,
        repeatDuration: null,
        phaseAnchorType: null,
        phaseAnchorValue: null,
        automationId: 1,
        startOffsetSeconds: null,
        endOffsetSeconds: null,
      });
    });

    it("should return a 200 and the condition of a given type and conditionId for a given automation (weekday)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          weekdays: 63,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          weekdays: 63,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "weekday",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        weekdays: 127,
        automationId: 1,
      });
    });

    it("should return a 200 and the condition of a given type and conditionId for a given automation (month)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 4095, automationId: 1 } as MonthConditionConfiguration,
        { id: 2, groupType: "allOf", months: 2047, automationId: 1 } as MonthConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "month",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        months: 4095,
        automationId: 1,
      });
    });

    it("should return a 200 and the condition of a given type and conditionId for a given automation (date range)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
      sprootDB.automations.conditions.output.getAsync.resolves([]);
      sprootDB.automations.conditions.time.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([]);
      sprootDB.automations.conditions.month.getAsync.resolves([]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
        {
          id: 2,
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 6,
          endDate: 30,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "date-range",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        startMonth: 1,
        startDate: 1,
        endMonth: 12,
        endDate: 31,
        automationId: 1,
      });
    });

    it("should return a 404 if the automation does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "sensor",
      )) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
    });

    it("should return a 404 if the condition does not exist", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "sensor",
      )) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Condition with Id 1 not found."]);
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
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await getOneOfByTypeAsync(
        mockRequest,
        mockResponse,
        "sensor",
      )) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });

  describe("addAsync", () => {
    let sprootDB: MockSprootDB;
    beforeEach(() => {
      sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
    });
    it("should return a 201 and the sensor condition added to the automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sensorList = sinon.createStubInstance(SensorList);
      sinon
        .stub(sensorList, "sensors")
        .value({ "1": { id: 1, name: "Sensor 1", type: "temperature" } });
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.addAsync.resolves(1);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
              case "sensorList":
                return sensorList;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "equal",
          comparisonValue: 50,
          sensorId: 1,
          readingType: "temperature",
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "sensor")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        sensorId: 1,
        readingType: "temperature",
        operator: "equal",
        comparisonValue: 50,
        comparisonLookback: null,
        automationId: 1,
        sensorName: "Sensor 1",
      });
    });

    it("should return a 201 and the output condition added to the automation", async () => {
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
      const automationService = {
        addOutputConditionAsync: sinon.stub().resolves(1),
      };

      sinon.stub(outputList, "outputs").value({ "1": { id: 1, name: "Output 1" } });
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
              case "outputList":
                return outputList;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "equal",
          comparisonValue: 50,
          outputId: 1,
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "output")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        outputId: 1,
        operator: "equal",
        comparisonValue: 50,
        comparisonLookback: null,
        metric: "value",
        automationId: 1,
        outputName: "Output 1",
      });
      assert.isTrue(
        automationService.addOutputConditionAsync.calledOnceWithExactly(
          1,
          "allOf",
          "equal",
          50,
          null,
          1,
          "value",
        ),
      );
    });

    it("should return a 201 and the time condition added to the automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.time.addAsync.resolves(1);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "time")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        startTime: "12:00",
        endTime: "13:00",
        repeatInterval: null,
        repeatDuration: null,
        phaseAnchorType: null,
        phaseAnchorValue: null,
        startOffsetSeconds: null,
        endOffsetSeconds: null,
        automationId: 1,
      });
    });

    it("should return a 201 and the weekday condition added to the automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.addAsync.resolves(1);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          weekdays: 127,
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "weekday")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        weekdays: 127,
        automationId: 1,
      });
    });

    it("should return a 201 and the month condition added to the automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.month.addAsync.resolves(1);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          months: 4095,
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "month")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        months: 4095,
        automationId: 1,
      });
    });

    it("should return a 201 and the date range condition added to the automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.addAsync.resolves(1);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          startMonth: 1,
          startDate: 1,
          endMonth: 12,
          endDate: 31,
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse, "date-range")) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "allOf",
        startMonth: 1,
        startDate: 1,
        endMonth: 12,
        endDate: 31,
        automationId: 1,
      });
    });

    it("should return a 400 if the sensor does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "sensorList":
                return { sensors: {} };
              case "automationService":
                return sinon.createStubInstance(AutomationService);
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "less",
          comparisonValue: 5,
          sensorId: 1,
          readingType: "temperature",
        },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Sensor does not exist."]);
    });

    it("should return a 400 for an output that does not exist and a power below 0", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "outputList":
                return { outputs: {} };
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "less",
          comparisonValue: -1,
          outputId: 1,
          metric: "watts",
        },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse, "output")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, [
        "Output does not exist.",
        "Comparison value must be 0 or more for watts.",
      ]);
    });

    const between = { startTime: "08:00", endTime: "17:00" };
    const repeating = { repeatInterval: 30, repeatDuration: 10 };
    for (const [time, detail] of [
      [{ endTime: "17:00" }, "End time requires a start time."],
      [{ startOffsetSeconds: 60 }, "Start offset requires a start time."],
      [
        { startTime: "08:00", startOffsetSeconds: 60 },
        "Start offset is only supported for solar/lunar time points.",
      ],
      [{ startTime: "08:00", endOffsetSeconds: 60 }, "End offset requires an end time."],
      [
        { ...between, endOffsetSeconds: 60 },
        "End offset is only supported for solar/lunar time points.",
      ],
      [
        { repeatInterval: 30 },
        "Repeat interval and repeat duration must either both be set or both be null.",
      ],
      [{ phaseAnchorType: "epoch" }, "Phase anchor requires a repeat pattern."],
      [
        { repeatInterval: 10, repeatDuration: 10 },
        "Repeat duration must be less than repeat interval.",
      ],
      [{ ...repeating, startTime: "08:00" }, "Once schedules do not support repeat patterns."],
      [
        { ...repeating, phaseAnchorType: "clock", phaseAnchorValue: "25:00" },
        "Time-point phase anchors require either an HH:MM value or a supported solar/lunar point.",
      ],
      [
        { ...repeating, phaseAnchorType: "fixed", phaseAnchorValue: "soon" },
        "Fixed phase anchors require a valid absolute timestamp.",
      ],
      [
        { ...repeating, phaseAnchorType: "window" },
        "Window phase anchors require a between window.",
      ],
      [
        { ...repeating, ...between, phaseAnchorType: "window", phaseAnchorValue: "08:00" },
        "Window phase anchors do not accept a phase anchor value.",
      ],
      [
        { ...repeating, phaseAnchorType: "epoch", phaseAnchorValue: "08:00" },
        "This phase anchor type does not accept a phase anchor value.",
      ],
    ] as const) {
      it(`should return a 400 for the time condition ${JSON.stringify(time)}`, async () => {
        const sprootDB = createStubSprootDB();
        sprootDB.automations.getByIdAsync.resolves([
          { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
        ]);
        const request = {
          app: { get: (dependency: string) => (dependency === "sprootDB" ? sprootDB : undefined) },
          params: { automationId: "1" },
          body: { groupType: "allOf", ...time },
        } as unknown as Request;

        const error = (await addAsync(
          request,
          { locals: {} } as Response,
          "time",
        )) as ErrorResponse;

        assert.equal(error.statusCode, 400);
        assert.deepEqual(error.error.details, [detail]);
      });
    }

    it("should return a 400 for a day that its month does not have", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: { groupType: "allOf", startMonth: 4, startDate: 31, endMonth: 2, endDate: 30 },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse, "date-range")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Invalid start date.", "Invalid end date."]);
    });

    it("should return a 404 if the automation does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "equal",
          comparisonValue: 50,
          sensorId: 1,
          readingType: "temperature",
        },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
        },
        body: {
          groupType: "allOf",
          operator: "equal",
          comparisonValue: 50,
          sensorId: 1,
          readingType: "temperature",
        },
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });

  describe("updateAsync", () => {
    let sprootDB: MockSprootDB;
    beforeEach(() => {
      sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
    });
    it("should return a 200 and the sensor condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.updateAsync.resolves();
      const sensorList = sinon.createStubInstance(SensorList);
      sinon
        .stub(sensorList, "sensors")
        .value({ "2": { id: 2, name: "Sensor 2", type: "temperature" } });
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
              case "sensorList":
                return sensorList;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          operator: "less",
          comparisonValue: 51,
          sensorId: 2,
          readingType: "humidity",
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse, "sensor")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        sensorId: 2,
        readingType: "humidity",
        operator: "less",
        comparisonValue: 51,
        comparisonLookback: null,
        automationId: 1,
        sensorName: "Sensor 2",
      });
    });

    it("should return a 200 and the output condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.output.updateAsync.resolves();
      const outputList = sinon.createStubInstance(OutputList);
      sinon.stub(outputList, "outputs").value({ "2": { id: 2, name: "Output 2" } });
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
              case "outputList":
                return outputList;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          operator: "less",
          comparisonValue: 51,
          outputId: 2,
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse, "output")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        outputId: 2,
        operator: "less",
        comparisonValue: 51,
        comparisonLookback: null,
        metric: "value",
        automationId: 1,
        outputName: "Output 2",
      });
    });

    it("should clear the hold time when null is sent, and keep it when it is left out", async () => {
      for (const type of ["sensor", "output"] as const) {
        for (const [body, expected] of [
          [{ comparisonLookback: null }, null],
          [{}, 10],
        ] as const) {
          const sprootDB = createStubSprootDB();
          sprootDB.automations.getByIdAsync.resolves([{ id: 1 } as AutomationConfiguration]);
          const saved = {
            id: 1,
            groupType: "allOf",
            operator: "less",
            comparisonValue: 5,
            comparisonLookback: 10,
          };
          sprootDB.automations.conditions.sensor.getAsync.resolves([
            { ...saved, sensorId: 1, readingType: "temperature" } as SensorConditionConfiguration,
          ]);
          sprootDB.automations.conditions.output.getAsync.resolves([
            { ...saved, outputId: 1, metric: "value" } as OutputConditionConfiguration,
          ]);
          const updateConditionAsync = sinon.stub().resolves();
          const dependencies: Record<string, unknown> = {
            sprootDB,
            automationService: { updateConditionAsync },
            sensorList: { sensors: { 1: { id: 1, name: "Sensor" } } },
            outputList: { outputs: { 1: { id: 1, name: "Output" } } },
          };
          const mockRequest = {
            app: { get: (key: string) => dependencies[key] },
            params: { automationId: "1", conditionId: "1" },
            body,
          } as unknown as Request;
          const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

          const success = await updateAsync(mockRequest, mockResponse, type);

          assert.equal(success.statusCode, 200);
          assert.strictEqual(updateConditionAsync.firstCall.args[1].comparisonLookback, expected);
        }
      }
    });

    it("should return a 200 and the time condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
        } as TimeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.updateAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          startTime: "13:00",
          endTime: "14:00",
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse, "time")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        startTime: "13:00",
        endTime: "14:00",
        repeatInterval: null,
        repeatDuration: null,
        phaseAnchorType: null,
        phaseAnchorValue: null,
        startOffsetSeconds: null,
        endOffsetSeconds: null,
        automationId: 1,
      });
    });

    it("should return a 200 and the weekday condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.updateAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          weekdays: 127,
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse, "weekday")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        weekdays: 127,
        automationId: 1,
      });
    });

    it("should return a 200 and the month condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 4095, automationId: 1 } as MonthConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.updateAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          month: 4095,
        },
      } as unknown as Request;

      const success = (await updateAsync(mockRequest, mockResponse, "month")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        months: 4095,
        automationId: 1,
      });
    });

    it("should return a 200 and the date range condition updated for the automation", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 31,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.updateAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          startMonth: 1,
          startDate: 31,
          endMonth: 12,
          endDate: 31,
        },
      } as unknown as Request;

      const success = (await updateAsync(
        mockRequest,
        mockResponse,
        "date-range",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, {
        id: 1,
        groupType: "anyOf",
        startMonth: 1,
        startDate: 31,
        endMonth: 12,
        endDate: 31,
        automationId: 1,
      });
    });

    it("should return a 400 if the sensor does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "sensorList":
                return { sensors: {} };
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: { sensorId: 2 },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Sensor does not exist."]);
    });

    it("should return a 400 if the output does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "outputList":
                return { outputs: {} };
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: { outputId: 2 },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "output")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Output does not exist."]);
    });

    it("should return a 400 when the saved end time is left without a start time", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        } as TimeConditionConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: { startTime: null },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "time")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["End time requires a start time."]);
    });

    it("should return a 400 when the new month does not have the saved day", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 31,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: { startMonth: 2, endMonth: 2, endDate: 29 },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "date-range")) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Invalid start date."]);
    });

    it("should return a 404 if the automation does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          operator: "less",
          comparisonValue: 51,
          sensorId: 2,
          readingType: "humidity",
        },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
    });

    it("should return a 404 if the condition does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          operator: "less",
          comparisonValue: 51,
          sensorId: 2,
          readingType: "humidity",
        },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Sensor condition with Id 1 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
        body: {
          groupType: "anyOf",
          operator: "less",
          comparisonValue: 51,
          sensorId: 2,
          readingType: "humidity",
        },
      } as unknown as Request;

      const error = (await updateAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });

  describe("deleteAsync", () => {
    it("should return a 200 with a message (sensor)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          sensorId: 1,
          readingType: "temperature",
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          sensorName: "Sensor 1",
          comparisonLookback: null,
        } as SensorConditionConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse, "sensor")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 200 with a message (output)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          outputId: 1,
          operator: "equal",
          comparisonValue: 50,
          automationId: 1,
          outputName: "Output 1",
          metric: "value",
          comparisonLookback: null,
        } as OutputConditionConfiguration,
      ]);
      sprootDB.automations.conditions.output.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse, "output")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 200 with a message (time)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.time.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startTime: "12:00",
          endTime: "13:00",
          automationId: 1,
          startOffsetSeconds: null,
          endOffsetSeconds: null,
          repeatInterval: null,
          repeatDuration: null,
          phaseAnchorType: null,
          phaseAnchorValue: null,
        } as TimeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.time.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse, "time")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 200 with a message (weekday)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          weekdays: 127,
          automationId: 1,
        } as WeekdayConditionConfiguration,
      ]);
      sprootDB.automations.conditions.weekday.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse, "weekday")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 200 with a message (month)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.month.getAsync.resolves([
        { id: 1, groupType: "allOf", months: 4095, automationId: 1 } as MonthConditionConfiguration,
      ]);
      sprootDB.automations.conditions.month.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse, "month")) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 200 with a message (dateRange)", async () => {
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
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.dateRange.getAsync.resolves([
        {
          id: 1,
          groupType: "allOf",
          startMonth: 1,
          startDate: 31,
          endMonth: 12,
          endDate: 31,
          automationId: 1,
        } as DateRangeConditionConfiguration,
      ]);
      sprootDB.automations.conditions.month.deleteAsync.resolves();
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(
        mockRequest,
        mockResponse,
        "date-range",
      )) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(success.content?.data, { message: "Condition deleted successfully." });
    });

    it("should return a 404 if the automation does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return sinon.createStubInstance(AutomationService);
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Automation with Id 1 not found."]);
    });

    it("should return a 404 if the condition does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "Automation 1", operator: "and" } as AutomationConfiguration,
      ]);
      sprootDB.automations.conditions.sensor.getAsync.resolves([]);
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return sinon.createStubInstance(AutomationService);
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Sensor condition with Id 1 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));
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
          get: (_dependency: string) => {
            switch (_dependency) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return sinon.createStubInstance(AutomationService);
            }
          },
        },
        params: {
          automationId: "1",
          conditionId: "1",
        },
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse, "sensor")) as ErrorResponse;
      assert.equal(error.statusCode, 503);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.deepEqual(error.error.details, ["Database unreachable"]);
    });
  });
});

const createMockSprootDB = (): MockSprootDB => {
  const stub = () => sinon.stub();
  return {
    sensors: {
      getAllAsync: stub(),
      getByIdAsync: stub(),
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
