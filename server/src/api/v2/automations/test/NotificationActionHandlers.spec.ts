import { MockSprootDB, notificationAction } from "../../../../test/stubs";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import {
  addAsync,
  deleteAsync,
  getAsync,
  getByIdAsync,
  getActiveNotificationsAsync,
  renderAsync,
  getPlaceholdersAsync,
  getMissingPlaceholdersAsync,
  updateAsync,
  validateNotificationActionSettings,
} from "../handlers/NotificationActionHandlers";
import { NotificationMessageRenderer } from "../../../../automation/notifications/NotificationMessageRenderer";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { SDBAutomation } from "@sproot/common/database/SDBAutomation";
import { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";

import { assert } from "chai";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import sinon from "sinon";
import { AutomationService } from "../../../../automation/AutomationService";
import { TimeExpressionResolver } from "../../../../automation/conditions/TimeExpressionResolver";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";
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
        getOutputActionAsync: sinon.stub(),
        addAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
      notification: {
        getAllAsync: sinon.stub(),
        getAsync: sinon.stub(),
        getNotificationActionByIdAsync: sinon.stub().resolves([]),
        addAsync: sinon.stub(),
        updateAsync: sinon.stub(),
        deleteAsync: sinon.stub(),
      },
    },
  } as unknown as MockSprootDB["automations"];
  return sprootDB;
};

describe("NotificationActionHandlers.ts tests", () => {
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
    it("should return a 200 and a list of all notification actions", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getAllAsync.resolves([
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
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
      assert.isTrue(sprootDB.automations.actions.notification.getAsync.notCalled);
      assert.isTrue(sprootDB.automations.actions.notification.getAllAsync.calledOnce);
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, [
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
      ]);
    });

    it("should return a 200 and a notification action for a specific automation", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getAsync.resolves([
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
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
      assert.isTrue(sprootDB.automations.actions.notification.getAsync.calledOnce);
      assert.isTrue(sprootDB.automations.actions.notification.getAllAsync.notCalled);
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, [
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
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
      sprootDB.automations.actions.notification.getAllAsync.rejects(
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
        originalUrl: "/api/v2/notification-actions",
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
    it("should return a 200 and the requested notification action", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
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
          notificationActionId: "1",
        },
      } as unknown as Request;

      const success = (await getByIdAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(
        success.content?.data,
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
      );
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
          notificationActionId: "a",
        },
        originalUrl: "/api/v2/notification-actions/a",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Invalid or missing notification action Id."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 404 if the notification action does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          notificationActionId: "1",
        },
        originalUrl: "/api/v2/notification-actions/1",
      } as unknown as Request;

      const error = (await getByIdAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Notification action with Id 1 not found."]);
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
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.rejects(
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
          notificationActionId: "1",
        },
        originalUrl: "/api/v2/notification-actions/1",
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
    it("should return a 201 and the created notification action", async () => {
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
        { id: 1, name: "test", operator: "or" } as SDBAutomation,
      ]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.notification.addAsync.resolves(1);
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
      ]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        body: {
          automationId: "1",
          subject: "Test Subject",
          content: "Test Content",
        },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 201);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(
        success.content?.data,
        notificationAction({
          id: 1,
          automationId: 1,
          subject: "Test Subject",
          content: "Test Content",
        }),
      );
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
              case "automationService":
                return {};
            }
          },
        },
        body: {
          automationId: "a",
          subject: "",
          content: "   ",
        },
        originalUrl: "/api/v2/notification-actions",
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, [
        "Invalid or missing automation Id.",
        "Subject is required.",
        "Content is required.",
      ]);
      assert.equal(error.error.url, mockRequest.originalUrl);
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
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        body: {
          automationId: "1",
          subject: "Test Subject",
          content: "Test Content",
        },
        originalUrl: "/api/v2/notification-actions",
      } as unknown as Request;

      const error = (await addAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Automation not found."]);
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
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.getByIdAsync.rejects(new Error("Database unreachable"));

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        body: {
          automationId: "1",
          subject: "Test Subject",
          content: "Test Content",
        },
        originalUrl: "/api/v2/notification-actions",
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

  describe("deleteAsync", () => {
    it("should return a 200 if the notification action was deleted successfully", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([
        { id: 1, automationId: 1, subject: "Test", content: "Test" } as SDBNotificationAction,
      ]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const mockRequest = {
        app: {
          get: (key: string) => {
            switch (key) {
              case "sprootDB":
                return sprootDB;
              case "automationService":
                return automationService;
            }
          },
        },
        params: {
          notificationActionId: "1",
        },
      } as unknown as Request;

      const success = (await deleteAsync(mockRequest, mockResponse)) as SuccessResponse;
      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, "Notification action deleted successfully.");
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
              case "automationService":
                return {};
            }
          },
        },
        params: {
          notificationActionId: "a",
        },
        originalUrl: "/api/v2/notification-actions/a",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 400);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Bad Request");
      assert.deepEqual(error.error.details, ["Invalid or missing notification action Id."]);
      assert.equal(error.error.url, mockRequest.originalUrl);
    });

    it("should return a 404 if the notification action does not exist", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const sprootDB = createStubSprootDB();
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([]);

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "sprootDB") {
              return sprootDB;
            }
          },
        },
        params: {
          notificationActionId: "1",
        },
        originalUrl: "/api/v2/notification-actions/1",
      } as unknown as Request;

      const error = (await deleteAsync(mockRequest, mockResponse)) as ErrorResponse;
      assert.equal(error.statusCode, 404);
      assert.equal(error.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(error.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.equal(error.error.name, "Not Found");
      assert.deepEqual(error.error.details, ["Notification action with Id 1 not found."]);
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
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.rejects(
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
          notificationActionId: "1",
        },
        originalUrl: "/api/v2/notification-actions/1",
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

  describe("getActiveNotificationsAsync", () => {
    it("should return a 200 and active notifications with payload", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const mockNotificationActionManager = {
        getActiveNotificationsAsync: sinon.stub().resolves({
          lastRunAt: 1713523200000,
          notifications: [
            {
              notificationId: 1,
              subject: "Temperature Alert",
              content: "Temperature exceeded threshold",
              payload: {
                automationId: 1,
                automationName: "Temperature Threshold",
                operator: "or" as const,
                conditions: {
                  allOf: [],
                  anyOf: [],
                  oneOf: [],
                },
              },
              conditionsMet: true,
              episode: { id: 12, triggeredAt: "2026-12-19T23:32:00.000Z", unknownSince: null },
            },
          ],
        }),
      };

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "notificationActionManager") {
              return mockNotificationActionManager;
            }
          },
        },
        originalUrl: "/api/v2/notification-actions/active",
      } as unknown as Request;

      const success = (await getActiveNotificationsAsync(
        mockRequest,
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.equal(success.timestamp, mockResponse.locals["defaultProperties"]["timestamp"]);
      assert.equal(success.requestId, mockResponse.locals["defaultProperties"]["requestId"]);
      assert.deepEqual(success.content?.data, {
        lastRunAt: 1713523200000,
        notifications: [
          {
            notificationId: 1,
            subject: "Temperature Alert",
            content: "Temperature exceeded threshold",
            payload: {
              automationId: 1,
              automationName: "Temperature Threshold",
              operator: "or",
              conditions: {
                allOf: [],
                anyOf: [],
                oneOf: [],
              },
            },
            conditionsMet: true,
            episode: { id: 12, triggeredAt: "2026-12-19T23:32:00.000Z", unknownSince: null },
          },
        ],
      });
    });

    it("should return empty notifications when no automations are triggered", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const mockNotificationActionManager = {
        getActiveNotificationsAsync: sinon.stub().resolves({
          lastRunAt: 0,
          notifications: [],
        }),
      };

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "notificationActionManager") {
              return mockNotificationActionManager;
            }
          },
        },
        originalUrl: "/api/v2/notification-actions/active",
      } as unknown as Request;

      const success = (await getActiveNotificationsAsync(
        mockRequest,
        mockResponse,
      )) as SuccessResponse<{ lastRunAt: number; notifications: unknown[] }>;

      assert.equal(success.statusCode, 200);
      assert.equal(success.content?.data?.lastRunAt, 0);
      assert.lengthOf(success.content!.data.notifications, 0);
    });

    it("should return a 503 if the notification action manager throws an error", async () => {
      const mockResponse = {
        locals: {
          defaultProperties: {
            timestamp: new Date().toISOString(),
            requestId: "1234",
          },
        },
      } as unknown as Response;

      const mockNotificationActionManager = {
        getActiveNotificationsAsync: sinon.stub().rejects(new Error("Manager error")),
      };

      const mockRequest = {
        app: {
          get: (key: string) => {
            if (key === "notificationActionManager") {
              return mockNotificationActionManager;
            }
          },
        },
        originalUrl: "/api/v2/notification-actions/active",
      } as unknown as Request;

      const error = (await getActiveNotificationsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error?.name, "Service Unavailable");
      assert.deepEqual(error.error?.details, ["Manager error"]);
      assert.equal(error.error?.url, mockRequest.originalUrl);
    });
  });
  describe("validateNotificationActionSettings", () => {
    it("accepts every field within its range", () => {
      const body = {
        subject: "Cold",
        content: "It is cold",
        severity: "failure",
        notifyOnResolve: false,
        triggerDelaySeconds: 0,
        resolveDelaySeconds: 86_400,
        cooldownSeconds: 300,
        renotifySeconds: 3600,
      };
      assert.deepEqual(validateNotificationActionSettings(body, false), {
        settings: body as Partial<SDBNotificationAction>,
        errors: [],
      });
      assert.deepEqual(
        validateNotificationActionSettings({ renotifySeconds: null }, true).settings,
        { renotifySeconds: null },
      );
    });

    it("requires a subject and content unless the change is partial", () => {
      assert.deepEqual(validateNotificationActionSettings({}, false).errors, [
        "Subject is required.",
        "Content is required.",
      ]);
      assert.deepEqual(validateNotificationActionSettings({}, true), { settings: {}, errors: [] });
      assert.deepEqual(validateNotificationActionSettings({ subject: " " }, true).errors, [
        "Subject is required.",
      ]);
    });

    it("rejects each field outside its range", () => {
      const { errors } = validateNotificationActionSettings(
        {
          subject: "x".repeat(129),
          severity: "critical",
          notifyOnResolve: "yes",
          triggerDelaySeconds: -1,
          resolveDelaySeconds: 1.5,
          cooldownSeconds: 86_401,
          renotifySeconds: 59,
        },
        true,
      );
      assert.deepEqual(errors, [
        "Subject must be at most 128 characters.",
        "Severity must be one of info, success, warning, failure.",
        "Notify on resolve must be true or false.",
        "Trigger delay must be a whole number of seconds from 0 to 86400.",
        "Resolve delay must be a whole number of seconds from 0 to 86400.",
        "Cooldown must be a whole number of seconds from 0 to 86400.",
        "Reminder interval must be null or a whole number of seconds from 60 to 604800.",
      ]);
    });
  });

  describe("addAsync with notification settings", () => {
    it("stores the settings given and returns the stored action", async () => {
      const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "test", operator: "or" } as SDBAutomation,
      ]);
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.actions.notification.addAsync.resolves(4);
      const stored = notificationAction({ id: 4, automationId: 1, severity: "failure" });
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([stored]);
      const mockRequest = {
        app: {
          get: (key: string) => (key === "sprootDB" ? sprootDB : automationService),
        },
        body: { automationId: 1, subject: "Cold", content: "It is cold", severity: "failure" },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.deepEqual(success.content?.data, stored);
      assert.deepEqual(sprootDB.automations.actions.notification.addAsync.firstCall.args, [
        1,
        { subject: "Cold", content: "It is cold", severity: "failure" },
      ]);
    });
  });

  describe("updateAsync", () => {
    const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

    async function requestFor(
      sprootDB: MockSprootDB,
      notificationActionId: string,
      body: Record<string, unknown>,
    ) {
      const automationService = await createAutomationServiceAsync(sprootDB);
      return {
        app: { get: (key: string) => (key === "sprootDB" ? sprootDB : automationService) },
        params: { notificationActionId },
        body,
        originalUrl: `/api/v2/notification-actions/${notificationActionId}`,
      } as unknown as Request;
    }

    it("should return a 200 and the updated notification action", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.notification.updateAsync.resolves(1);
      const updated = notificationAction({ id: 2, automationId: 1, cooldownSeconds: 0 });
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([updated]);

      const success = (await updateAsync(
        await requestFor(sprootDB, "2", { cooldownSeconds: 0 }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.deepEqual(success.content?.data, updated);
      assert.deepEqual(sprootDB.automations.actions.notification.updateAsync.firstCall.args, [
        2,
        { cooldownSeconds: 0 },
      ]);
    });

    it("should return a 400 for an invalid id or invalid fields", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);

      const badId = (await updateAsync(
        await requestFor(sprootDB, "abc", {}),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(badId.statusCode, 400);
      assert.deepEqual(badId.error.details, ["Invalid or missing notification action Id."]);

      const badFields = (await updateAsync(
        await requestFor(sprootDB, "2", { severity: "loud" }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(badFields.statusCode, 400);
      assert.deepEqual(badFields.error.details, [
        "Severity must be one of info, success, warning, failure.",
      ]);
      assert.isTrue(sprootDB.automations.actions.notification.updateAsync.notCalled);
    });

    it("should return a 404 if the notification action does not exist", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.notification.updateAsync.resolves(0);

      const error = (await updateAsync(
        await requestFor(sprootDB, "99", { subject: "New" }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 404);
      assert.deepEqual(error.error.details, ["Notification action with Id 99 not found."]);
    });

    it("should return a 503 if the database is unreachable", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.notification.updateAsync.rejects(
        new Error("Database unreachable"),
      );

      const error = (await updateAsync(
        await requestFor(sprootDB, "2", { subject: "New" }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(error.statusCode, 503);
      assert.equal(error.error.name, "Service Unavailable");
      assert.deepEqual(error.error.details, [
        "Failed to update notification action: Database unreachable",
      ]);
    });
  });
  describe("destinationIds", () => {
    const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

    function withDestinations(sprootDB: MockSprootDB, ids: number[]) {
      (sprootDB as unknown as { notificationDestinations: object }).notificationDestinations = {
        getAllAsync: sinon.stub().resolves(ids.map((id) => ({ id }))),
      };
    }

    it("accepts a list of destination ids, removing duplicates", () => {
      const { settings, errors } = validateNotificationActionSettings(
        { destinationIds: [3, 1, 3] },
        true,
      );
      assert.isEmpty(errors);
      assert.deepEqual(settings.destinationIds, [1, 3]);
    });

    it("rejects anything but a list of positive integers", () => {
      for (const destinationIds of [3, "1", [0], [1.5], ["1"], null, Array(51).fill(1)]) {
        const { errors } = validateNotificationActionSettings({ destinationIds }, true);
        assert.deepEqual(errors, ["Destinations must be a list of at most 50 destination Ids."]);
      }
    });

    it("stores the destinations given when the action is created", async () => {
      const sprootDB = createStubSprootDB();
      withDestinations(sprootDB, [1, 2]);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "test", operator: "or" } as SDBAutomation,
      ]);
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      sprootDB.automations.actions.notification.addAsync.resolves(4);
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([
        notificationAction({ id: 4, automationId: 1, destinationIds: [2] }),
      ]);
      const mockRequest = {
        app: { get: (key: string) => (key === "sprootDB" ? sprootDB : automationService) },
        body: { automationId: 1, subject: "Cold", content: "It is cold", destinationIds: [2] },
      } as unknown as Request;

      const success = (await addAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(success.statusCode, 201);
      assert.deepEqual(sprootDB.automations.actions.notification.addAsync.firstCall.args[1], {
        subject: "Cold",
        content: "It is cold",
        destinationIds: [2],
      });
    });

    it("returns 400 for destinations that do not exist, on create and update", async () => {
      const sprootDB = createStubSprootDB();
      withDestinations(sprootDB, [1]);
      sprootDB.automations.getByIdAsync.resolves([
        { id: 1, name: "test", operator: "or" } as SDBAutomation,
      ]);
      sprootDB.automations.getAllAsync.resolves([]);
      const automationService = await createAutomationServiceAsync(sprootDB);
      const app = { get: (key: string) => (key === "sprootDB" ? sprootDB : automationService) };

      const created = (await addAsync(
        {
          app,
          body: {
            automationId: 1,
            subject: "Cold",
            content: "It is cold",
            destinationIds: [1, 8, 9],
          },
          originalUrl: "/api/v2/notification-actions",
        } as unknown as Request,
        mockResponse,
      )) as ErrorResponse;
      const updated = (await updateAsync(
        {
          app,
          params: { notificationActionId: "2" },
          body: { destinationIds: [9] },
          originalUrl: "/api/v2/notification-actions/2",
        } as unknown as Request,
        mockResponse,
      )) as ErrorResponse;

      assert.equal(created.statusCode, 400);
      assert.deepEqual(created.error.details, ["Unknown notification destination Ids: 8, 9."]);
      assert.equal(updated.statusCode, 400);
      assert.deepEqual(updated.error.details, ["Unknown notification destination Ids: 9."]);
      assert.isTrue(sprootDB.automations.actions.notification.addAsync.notCalled);
      assert.isTrue(sprootDB.automations.actions.notification.updateAsync.notCalled);
    });

    it("clears the destinations with an empty list, without looking them up", async () => {
      const sprootDB = createStubSprootDB();
      sprootDB.automations.getAllAsync.resolves([]);
      sprootDB.automations.actions.notification.updateAsync.resolves(1);
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.resolves([
        notificationAction({ id: 2, automationId: 1 }),
      ]);
      const automationService = await createAutomationServiceAsync(sprootDB);

      const success = (await updateAsync(
        {
          app: { get: (key: string) => (key === "sprootDB" ? sprootDB : automationService) },
          params: { notificationActionId: "2" },
          body: { destinationIds: [] },
        } as unknown as Request,
        mockResponse,
      )) as SuccessResponse;

      assert.equal(success.statusCode, 200);
      assert.deepEqual(sprootDB.automations.actions.notification.updateAsync.firstCall.args, [
        2,
        { destinationIds: [] },
      ]);
    });
  });
  describe("resolveContent", () => {
    it("accepts text or null, and rejects anything else", () => {
      assert.deepEqual(
        validateNotificationActionSettings({ resolveContent: "Warm again" }, true).settings,
        { resolveContent: "Warm again" },
      );
      assert.deepEqual(
        validateNotificationActionSettings({ resolveContent: null }, true).settings,
        { resolveContent: null },
      );
      for (const resolveContent of ["", "  ", 4]) {
        assert.deepEqual(validateNotificationActionSettings({ resolveContent }, true).errors, [
          "Resolve message must be null or text.",
        ]);
      }
    });
  });

  describe("renderAsync", () => {
    const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;
    const evaluation = {
      automationId: 1,
      automationName: "Old name",
      operator: "or" as const,
      conditions: {
        allOf: [
          {
            condition: {
              kind: "output" as const,
              id: 5,
              outputId: 4,
              operator: "greaterOrEqual" as const,
              comparisonValue: 50,
              comparisonLookback: null,
            },
            result: true,
            observedValue: 75,
            observedAt: "2026-12-20T15:53:00.000Z",
          },
        ],
        anyOf: [],
        oneOf: [],
      },
    };

    function requestFor(
      body: Record<string, unknown>,
      options: {
        automation?: SDBAutomation | null;
        lastEvaluation?: typeof evaluation;
        openEpisode?: {
          id: number;
          triggeredAt: Date;
          triggerConditions: typeof evaluation.conditions;
        };
        conditionIds?: Partial<
          Record<"sensor" | "output" | "time" | "weekday" | "month" | "dateRange", number[]>
        >;
        dbError?: Error;
        actionAutomationId?: number | null;
      } = {},
    ) {
      const sprootDB = createStubSprootDB();
      const actionAutomationId =
        options.actionAutomationId === undefined ? 1 : options.actionAutomationId;
      sprootDB.automations.actions.notification.getNotificationActionByIdAsync.callsFake(
        async (id: number) =>
          actionAutomationId == null
            ? []
            : [notificationAction({ id, automationId: actionAutomationId })],
      );
      const conditionIds = options.conditionIds ?? { output: [5] };
      for (const kind of ["sensor", "output", "time", "weekday", "month", "dateRange"] as const) {
        sprootDB.automations.conditions[kind].getAsync.resolves(
          (conditionIds[kind] ?? []).map((id) => ({ id })) as never,
        );
      }
      if (options.dbError) {
        sprootDB.automations.getByIdAsync.rejects(options.dbError);
      } else {
        sprootDB.automations.getByIdAsync.resolves(
          options.automation === null
            ? []
            : [options.automation ?? ({ id: 1, name: "Bench", operator: "or" } as SDBAutomation)],
        );
      }
      const services: Record<string, unknown> = {
        [DI_KEYS.SprootDB]: sprootDB,
        [DI_KEYS.AutomationService]: { getLastEvaluation: () => options.lastEvaluation },
        [DI_KEYS.NotificationMessageRenderer]: new NotificationMessageRenderer(
          {
            sensor: () => undefined,
            output: (id: number) =>
              id === 4 ? { name: "Heater", isPwm: true, value: 80, watts: null } : undefined,
          },
          async () => "celsius",
          "UTC",
        ),
        [DI_KEYS.NotificationEpisodeTracker]: {
          openEpisodeFor: (id: number) => (id === 2 ? (options.openEpisode ?? null) : null),
        },
      };
      return {
        app: { get: (key: string) => services[key] },
        body,
        originalUrl: "/api/v2/notification-actions/render",
      } as unknown as Request;
    }

    it("renders against the automation's latest evaluation and current values", async () => {
      const response = (await renderAsync(
        requestFor(
          {
            automationId: 1,
            subject: "{{automation.name}}: {{state}}",
            content: "Heater {{output:4}}; {{conditions}}",
          },
          { lastEvaluation: evaluation },
        ),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.content?.data, {
        title: "Bench: triggered",
        body: "Heater 80%; Heater is 75% (at least 50%)",
        missingPlaceholders: [],
      });
    });

    it("renders a resolve with the action's open episode, or one starting now", async () => {
      const body = {
        automationId: 1,
        subject: "Frost",
        content: "Frost",
        resolveContent: "Lasted {{duration}}",
        kind: "resolved",
      };
      const fresh = (await renderAsync(requestFor(body), mockResponse)) as SuccessResponse;
      assert.deepEqual(fresh.content?.data, {
        title: "Resolved: Frost",
        body: "Lasted 0s",
        missingPlaceholders: [],
      });

      const withEpisode = (await renderAsync(
        requestFor(
          { ...body, notificationActionId: 2 },
          {
            openEpisode: {
              id: 9,
              triggeredAt: new Date(Date.now() - 2 * 3_600_000 - 30_000),
              triggerConditions: evaluation.conditions,
            },
          },
        ),
        mockResponse,
      )) as SuccessResponse;
      assert.deepEqual(withEpisode.content?.data, {
        title: "Resolved: Frost",
        body: "Lasted 2h0m",
        missingPlaceholders: [],
      });
    });

    it("rejects a notification action that is missing or belongs to another automation", async () => {
      const body = { automationId: 1, subject: "Frost", content: "Frost", notificationActionId: 2 };

      const missing = (await renderAsync(
        requestFor(body, { actionAutomationId: null }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(missing.statusCode, 404);
      assert.deepEqual(missing.error.details, ["Notification action not found."]);

      const other = (await renderAsync(
        requestFor(body, { actionAutomationId: 3 }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(other.statusCode, 400);
      assert.deepEqual(other.error.details, [
        "Notification action 2 belongs to a different automation.",
      ]);
    });

    it("previews resolve snapshot placeholders with the current readings", async () => {
      const preview = (body: Record<string, unknown>) =>
        renderAsync(
          requestFor(body, { lastEvaluation: evaluation }),
          mockResponse,
        ) as Promise<SuccessResponse>;
      const body = {
        automationId: 1,
        subject: "Heater",
        content: "[{{resolve.condition:output:5.value}}]",
        resolveContent: "{{resolve.condition:output:5.value}} at {{resolve.time}}",
      };

      const triggered = await preview(body);
      assert.equal((triggered.content?.data as { body: string }).body, "[]");
      const resolved = await preview({ ...body, kind: "resolved" });
      assert.match((resolved.content?.data as { body: string }).body, /^75% at \w{3} \d+, /);
    });

    it("lists placeholders that refer to something missing, using the stored conditions", async () => {
      const response = (await renderAsync(
        requestFor(
          {
            automationId: 1,
            subject: "{{sensor:3.temperature}}",
            content: "{{output:4}} {{output:7}} {{condition:time:2.summary}}",
            resolveContent: "{{condition:time:9.summary}} {{trigger.condition:output:5.value}}",
          },
          { conditionIds: { output: [5], time: [2] } },
        ),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(response.statusCode, 200);
      assert.deepEqual(
        (response.content?.data as { missingPlaceholders: string[] }).missingPlaceholders,
        ["{{sensor:3.temperature}}", "{{output:7}}", "{{condition:time:9.summary}}"],
      );
    });

    it("returns 400 for missing or invalid fields", async () => {
      const response = (await renderAsync(
        requestFor({ automationId: "one", subject: "", kind: "loud", notificationActionId: 0 }),
        mockResponse,
      )) as ErrorResponse;

      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.error.details, [
        "Subject is required.",
        "Content is required.",
        "Invalid or missing automation Id.",
        "kind must be one of triggered, renotify, resolved, data_unavailable, data_restored.",
        "notificationActionId must be a positive integer.",
      ]);
    });

    it("returns 404 for a missing automation and 503 when the database is unreachable", async () => {
      const body = { automationId: 1, subject: "Frost", content: "Frost" };
      const missing = (await renderAsync(
        requestFor(body, { automation: null }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(missing.statusCode, 404);
      assert.deepEqual(missing.error.details, ["Automation not found."]);

      const unreachable = (await renderAsync(
        requestFor(body, { dbError: new Error("Database unreachable") }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(unreachable.statusCode, 503);
      assert.equal(unreachable.error.name, "Service Unavailable");
      assert.deepEqual(unreachable.error.details, [
        "Failed to render notification preview: Database unreachable",
      ]);
    });
  });
  describe("getPlaceholdersAsync", () => {
    const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

    function requestFor(query: Record<string, unknown>, automationExists = true, dbError?: Error) {
      const sprootDB = createStubSprootDB();
      if (dbError) {
        sprootDB.automations.getByIdAsync.rejects(dbError);
      } else {
        sprootDB.automations.getByIdAsync.resolves(
          automationExists ? [{ id: 1, name: "Bench", operator: "or" } as SDBAutomation] : [],
        );
      }
      (sprootDB as unknown as { settings: object }).settings = {
        getAsync: sinon.stub().resolves("celsius"),
      };
      const services: Record<string, unknown> = {
        [DI_KEYS.SprootDB]: sprootDB,
        [DI_KEYS.SensorList]: {
          sensors: {
            2: { id: 2, name: "Zeta", units: { humidity: "%rH" } },
            1: { id: 1, name: "Alpha", units: { temperature: "°C" } },
          },
        },
        [DI_KEYS.OutputList]: { outputs: { 4: { id: 4, name: "Heater" } } },
      };
      return {
        app: { get: (key: string) => services[key] },
        query,
        originalUrl: "/api/v2/notification-actions/placeholders",
      } as unknown as Request;
    }

    it("lists the placeholders for the automation, with sensors sorted by name", async () => {
      const response = (await getPlaceholdersAsync(
        requestFor({ automationId: "1" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(response.statusCode, 200);
      const placeholders = (response.content?.data as { placeholder: string }[]).map(
        (entry) => entry.placeholder,
      );
      assert.includeMembers(placeholders, ["{{automation.name}}", "{{output:4}}"]);
      assert.isBelow(
        placeholders.indexOf("{{sensor:1.temperature}}"),
        placeholders.indexOf("{{sensor:2.humidity}}"),
      );
    });

    it("returns 400 for a bad id, 404 for a missing automation and 503 on database errors", async () => {
      for (const automationId of [undefined, "x", "0"]) {
        const response = (await getPlaceholdersAsync(
          requestFor({ automationId }),
          mockResponse,
        )) as ErrorResponse;
        assert.equal(response.statusCode, 400);
      }
      const missing = (await getPlaceholdersAsync(
        requestFor({ automationId: "1" }, false),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(missing.statusCode, 404);
      const failed = (await getPlaceholdersAsync(
        requestFor({ automationId: "1" }, true, new Error("Database unreachable")),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(failed.statusCode, 503);
      assert.deepEqual(failed.error.details, [
        "Failed to list notification placeholders: Database unreachable",
      ]);
    });
  });
  describe("getMissingPlaceholdersAsync", () => {
    const mockResponse = { locals: { defaultProperties: {} } } as unknown as Response;

    function requestFor(
      query: Record<string, unknown>,
      options: { automationExists?: boolean; dbError?: Error } = {},
    ) {
      const sprootDB = createStubSprootDB();
      if (options.dbError) {
        sprootDB.automations.getByIdAsync.rejects(options.dbError);
      } else {
        sprootDB.automations.getByIdAsync.resolves(
          options.automationExists === false
            ? []
            : [{ id: 1, name: "Bench", operator: "or" } as SDBAutomation],
        );
      }
      sprootDB.automations.actions.notification.getAsync.resolves([
        notificationAction({
          id: 3,
          automationId: 1,
          subject: "{{output:4}} and {{output:5}}",
          content: "{{condition:output:7.value}}",
          resolveContent: "{{output:5}} {{condition:output:8.value}}",
        }),
        notificationAction({ id: 6, automationId: 1, subject: "Fine", content: "{{output:4}}" }),
      ]);
      sprootDB.automations.conditions.output.getAsync.resolves([{ id: 7 } as SDBOutputCondition]);
      const services: Record<string, unknown> = {
        [DI_KEYS.SprootDB]: sprootDB,
        [DI_KEYS.NotificationMessageRenderer]: new NotificationMessageRenderer(
          {
            sensor: () => undefined,
            output: (id: number) =>
              id === 4 ? { name: "Heater", isPwm: true, value: 80, watts: null } : undefined,
          },
          async () => "celsius",
          "UTC",
        ),
      };
      return {
        app: { get: (key: string) => services[key] },
        query,
        originalUrl: "/api/v2/notification-actions/missing-placeholders",
      } as unknown as Request;
    }

    it("lists each action's placeholders that refer to deleted items, once each", async () => {
      const response = (await getMissingPlaceholdersAsync(
        requestFor({ automationId: "1" }),
        mockResponse,
      )) as SuccessResponse;

      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.content?.data, [
        {
          notificationActionId: 3,
          missingPlaceholders: ["{{output:5}}", "{{condition:output:8.value}}"],
        },
        { notificationActionId: 6, missingPlaceholders: [] },
      ]);
    });

    it("returns 400 for a bad id, 404 for a missing automation and 503 on database errors", async () => {
      for (const automationId of [undefined, "x", "0"]) {
        const response = (await getMissingPlaceholdersAsync(
          requestFor({ automationId }),
          mockResponse,
        )) as ErrorResponse;
        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.error.details, ["Invalid or missing automation Id."]);
      }
      const missing = (await getMissingPlaceholdersAsync(
        requestFor({ automationId: "1" }, { automationExists: false }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(missing.statusCode, 404);
      const failed = (await getMissingPlaceholdersAsync(
        requestFor({ automationId: "1" }, { dbError: new Error("Database unreachable") }),
        mockResponse,
      )) as ErrorResponse;
      assert.equal(failed.statusCode, 503);
      assert.deepEqual(failed.error.details, [
        "Failed to check notification placeholders: Database unreachable",
      ]);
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
