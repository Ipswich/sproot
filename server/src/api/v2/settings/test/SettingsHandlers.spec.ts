import { describe, it, beforeEach, afterEach } from "mocha";
import { assert } from "chai";
import { createSandbox, SinonSandbox, SinonStub } from "sinon";
import { Request, Response } from "express";
import { getSettingsAsync, updateSettingsAsync } from "../handlers/SettingsHandlers";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { ApplicationSettings } from "@sproot/common/api/v2/Schemas";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SETTINGS } from "../../../../database/settings/SettingsSchema";

describe("SettingsHandlers", () => {
  let sandbox: SinonSandbox;
  let mockRequest: Request;
  let mockResponse: Response;
  let mockService: { getAllAsync: SinonStub; updateAsync: SinonStub };
  let mockRetentionService: { isApplicableDurationAsync: SinonStub };

  beforeEach(() => {
    sandbox = createSandbox();

    mockService = {
      getAllAsync: sandbox.stub().resolves({
        [SETTINGS.sensors.data_retention]: "30 days",
        [SETTINGS.outputs.data_retention]: "60 days",
        [SETTINGS.system.backup_retention]: "30 days",
        [SETTINGS.system.log_debug]: false,
        [SETTINGS.system.latitude]: "40.7128",
        [SETTINGS.system.longitude]: "-74.0060",
      }),
      updateAsync: sandbox.stub().resolves(),
    };

    mockRetentionService = { isApplicableDurationAsync: sandbox.stub().resolves(true) };

    mockRequest = {
      app: {
        get: (key: string) => {
          if (key === DI_KEYS.SettingsService) return mockService;
          if (key === DI_KEYS.RetentionService) return mockRetentionService;
          return undefined;
        },
      },
      originalUrl: "/api/v2/settings",
    } as unknown as Request;

    mockResponse = {
      locals: {
        defaultProperties: { timestamp: "2023-01-01T00:00:00Z", requestId: "abc123" },
      },
    } as unknown as Response;
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe("getSettingsAsync", () => {
    it("should return 200 with all settings", async () => {
      const result = (await getSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.exists(result.content!.data);
      assert.equal(
        (result.content!.data as Record<string, unknown>)[SETTINGS.sensors.data_retention],
        "30 days",
      );
      assert.isTrue(mockService.getAllAsync.calledOnce);
    });

    it("masks the heartbeat URL down to its origin", async () => {
      mockService.getAllAsync.resolves({
        [SETTINGS.notifications.heartbeat_url]: "https://hc-ping.com/secret-check-id",
        [SETTINGS.sensors.data_retention]: "30 days",
      });

      const result = (await getSettingsAsync(
        mockRequest,
        mockResponse,
      )) as SuccessResponse<ApplicationSettings>;

      assert.equal(
        result.content!.data[SETTINGS.notifications.heartbeat_url],
        "https://hc-ping.com/•••",
      );
      assert.equal(result.content!.data[SETTINGS.sensors.data_retention], "30 days");
    });

    it("should return 503 when service throws", async () => {
      mockService.getAllAsync.rejects(new Error("DB error"));

      const result = (await getSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 503);
      assert.equal(result.error!.name, "Service Unavailable");
      assert.include(result.error!.details[0], "Failed to retrieve settings: DB error");
    });
  });

  describe("updateSettingsAsync", () => {
    it("should return 200 with updated keys", async () => {
      mockRequest.body = { [SETTINGS.sensors.data_retention]: "45 days" };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.equal(
        (result.content!.data as Record<string, unknown>)[SETTINGS.sensors.data_retention],
        "45 days",
      );
      assert.isTrue(
        mockService.updateAsync.calledOnceWithExactly({
          [SETTINGS.sensors.data_retention]: "45 days",
        }),
      );
    });

    it("should return 200 with multiple updated keys", async () => {
      mockRequest.body = {
        [SETTINGS.sensors.data_retention]: "45 days",
        [SETTINGS.outputs.data_retention]: "90 days",
      };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse<
        Record<string, unknown>
      >;

      assert.equal(result.statusCode, 200);
      assert.equal(Object.keys(result.content!.data).length, 2);
      assert.isTrue(mockService.updateAsync.calledOnceWithExactly(mockRequest.body));
    });

    it("should return 400 for unknown key", async () => {
      mockRequest.body = { "unknown.key": "value" };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.equal(result.error!.name, "Bad Request");
      assert.include(result.error!.details[0], "Unknown setting key: unknown.key");
      assert.isTrue(mockService.updateAsync.notCalled);
    });

    it("should return 400 for mixed valid and unknown keys", async () => {
      mockRequest.body = {
        [SETTINGS.sensors.data_retention]: "45 days",
        "unknown.key": "value",
      };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.equal(result.error!.details.length, 1);
      assert.include(result.error!.details[0], "Unknown setting key: unknown.key");
      assert.isTrue(mockService.updateAsync.notCalled);
    });

    it("should return 400 for type mismatch (number instead of string)", async () => {
      mockRequest.body = { [SETTINGS.sensors.data_retention]: 123 };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.include(result.error!.details[0], "Invalid type for");
      assert.include(result.error!.details[0], "expected string");
      assert.include(result.error!.details[0], "got number");
      assert.isTrue(mockService.updateAsync.notCalled);
    });

    it("should return 200 for null value (null is accepted for string settings)", async () => {
      mockRequest.body = { [SETTINGS.sensors.data_retention]: null };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.equal(
        (result.content!.data as Record<string, unknown>)[SETTINGS.sensors.data_retention],
        null,
      );
      assert.isTrue(
        mockService.updateAsync.calledOnceWithExactly({ [SETTINGS.sensors.data_retention]: null }),
      );
    });

    it("should return 400 for invalid body (array)", async () => {
      mockRequest.body = ["not", "an", "object"];

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.include(result.error!.details[0], "Request body must be a JSON object");
    });

    it("should return 400 for invalid body (null)", async () => {
      mockRequest.body = null;

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.include(result.error!.details[0], "Request body must be a JSON object");
    });

    it("should return 400 for invalid body (string)", async () => {
      mockRequest.body = "not an object";

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.include(result.error!.details[0], "Request body must be a JSON object");
    });

    it("should return 400 with multiple validation errors", async () => {
      mockRequest.body = {
        [SETTINGS.sensors.data_retention]: 123,
        "unknown.key": "value",
      };

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 400);
      assert.equal(result.error!.details.length, 3);
    });

    it("should return 503 when service throws", async () => {
      mockRequest.body = { [SETTINGS.sensors.data_retention]: "45 days" };
      mockService.updateAsync.rejects(new Error("DB error"));

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

      assert.equal(result.statusCode, 503);
      assert.equal(result.error!.name, "Service Unavailable");
      assert.include(result.error!.details[0], "Failed to update settings: DB error");
    });

    it("should return 200 with empty body (no keys to update)", async () => {
      mockRequest.body = {};

      const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.deepEqual(result.content!.data, {});
      assert.isTrue(mockService.updateAsync.notCalled);
    });

    describe("duration validation for retention settings", () => {
      it("should return 400 for invalid duration unit", async () => {
        mockRequest.body = { [SETTINGS.sensors.data_retention]: "30 foobars" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.equal(result.error!.name, "Bad Request");
        assert.include(result.error!.details[0], "Unknown time unit");
        assert.include(result.error!.details[0], "foobars");
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should return 400 for zero duration amount", async () => {
        mockRequest.body = { [SETTINGS.sensors.data_retention]: "0 days" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "must be positive");
        assert.include(result.error!.details[0], "0");
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should return 400 for malformed duration", async () => {
        mockRequest.body = { [SETTINGS.outputs.data_retention]: "abc" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "does not match expected format");
        assert.isTrue(mockRetentionService.isApplicableDurationAsync.notCalled);
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should return 200 for valid duration with different units", async () => {
        mockRequest.body = {
          [SETTINGS.sensors.data_retention]: "2 weeks",
          [SETTINGS.outputs.data_retention]: "1 hour",
        };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(result.statusCode, 200);
        assert.isTrue(mockService.updateAsync.calledOnceWithExactly(mockRequest.body));
      });

      it("should return 400 for a data retention duration the database cannot apply", async () => {
        mockRetentionService.isApplicableDurationAsync.resolves(false);
        mockRequest.body = { [SETTINGS.outputs.data_retention]: "200000000 years" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "out of range for a retention policy");
        assert.isTrue(
          mockRetentionService.isApplicableDurationAsync.calledOnceWith("200000000 years"),
        );
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should not check backup retention durations against the database", async () => {
        mockRequest.body = { [SETTINGS.system.backup_retention]: "30 days" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(result.statusCode, 200);
        assert.isTrue(mockRetentionService.isApplicableDurationAsync.notCalled);
      });

      it("should validate duration for system.backup_retention", async () => {
        mockRequest.body = { [SETTINGS.system.backup_retention]: "not a duration" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "does not match expected format");
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      for (const key of [
        SETTINGS.notifications.stale_after,
        SETTINGS.notifications.episode_retention,
        SETTINGS.notifications.max_delivery_age,
      ]) {
        it(`should validate duration for ${key} without checking it against the database`, async () => {
          mockRequest.body = { [key]: "15 minutes" };
          const accepted = (await updateSettingsAsync(
            mockRequest,
            mockResponse,
          )) as SuccessResponse;
          assert.equal(accepted.statusCode, 200);
          assert.isTrue(mockRetentionService.isApplicableDurationAsync.notCalled);

          mockRequest.body = { [key]: "soon" };
          const rejected = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;
          assert.equal(rejected.statusCode, 400);
          assert.include(rejected.error!.details[0], "does not match expected format");
        });
      }

      it("should reject a notifications.stale_after shorter than 1 minute", async () => {
        for (const value of ["1 second", "59 seconds"]) {
          mockRequest.body = { [SETTINGS.notifications.stale_after]: value };
          const rejected = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;
          assert.equal(rejected.statusCode, 400);
          assert.deepEqual(rejected.error!.details, [
            "notifications.stale_after must be at least 1 minute",
          ]);
        }
        for (const value of ["60 seconds", "1 minute", null]) {
          mockRequest.body = { [SETTINGS.notifications.stale_after]: value };
          const accepted = (await updateSettingsAsync(
            mockRequest,
            mockResponse,
          )) as SuccessResponse;
          assert.equal(accepted.statusCode, 200);
        }
      });

      it("should reject the masked heartbeat URL sent back as a new value", async () => {
        mockRequest.body = { [SETTINGS.notifications.heartbeat_url]: "https://hc-ping.com/•••" };
        const rejected = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;
        assert.equal(rejected.statusCode, 400);
        assert.deepEqual(rejected.error!.details, [
          "notifications.heartbeat_url is the masked URL shown by Sproot; enter the full URL to replace it",
        ]);
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should accept only celsius or fahrenheit for notifications.temperature_unit", async () => {
        mockRequest.body = { [SETTINGS.notifications.temperature_unit]: "fahrenheit" };
        const accepted = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;
        assert.equal(accepted.statusCode, 200);

        for (const value of ["kelvin", null]) {
          mockRequest.body = { [SETTINGS.notifications.temperature_unit]: value };
          const rejected = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;
          assert.equal(rejected.statusCode, 400);
          assert.deepEqual(rejected.error!.details, [
            "notifications.temperature_unit must be one of celsius, fahrenheit",
          ]);
        }
      });

      it("should accept an http or https URL, or null, for notifications.heartbeat_url", async () => {
        for (const value of [
          "https://hc-ping.com/abc",
          "http://kuma.local:3001/api/push/x",
          null,
        ]) {
          mockRequest.body = { [SETTINGS.notifications.heartbeat_url]: value };
          const accepted = (await updateSettingsAsync(
            mockRequest,
            mockResponse,
          )) as SuccessResponse;
          assert.equal(accepted.statusCode, 200);
          assert.equal(
            (accepted.content!.data as Record<string, unknown>)[
              SETTINGS.notifications.heartbeat_url
            ],
            value == null ? null : `${new URL(value).origin}/•••`,
          );
        }

        for (const value of [
          "hc-ping.com/abc",
          "ftp://host/x",
          "https://a b",
          `https://x/${"a".repeat(2048)}`,
        ]) {
          mockRequest.body = { [SETTINGS.notifications.heartbeat_url]: value };
          const rejected = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;
          assert.equal(rejected.statusCode, 400);
          assert.deepEqual(rejected.error!.details, [
            "notifications.heartbeat_url must be an http or https URL of at most 2048 characters, or null",
          ]);
        }
      });

      it("should accept boolean values for system.log_debug", async () => {
        mockRequest.body = { [SETTINGS.system.log_debug]: true };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(result.statusCode, 200);
        assert.isTrue(
          mockService.updateAsync.calledOnceWithExactly({ [SETTINGS.system.log_debug]: true }),
        );
      });

      it("should reject non-boolean values for system.log_debug", async () => {
        mockRequest.body = { [SETTINGS.system.log_debug]: "true" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "expected boolean");
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should return 400 with errors from multiple retention keys", async () => {
        mockRequest.body = {
          [SETTINGS.sensors.data_retention]: "bad value",
          [SETTINGS.outputs.data_retention]: "0 days",
        };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.isAtLeast(result.error!.details.length, 2);
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should return 200 for null value on retention key (removes policy)", async () => {
        mockRequest.body = { [SETTINGS.sensors.data_retention]: null };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(result.statusCode, 200);
        assert.isTrue(
          mockService.updateAsync.calledOnceWithExactly({
            [SETTINGS.sensors.data_retention]: null,
          }),
        );
      });

      it("should return 400 for empty string on retention key", async () => {
        mockRequest.body = { [SETTINGS.sensors.data_retention]: "" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "empty");
        assert.isTrue(mockService.updateAsync.notCalled);
      });

      it("should accept valid latitude and longitude settings", async () => {
        mockRequest.body = {
          [SETTINGS.system.latitude]: "40.7128",
          [SETTINGS.system.longitude]: "-74.0060",
        };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as SuccessResponse;

        assert.equal(result.statusCode, 200);
        assert.isTrue(mockService.updateAsync.calledOnceWithExactly(mockRequest.body));
      });

      it("should reject an invalid latitude", async () => {
        mockRequest.body = { [SETTINGS.system.latitude]: "100.0" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "must be between -90 and 90");
      });

      it("should reject an invalid longitude", async () => {
        mockRequest.body = { [SETTINGS.system.longitude]: "nope" };

        const result = (await updateSettingsAsync(mockRequest, mockResponse)) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.include(result.error!.details[0], "must be a valid number");
      });
    });
  });
});
