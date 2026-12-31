import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBNotificationDelivery } from "@sproot/common/database/SDBNotificationDelivery";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getAsync } from "../handlers/NotificationDeliveryHandlers";

const delivery: SDBNotificationDelivery = {
  id: 40,
  notificationDestinationId: 1,
  notificationActionId: 2,
  notificationEpisodeId: 3,
  kind: "triggered",
  title: "Cold weather",
  body: "It is cold.",
  severity: "warning",
  status: "sent",
  attempts: 1,
  nextAttemptAt: new Date("2026-12-19T23:32:00Z"),
  lastError: null,
  createdAt: new Date("2026-12-19T23:32:00Z"),
  sentAt: new Date("2026-12-19T23:32:05Z"),
};

function createRequest(query: Record<string, unknown>, getAsyncStub: sinon.SinonStub) {
  const sprootDB = { notificationDeliveries: { getAsync: getAsyncStub } };
  const req = {
    app: { get: (key: string) => (key === DI_KEYS.SprootDB ? sprootDB : undefined) },
    query,
    originalUrl: "/api/v2/notification-deliveries",
  } as unknown as Request;
  const res = { locals: { defaultProperties: {} } } as unknown as Response;
  return { req, res };
}

describe("NotificationDeliveryHandlers.ts", function () {
  it("returns deliveries with ISO times, using the default limit", async function () {
    const stub = sinon.stub().resolves([delivery]);
    const { req, res } = createRequest({}, stub);

    const response = (await getAsync(req, res)) as SuccessResponse;

    assert.equal(response.statusCode, 200);
    assert.deepEqual(stub.firstCall.args[0], { limit: 100 });
    assert.deepEqual(response.content!.data, [
      {
        ...delivery,
        nextAttemptAt: "2026-12-19T23:32:00.000Z",
        createdAt: "2026-12-19T23:32:00.000Z",
        sentAt: "2026-12-19T23:32:05.000Z",
      },
    ]);
  });

  it("passes the filters on, as strings or as converted by request validation", async function () {
    const stub = sinon.stub().resolves([]);
    for (const query of [
      { notificationDestinationId: "1", status: "failed", limit: "5" },
      { notificationDestinationId: 1, status: "failed", limit: 5 },
    ]) {
      const { req, res } = createRequest(query, stub);
      await getAsync(req, res);
    }

    for (const call of stub.getCalls()) {
      assert.deepEqual(call.args[0], { notificationDestinationId: 1, status: "failed", limit: 5 });
    }
  });

  it("returns 400 for invalid filters", async function () {
    const stub = sinon.stub();
    const { req, res } = createRequest(
      { notificationDestinationId: "one", status: "queued", limit: "0" },
      stub,
    );

    const response = (await getAsync(req, res)) as ErrorResponse;

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.error.details, [
      "notificationDestinationId must be a positive integer.",
      "status must be one of pending, sending, sent, failed, expired, superseded, suppressed, cancelled.",
      "limit must be an integer from 1 to 500.",
    ]);
    assert.isTrue(stub.notCalled);
  });

  it("returns 503 when the database is unreachable", async function () {
    const { req, res } = createRequest({}, sinon.stub().rejects(new Error("Database unreachable")));

    const response = (await getAsync(req, res)) as ErrorResponse;

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.error.details, [
      "Failed to retrieve notification deliveries: Database unreachable",
    ]);
    assert.equal(response.error.name, "Service Unavailable");
  });
});
