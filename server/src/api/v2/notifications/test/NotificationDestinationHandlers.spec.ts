import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import { INotificationDestination } from "@sproot/common/notifications/INotificationDestination";
import { ISprootDB } from "../../../../database/ISprootDB";
import type { INotificationDestinationsRepository } from "../../../../database/repositories/notifications/INotificationDestinationsRepository";
import { DeepStubbed } from "../../../../test/stubs";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { SlidingWindowRateLimiter } from "../../../../notifications/SlidingWindowRateLimiter";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import {
  addAsync,
  deleteAsync,
  getAllAsync,
  getByIdAsync,
  testAsync,
  toApiDestination,
  updateAsync,
} from "../handlers/NotificationDestinationHandlers";

const destination: SDBNotificationDestination = {
  id: 1,
  name: "Phone",
  appriseUrl: "pover://user@token",
  scheme: "pover",
  minSeverity: "info",
  maxPerHour: 20,
  maxBodyLength: null,
  enabled: true,
};

function createRepository(): DeepStubbed<INotificationDestinationsRepository> {
  return {
    getAllAsync: sinon.stub(),
    getByIdAsync: sinon.stub(),
    addAsync: sinon.stub(),
    updateAsync: sinon.stub(),
    deleteAsync: sinon.stub(),
  };
}

type Context = {
  repository: DeepStubbed<INotificationDestinationsRepository>;
  appriseClient?: AppriseClient | undefined;
  limiter?: SlidingWindowRateLimiter;
  params?: Record<string, string>;
  body?: unknown;
};

function createRequest(context: Context): {
  req: Request;
  res: Response;
  setHeader: sinon.SinonStub;
} {
  const sprootDB = { notificationDestinations: context.repository } as unknown as ISprootDB;
  const services: Record<string, unknown> = {
    [DI_KEYS.SprootDB]: sprootDB,
    [DI_KEYS.AppriseClient]: context.appriseClient,
    [DI_KEYS.NotificationTestSendLimiter]:
      context.limiter ?? new SlidingWindowRateLimiter(5, 60_000),
  };
  const req = {
    app: { get: (key: string) => services[key] },
    params: context.params ?? {},
    body: context.body,
    originalUrl: "/api/v2/notification-destinations",
  } as unknown as Request;
  const setHeader = sinon.stub();
  const res = {
    locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "1234" } },
    setHeader,
  } as unknown as Response;
  return { req, res, setHeader };
}

function dataOf<T>(response: SuccessResponse | ErrorResponse): T {
  return (response as SuccessResponse<T>).content!.data;
}

function detailsOf(response: SuccessResponse | ErrorResponse): string[] {
  return (response as ErrorResponse).error.details;
}

describe("NotificationDestinationHandlers.ts", function () {
  describe("toApiDestination", function () {
    it("masks the URL and reports ok when it was decrypted", function () {
      const result = toApiDestination(destination);
      assert.deepEqual(result, {
        id: 1,
        name: "Phone",
        scheme: "pover",
        maskedUrl: "pover://•••",
        minSeverity: "info",
        maxPerHour: 20,
        maxBodyLength: null,
        enabled: true,
        status: "ok",
      });
      assert.notProperty(result, "appriseUrl");
    });

    it("reports needs_reentry when the URL could not be decrypted", function () {
      assert.equal(toApiDestination({ ...destination, appriseUrl: null }).status, "needs_reentry");
    });
  });

  describe("getAllAsync", function () {
    it("returns 200 and masked destinations", async function () {
      const repository = createRepository();
      repository.getAllAsync.resolves([destination]);
      const { req, res } = createRequest({ repository });

      const response = await getAllAsync(req, res);

      assert.equal(response.statusCode, 200);
      const data = dataOf<INotificationDestination[]>(response);
      assert.lengthOf(data, 1);
      assert.equal(data[0]!.maskedUrl, "pover://•••");
      assert.notInclude(JSON.stringify(response), "token");
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.getAllAsync.rejects(new Error("Database error"));
      const { req, res } = createRequest({ repository });

      const response = await getAllAsync(req, res);

      assert.equal(response.statusCode, 503);
      assert.include(detailsOf(response)[0], "Database error");
    });
  });

  describe("getByIdAsync", function () {
    it("returns 200 and the masked destination", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
      });

      const response = await getByIdAsync(req, res);

      assert.equal(response.statusCode, 200);
      assert.equal(dataOf<INotificationDestination>(response).id, 1);
      assert.isTrue(repository.getByIdAsync.calledOnceWith(1));
    });

    it("returns 400 for an invalid id", async function () {
      for (const id of ["abc", "-1", "1.5"]) {
        const repository = createRepository();
        const { req, res } = createRequest({
          repository,
          params: { notificationDestinationId: id },
        });

        const response = await getByIdAsync(req, res);

        assert.equal(response.statusCode, 400, id);
        assert.isTrue(repository.getByIdAsync.notCalled);
      }
    });

    it("returns 404 when the destination does not exist", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(undefined);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "9" },
      });

      const response = await getByIdAsync(req, res);

      assert.equal(response.statusCode, 404);
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.getByIdAsync.rejects(new Error("Database error"));
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
      });

      assert.equal((await getByIdAsync(req, res)).statusCode, 503);
    });
  });

  describe("addAsync", function () {
    it("returns 201 with defaults applied and stores the URL and scheme", async function () {
      const repository = createRepository();
      repository.addAsync.resolves(7);
      const { req, res } = createRequest({
        repository,
        body: { name: "  Phone  ", appriseUrl: "Pover://user@token" },
      });

      const response = await addAsync(req, res);

      assert.equal(response.statusCode, 201);
      assert.deepEqual(repository.addAsync.firstCall.args[0], {
        name: "Phone",
        appriseUrl: "Pover://user@token",
        scheme: "pover",
        minSeverity: "info",
        maxPerHour: 20,
        maxBodyLength: null,
        enabled: true,
      });
      const data = dataOf<INotificationDestination>(response);
      assert.equal(data.id, 7);
      assert.equal(data.maskedUrl, "pover://•••");
      assert.notInclude(JSON.stringify(response), "token");
    });

    it("stores every optional field that is given", async function () {
      const repository = createRepository();
      repository.addAsync.resolves(8);
      const { req, res } = createRequest({
        repository,
        body: {
          name: "SMS",
          appriseUrl: "twilio://sid:token@15551234567/15557654321",
          minSeverity: "failure",
          maxPerHour: 5,
          maxBodyLength: 160,
          enabled: false,
        },
      });

      const response = await addAsync(req, res);

      assert.equal(response.statusCode, 201);
      assert.include(repository.addAsync.firstCall.args[0], {
        minSeverity: "failure",
        maxPerHour: 5,
        maxBodyLength: 160,
        enabled: false,
      });
    });

    it("returns 400 with every validation error", async function () {
      const repository = createRepository();
      const { req, res } = createRequest({
        repository,
        body: {
          name: "x".repeat(65),
          appriseUrl: "pover://user@secret,ntfy://topic",
          minSeverity: "critical",
          maxPerHour: 0,
          maxBodyLength: 10,
          enabled: "yes",
        },
      });

      const response = await addAsync(req, res);

      assert.equal(response.statusCode, 400);
      assert.deepEqual(detailsOf(response), [
        "Name must be at most 64 characters.",
        "Apprise URL must contain exactly one URL.",
        "Minimum severity must be one of info, success, warning, failure.",
        "Max per hour must be a whole number from 1 to 1000.",
        "Max body length must be null or a whole number from 32 to 10000.",
        "Enabled must be true or false.",
      ]);
      assert.notInclude(JSON.stringify(response), "secret@");
      assert.isTrue(repository.addAsync.notCalled);
    });

    it("returns 400 when the body is missing", async function () {
      const repository = createRepository();
      const { req, res } = createRequest({ repository, body: undefined });

      const response = await addAsync(req, res);

      assert.equal(response.statusCode, 400);
      assert.deepEqual(detailsOf(response), ["Name is required.", "Apprise URL is required."]);
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.addAsync.rejects(new Error("Database error"));
      const { req, res } = createRequest({
        repository,
        body: { name: "Phone", appriseUrl: "pover://user@token" },
      });

      assert.equal((await addAsync(req, res)).statusCode, 503);
    });
  });

  describe("updateAsync", function () {
    it("changes only the given fields and keeps the stored URL", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      repository.updateAsync.resolves(1);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
        body: { name: "Renamed", maxBodyLength: null, enabled: false },
      });

      const response = await updateAsync(req, res);

      assert.equal(response.statusCode, 200);
      assert.deepEqual(repository.updateAsync.firstCall.args, [
        1,
        { name: "Renamed", maxBodyLength: null, enabled: false },
      ]);
      const data = dataOf<INotificationDestination>(response);
      assert.equal(data.name, "Renamed");
      assert.isFalse(data.enabled);
      assert.equal(data.status, "ok");
    });

    it("replaces the URL and scheme together", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves({ ...destination, appriseUrl: null });
      repository.updateAsync.resolves(1);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
        body: { appriseUrl: "ntfys://ntfy.sh/topic", minSeverity: "warning", maxPerHour: 3 },
      });

      const response = await updateAsync(req, res);

      assert.equal(response.statusCode, 200);
      assert.deepEqual(repository.updateAsync.firstCall.args[1], {
        appriseUrl: "ntfys://ntfy.sh/topic",
        scheme: "ntfys",
        minSeverity: "warning",
        maxPerHour: 3,
      });
      const data = dataOf<INotificationDestination>(response);
      assert.equal(data.maskedUrl, "ntfys://•••");
      assert.equal(data.status, "ok");
    });

    it("returns 400 for an invalid id", async function () {
      const repository = createRepository();
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "x" },
      });

      assert.equal((await updateAsync(req, res)).statusCode, 400);
    });

    it("returns 400 for invalid fields", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
        body: {
          name: "",
          appriseUrl: "nope",
          minSeverity: 1,
          maxPerHour: 1.5,
          maxBodyLength: "x",
          enabled: 1,
        },
      });

      const response = await updateAsync(req, res);

      assert.equal(response.statusCode, 400);
      assert.lengthOf(detailsOf(response), 6);
      assert.isTrue(repository.updateAsync.notCalled);
    });

    it("returns 404 when the destination does not exist", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(undefined);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "9" },
        body: { name: "x" },
      });

      assert.equal((await updateAsync(req, res)).statusCode, 404);
      assert.isTrue(repository.updateAsync.notCalled);
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      repository.updateAsync.rejects(new Error("Database error"));
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
        body: { name: "x" },
      });

      assert.equal((await updateAsync(req, res)).statusCode, 503);
    });
  });

  describe("deleteAsync", function () {
    it("returns 200 when the destination was deleted", async function () {
      const repository = createRepository();
      repository.deleteAsync.resolves(1);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
      });

      assert.equal((await deleteAsync(req, res)).statusCode, 200);
      assert.isTrue(repository.deleteAsync.calledOnceWith(1));
    });

    it("returns 400 for an invalid id", async function () {
      const repository = createRepository();
      const { req, res } = createRequest({ repository, params: {} });

      assert.equal((await deleteAsync(req, res)).statusCode, 400);
    });

    it("returns 404 when nothing was deleted", async function () {
      const repository = createRepository();
      repository.deleteAsync.resolves(0);
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "9" },
      });

      assert.equal((await deleteAsync(req, res)).statusCode, 404);
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.deleteAsync.rejects(new Error("Database error"));
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
      });

      assert.equal((await deleteAsync(req, res)).statusCode, 503);
    });
  });

  describe("testAsync", function () {
    function createClient(result: Awaited<ReturnType<AppriseClient["sendAsync"]>>) {
      const sendAsync = sinon.stub().resolves(result);
      return { client: { sendAsync } as unknown as AppriseClient, sendAsync };
    }

    it("sends a fixed info message to the stored URL", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      const { client, sendAsync } = createClient({ ok: true });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "1" },
      });

      const response = await testAsync(req, res);

      assert.equal(response.statusCode, 200);
      assert.deepEqual(dataOf(response), { sent: true });
      assert.deepEqual(sendAsync.firstCall.args[0], {
        url: "pover://user@token",
        title: "Sproot test notification",
        body: 'This is a test notification from Sproot for "Phone".',
        type: "info",
      });
    });

    it("returns 400 for an invalid id", async function () {
      const repository = createRepository();
      const { client } = createClient({ ok: true });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "x" },
      });

      assert.equal((await testAsync(req, res)).statusCode, 400);
    });

    it("returns 503 without looking up the destination when Apprise is not configured", async function () {
      const repository = createRepository();
      const { req, res } = createRequest({
        repository,
        params: { notificationDestinationId: "1" },
      });

      const response = await testAsync(req, res);

      assert.equal(response.statusCode, 503);
      assert.include(detailsOf(response)[0], "APPRISE_URL");
      assert.isTrue(repository.getByIdAsync.notCalled);
    });

    it("returns 404 when the destination does not exist", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(undefined);
      const { client, sendAsync } = createClient({ ok: true });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "9" },
      });

      assert.equal((await testAsync(req, res)).statusCode, 404);
      assert.isTrue(sendAsync.notCalled);
    });

    it("returns 409 when the URL cannot be decrypted", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves({ ...destination, appriseUrl: null });
      const { client, sendAsync } = createClient({ ok: true });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "1" },
      });

      assert.equal((await testAsync(req, res)).statusCode, 409);
      assert.isTrue(sendAsync.notCalled);
    });

    it("returns 429 with Retry-After once the limit is reached", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      const { client, sendAsync } = createClient({ ok: true });
      const limiter = new SlidingWindowRateLimiter(1, 60_000);
      limiter.tryAcquire();
      const { req, res, setHeader } = createRequest({
        repository,
        appriseClient: client,
        limiter,
        params: { notificationDestinationId: "1" },
      });

      const response = await testAsync(req, res);

      assert.equal(response.statusCode, 429);
      assert.isTrue(setHeader.calledOnceWith("Retry-After", "60"));
      assert.isTrue(sendAsync.notCalled);
    });

    it("returns 502 with the reason when Apprise fails", async function () {
      const repository = createRepository();
      repository.getByIdAsync.resolves(destination);
      const { client } = createClient({
        ok: false,
        statusCode: 424,
        reason: "Apprise could not deliver the notification (HTTP 424).",
      });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "1" },
      });

      const response = await testAsync(req, res);

      assert.equal(response.statusCode, 502);
      assert.deepEqual(detailsOf(response), [
        "Apprise could not deliver the notification (HTTP 424).",
      ]);
    });

    it("returns 503 when the database fails", async function () {
      const repository = createRepository();
      repository.getByIdAsync.rejects(new Error("Database error"));
      const { client } = createClient({ ok: true });
      const { req, res } = createRequest({
        repository,
        appriseClient: client,
        params: { notificationDestinationId: "1" },
      });

      assert.equal((await testAsync(req, res)).statusCode, 503);
    });
  });
});
