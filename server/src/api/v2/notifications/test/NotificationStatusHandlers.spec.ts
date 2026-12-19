import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { INotificationDeliveryStatus } from "@sproot/common/notifications/INotificationDestination";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getAsync } from "../handlers/NotificationStatusHandlers";

function createRequest(
  appriseClient: AppriseClient | undefined,
  getFailureSummaryAsync = sinon.stub().resolves([]),
): { req: Request; res: Response } {
  const sprootDB = {
    notificationDeliveries: { getFailureSummaryAsync },
    notificationDestinations: {
      getAllAsync: sinon.stub().resolves([{ id: 3, name: "Phone" }]),
    },
  };
  const req = {
    app: {
      get: (key: string) =>
        key === DI_KEYS.AppriseClient
          ? appriseClient
          : key === DI_KEYS.SprootDB
            ? sprootDB
            : undefined,
    },
    originalUrl: "/api/v2/notification-status",
  } as unknown as Request;
  const res = {
    locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "1234" } },
  } as unknown as Response;
  return { req, res };
}

describe("NotificationStatusHandlers.ts", function () {
  it("reports delivery as disabled when Apprise is not configured", async function () {
    const { req, res } = createRequest(undefined);

    const response = (await getAsync(req, res)) as SuccessResponse<INotificationDeliveryStatus>;

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.content!.data, {
      enabled: false,
      reachable: null,
      recentFailures: [],
    });
  });

  for (const reachable of [true, false]) {
    it(`reports whether Apprise is reachable (${reachable})`, async function () {
      const client = {
        isReachableAsync: sinon.stub().resolves(reachable),
      } as unknown as AppriseClient;
      const { req, res } = createRequest(client);

      const response = (await getAsync(req, res)) as SuccessResponse<INotificationDeliveryStatus>;

      assert.deepEqual(response.content!.data, { enabled: true, reachable, recentFailures: [] });
    });
  }

  it("lists destinations with recent failures by name", async function () {
    const lastFailedAt = new Date("2026-12-20T07:53:00Z");
    const summary = sinon
      .stub()
      .resolves([{ notificationDestinationId: 3, count: 2, lastFailedAt }]);
    const { req, res } = createRequest(undefined, summary);
    const before = Date.now();

    const response = (await getAsync(req, res)) as SuccessResponse<INotificationDeliveryStatus>;

    assert.deepEqual(response.content!.data.recentFailures, [
      {
        notificationDestinationId: 3,
        name: "Phone",
        count: 2,
        lastFailedAt: lastFailedAt.toISOString(),
      },
    ]);
    const since = summary.firstCall.args[0] as Date;
    assert.closeTo(since.getTime(), before - 86_400_000, 1000);
  });

  it("returns 503 when the database is unreachable", async function () {
    const { req, res } = createRequest(undefined, sinon.stub().rejects(new Error("Database down")));

    const response = (await getAsync(req, res)) as ErrorResponse;

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.error.details, [
      "Failed to retrieve notification status: Database down",
    ]);
    assert.equal(response.error.name, "Service Unavailable");
  });
});
