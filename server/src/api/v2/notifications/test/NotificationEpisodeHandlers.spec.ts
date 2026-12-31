import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getAsync } from "../handlers/NotificationEpisodeHandlers";

const episode: SDBNotificationEpisode = {
  id: 3,
  notificationActionId: 2,
  triggeredAt: new Date("2026-12-19T23:32:00Z"),
  triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
  notifiedAt: new Date("2026-12-19T23:37:00Z"),
  lastNotifiedAt: new Date("2026-12-19T23:37:00Z"),
  resolvedAt: new Date("2026-12-20T07:53:00Z"),
  resolveConditions: { allOf: [], anyOf: [], oneOf: [] },
  endReason: "resolved",
  unknownSince: null,
};

function createRequest(query: Record<string, string>, getAsyncStub: sinon.SinonStub) {
  const sprootDB = { notificationEpisodes: { getAsync: getAsyncStub } };
  const req = {
    app: { get: (key: string) => (key === DI_KEYS.SprootDB ? sprootDB : undefined) },
    query,
    originalUrl: "/api/v2/notification-episodes",
  } as unknown as Request;
  const res = { locals: { defaultProperties: {} } } as unknown as Response;
  return { req, res };
}

describe("NotificationEpisodeHandlers.ts", function () {
  it("returns episodes with ISO times, using the default limit", async function () {
    const stub = sinon.stub().resolves([episode]);
    const { req, res } = createRequest({}, stub);

    const response = (await getAsync(req, res)) as SuccessResponse;

    assert.equal(response.statusCode, 200);
    assert.deepEqual(stub.firstCall.args[0], { limit: 100 });
    assert.deepEqual(response.content!.data, [
      {
        id: 3,
        notificationActionId: 2,
        triggeredAt: "2026-12-19T23:32:00.000Z",
        triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
        notifiedAt: "2026-12-19T23:37:00.000Z",
        lastNotifiedAt: "2026-12-19T23:37:00.000Z",
        resolvedAt: "2026-12-20T07:53:00.000Z",
        resolveConditions: { allOf: [], anyOf: [], oneOf: [] },
        endReason: "resolved",
        unknownSince: null,
      },
    ]);
  });

  it("passes the filters on", async function () {
    const stub = sinon.stub().resolves([]);
    const { req, res } = createRequest(
      { notificationActionId: "2", open: "false", limit: "5" },
      stub,
    );

    await getAsync(req, res);

    assert.deepEqual(stub.firstCall.args[0], { notificationActionId: 2, open: false, limit: 5 });
  });

  it("accepts filters already converted by request validation", async function () {
    const stub = sinon.stub().resolves([]);
    const { req, res } = createRequest(
      { notificationActionId: 2, open: true, limit: 100 } as unknown as Record<string, string>,
      stub,
    );

    await getAsync(req, res);

    assert.deepEqual(stub.firstCall.args[0], { notificationActionId: 2, open: true, limit: 100 });
  });

  it("returns 400 for invalid filters", async function () {
    const stub = sinon.stub();
    const { req, res } = createRequest(
      { notificationActionId: "two", open: "yes", limit: "501" },
      stub,
    );

    const response = (await getAsync(req, res)) as ErrorResponse;

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.error.details, [
      "notificationActionId must be a positive integer.",
      "open must be true or false.",
      "limit must be an integer from 1 to 500.",
    ]);
    assert.isTrue(stub.notCalled);
  });

  it("returns 503 when the database is unreachable", async function () {
    const { req, res } = createRequest({}, sinon.stub().rejects(new Error("Database unreachable")));

    const response = (await getAsync(req, res)) as ErrorResponse;

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.error.details, [
      "Failed to retrieve notification episodes: Database unreachable",
    ]);
    assert.equal(response.error.name, "Service Unavailable");
  });
});
