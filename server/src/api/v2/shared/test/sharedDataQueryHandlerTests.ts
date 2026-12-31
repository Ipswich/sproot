import { Request, Response } from "express";
import { assert } from "chai";
import sinon from "sinon";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  InvalidCursorError,
  InvalidDownsampleError,
  MultipleReadingTypesError,
} from "../../../../database/SprootDB";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

interface DataQueryHandlerTestConfig {
  handlerName: string;
  url: string;
  handler: (req: Request, res: Response) => Promise<SuccessResponse | ErrorResponse>;
  repository: "sensors" | "outputs";
  label: string;
  responseData: { data: object; xAxis: object };
  /** Options that only this device has, as the validator leaves them. */
  deviceOptions: Record<string, unknown>;
  invalidDeviceOptions?: Array<{ query: Record<string, unknown>; details: string[] }>;
}

const START = "2024-01-01T00:00:00.000Z";
const END = "2024-01-01T01:00:00.000Z";
const VALID_QUERY = { "timeRange.start": START, "timeRange.end": END };

const encode = (cursor: string) => Buffer.from(cursor).toString("base64");

export function testDataQueryHandlerTests(config: DataQueryHandlerTestConfig) {
  describe(`${config.handlerName} tests`, () => {
    const defaultProperties = { timestamp: START, requestId: "test-req-123" };
    let getByIdAsync: sinon.SinonStub;
    let getDataAsync: sinon.SinonStub;

    /** Calls the handler with a request as the validator leaves it: ids are text, and options are typed. */
    function queryAsync(query: Record<string, unknown> = {}, id = "1") {
      const sprootDB = { [config.repository]: { getByIdAsync, getDataAsync } };
      return config.handler(
        {
          app: { get: (key: string) => (key === DI_KEYS.SprootDB ? sprootDB : undefined) },
          originalUrl: config.url,
          params: { id },
          query: { ...VALID_QUERY, ...query },
        } as unknown as Request,
        { locals: { defaultProperties } } as unknown as Response,
      );
    }

    async function assertRejectedAsync(query: Record<string, unknown>, details: string[]) {
      const result = (await queryAsync(query)) as ErrorResponse;
      assert.deepEqual(result, {
        statusCode: 400,
        error: { name: "Validation Error", url: config.url, details },
        ...defaultProperties,
      });
      assert.isFalse(getByIdAsync.called);
      assert.isFalse(getDataAsync.called);
    }

    beforeEach(() => {
      getByIdAsync = sinon.stub().resolves([{ id: 1 }]);
      getDataAsync = sinon.stub().resolves(config.responseData);
    });

    it("should return a 200 with data", async () => {
      const result = await queryAsync();

      assert.deepEqual(result, {
        statusCode: 200,
        content: config.responseData,
        ...defaultProperties,
      });
      assert.isTrue(getDataAsync.calledOnce);
    });

    it("should return a 200 without data when nothing matches", async () => {
      getDataAsync.resolves({ xAxis: { field: "time", values: [] }, data: null });

      const result = (await queryAsync()) as SuccessResponse;

      assert.equal(result.statusCode, 200);
      assert.isNull(result.content?.data);
    });

    it("should return nextCursor when there is another page", async () => {
      getDataAsync.resolves({ ...config.responseData, nextCursor: "test-cursor-value" });

      const result = (await queryAsync()) as SuccessResponse;

      assert.equal(result.content?.nextCursor, "test-cursor-value");
    });

    it("should pass every option to the database", async () => {
      const options = {
        downsample: "1h",
        aggregates: ["min", "max"],
        limit: 100,
        percentile: 0.9,
        cursor: encode("2024-01-01T00:30:00.000Z"),
        ...config.deviceOptions,
      };

      await queryAsync(options, "2");

      assert.deepEqual(getDataAsync.firstCall.args, [
        { ...options, id: 2, timeRange: { start: START, end: END } },
      ]);
    });

    it("should read the id the way it was validated", async () => {
      await queryAsync({}, "1e3");

      assert.isTrue(getByIdAsync.calledOnceWithExactly(1000));
      assert.equal(getDataAsync.firstCall.args[0].id, 1000);
    });

    it("should return 400 for dates that are not usable", async () => {
      for (const date of ["not-a-date", "-000001-01-01T00:00:00Z"]) {
        await assertRejectedAsync({ "timeRange.start": date }, [
          "timeRange.start is not a valid ISO 8601 date",
        ]);
      }
      for (const date of ["not-a-date", "+010000-01-01T00:00:00Z"]) {
        await assertRejectedAsync({ "timeRange.end": date }, [
          "timeRange.end is not a valid ISO 8601 date",
        ]);
      }
    });

    it("should return 400 when the end is not after the start", async () => {
      for (const end of [START, "2023-12-31T00:00:00.000Z"]) {
        await assertRejectedAsync({ "timeRange.end": end }, [
          "timeRange.end must be after timeRange.start",
        ]);
      }
    });

    it("should return 400 for a cursor that is not a usable date", async () => {
      for (const cursor of [
        "!!!not-base64!!!",
        encode("not-a-date"),
        encode("+010000-01-01T00:00:00Z"),
      ]) {
        await assertRejectedAsync({ cursor }, ["cursor contains an invalid timestamp"]);
      }
    });

    it("should report everything that is wrong at once", () =>
      assertRejectedAsync({ "timeRange.start": "a", "timeRange.end": "b", cursor: "c" }, [
        "timeRange.start is not a valid ISO 8601 date",
        "timeRange.end is not a valid ISO 8601 date",
        "cursor contains an invalid timestamp",
      ]));

    for (const { query, details } of config.invalidDeviceOptions ?? []) {
      it(`should return 400 for ${JSON.stringify(query)}`, () =>
        assertRejectedAsync(query, details));
    }

    it("should return 404 when the device does not exist", async () => {
      getByIdAsync.resolves([]);

      const result = (await queryAsync({}, "7")) as ErrorResponse;

      assert.equal(result.statusCode, 404);
      assert.deepEqual(result.error, {
        name: "Not Found",
        url: config.url,
        details: [`${config.label} with ID 7 not found.`],
      });
      assert.isTrue(getByIdAsync.calledOnceWithExactly(7));
      assert.isFalse(getDataAsync.called);
    });

    for (const error of [
      new InvalidCursorError("cursor is not usable"),
      new InvalidDownsampleError("downsample is not usable"),
      new MultipleReadingTypesError("several reading types"),
    ]) {
      it(`should return 400 when the database throws ${error.constructor.name}`, async () => {
        getDataAsync.rejects(error);

        const result = (await queryAsync()) as ErrorResponse;

        assert.equal(result.statusCode, 400);
        assert.equal(result.error.name, "Validation Error");
        assert.deepEqual(result.error.details, [error.message]);
      });
    }

    it("should return 500 when the device lookup fails", async () => {
      getByIdAsync.rejects(new Error("Database connection failed"));

      const result = await queryAsync();

      assert.equal(result.statusCode, 500);
      assert.isFalse(getDataAsync.called);
    });

    it("should return 500 without the cause when the query fails", async () => {
      const sqlError = new Error('relation "readings" does not exist: SELECT * FROM readings');
      for (const failure of [sqlError, 42]) {
        getDataAsync.callsFake(async () => {
          throw failure;
        });

        const result = (await queryAsync()) as ErrorResponse;

        assert.equal(result.statusCode, 500);
        assert.equal(result.error.name, "Internal server error");
        assert.equal(result.error.url, config.url);
        assert.lengthOf(result.error.details, 1);
        assert.notMatch(String(result.error.details[0]), /select|relation|readings/i);
      }
    });
  });
}
