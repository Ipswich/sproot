import { assert } from "chai";
import { Request, Response } from "express";
import sinon from "sinon";
import { DatabaseStatusError } from "../../../../system/StatusMonitor";
import { systemStatusMonitorHandlerAsync } from "../StatusMonitorHandlers";

describe("systemStatusMonitorHandlerAsync", () => {
  const response = {
    locals: { defaultProperties: { timestamp: "now", requestId: "r" } },
  } as unknown as Response;

  function createRequest(getStatusAsync: sinon.SinonStub): Request {
    return {
      app: { get: () => ({ getStatusAsync }) },
      originalUrl: "/api/v2/system/status",
    } as unknown as Request;
  }

  for (const { source, failure, statusCode, name } of [
    {
      source: "the database",
      failure: new DatabaseStatusError(new Error("down")),
      statusCode: 503,
      name: "Service Unavailable",
    },
    {
      source: "the disk",
      failure: new Error("down"),
      statusCode: 500,
      name: "Internal Server Error",
    },
  ]) {
    it(`returns ${statusCode} when ${source} cannot be read`, async () => {
      const result = await systemStatusMonitorHandlerAsync(
        createRequest(sinon.stub().rejects(failure)),
        response,
      );

      assert.deepEqual(result, {
        statusCode,
        error: {
          name,
          url: "/api/v2/system/status",
          details: ["Failed to retrieve system status: down"],
        },
        timestamp: "now",
        requestId: "r",
      });
    });
  }
});
