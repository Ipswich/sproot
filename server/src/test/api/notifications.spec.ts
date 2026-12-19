import { assert } from "chai";
import request from "supertest";
import { Knex } from "knex";
import { encrypt } from "@sproot/common/utility/Crypto";
import { app, server } from "../setup";
import { validateMiddlewareValues } from "../utils";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { ISprootDB } from "../../database/ISprootDB";
import { AppriseClient } from "../../notifications/AppriseClient";
import { SlidingWindowRateLimiter } from "../../notifications/SlidingWindowRateLimiter";
import { FakeAppriseServer } from "../../notifications/test/FakeAppriseServer";

const BASE = "/api/v2/notification-destinations";
const URL = "pover://user@secret-token";

describe("API Tests", function () {
  this.timeout(10000);

  describe("Notification Destination Routes", function () {
    let knex: Knex;
    let sprootDB: ISprootDB;
    let originalClient: unknown;
    let originalLimiter: unknown;
    let fake: FakeAppriseServer;
    const created: number[] = [];

    before(async function () {
      knex = app.get(DI_KEYS.KnexConnection);
      sprootDB = app.get(DI_KEYS.SprootDB);
      originalClient = app.get(DI_KEYS.AppriseClient);
      originalLimiter = app.get(DI_KEYS.NotificationTestSendLimiter);
      fake = await FakeAppriseServer.startAsync();
    });

    beforeEach(function () {
      app.set(DI_KEYS.AppriseClient, new AppriseClient(fake.url));
      app.set(DI_KEYS.NotificationTestSendLimiter, new SlidingWindowRateLimiter(100, 60_000));
      fake.requests.length = 0;
      fake.notifyStatus = 200;
      fake.statusStatus = 200;
    });

    afterEach(async function () {
      await knex("notification_destinations").whereIn("id", created.splice(0)).delete();
    });

    after(async function () {
      app.set(DI_KEYS.AppriseClient, originalClient);
      app.set(DI_KEYS.NotificationTestSendLimiter, originalLimiter);
      await fake.closeAsync();
    });

    async function createAsync(body: Record<string, unknown> = {}): Promise<number> {
      const response = await request(server)
        .post(BASE)
        .send({ name: "Phone", appriseUrl: URL, ...body })
        .expect(201);
      const id = response.body.content.data.id as number;
      created.push(id);
      return id;
    }

    describe("POST", function () {
      it("returns 201 with the masked destination and stores the URL encrypted", async function () {
        const response = await request(server)
          .post(BASE)
          .send({ name: "Phone", appriseUrl: URL, minSeverity: "warning", maxBodyLength: 1024 })
          .expect(201);
        validateMiddlewareValues(response);
        const data = response.body.content.data;
        created.push(data.id);

        assert.deepInclude(data, {
          name: "Phone",
          scheme: "pover",
          maskedUrl: "pover://•••",
          minSeverity: "warning",
          maxPerHour: 20,
          maxBodyLength: 1024,
          enabled: true,
          status: "ok",
        });
        assert.notInclude(JSON.stringify(response.body), "secret-token");
        const [stored] = await knex("notification_destinations").where("id", data.id);
        assert.notInclude(JSON.stringify(stored), "secret-token");
        assert.equal(
          (await sprootDB.notificationDestinations.getByIdAsync(data.id))!.appriseUrl,
          URL,
        );
      });

      it("returns 400 for a missing name and a value holding two URLs", async function () {
        const response = await request(server)
          .post(BASE)
          .send({ appriseUrl: "pover://user@secret;ntfy://topic" })
          .expect(400);
        validateMiddlewareValues(response);

        assert.deepEqual(response.body.error.details, [
          "Name is required.",
          "Apprise URL must contain exactly one URL.",
        ]);
        assert.notInclude(JSON.stringify(response.body.error.details), "secret");
      });

      it("accepts any scheme and URLs that carry another URL in a query parameter", async function () {
        const id = await createAsync({
          appriseUrl: "kodi://user:pass@kodi.local?image=https://example.com/a.png",
        });

        const response = await request(server).get(`${BASE}/${id}`).expect(200);

        assert.equal(response.body.content.data.scheme, "kodi");
      });
    });

    describe("GET", function () {
      it("lists destinations without their URLs", async function () {
        const id = await createAsync();

        const response = await request(server).get(BASE).expect(200);
        validateMiddlewareValues(response);

        const destination = response.body.content.data.find((d: { id: number }) => d.id === id);
        assert.equal(destination.maskedUrl, "pover://•••");
        assert.notProperty(destination, "appriseUrl");
        assert.notInclude(JSON.stringify(response.body), "secret-token");
      });

      it("returns one destination by id", async function () {
        const id = await createAsync();

        const response = await request(server).get(`${BASE}/${id}`).expect(200);
        validateMiddlewareValues(response);

        assert.equal(response.body.content.data.id, id);
        assert.notInclude(JSON.stringify(response.body), "secret-token");
      });

      it("reports needs_reentry when the URL was encrypted with another secret", async function () {
        const id = await createAsync();
        await knex("notification_destinations")
          .where("id", id)
          .update({ apprise_url: encrypt(URL, "a different secret") });

        const response = await request(server).get(`${BASE}/${id}`).expect(200);

        assert.equal(response.body.content.data.status, "needs_reentry");
      });

      it("returns 400 for an invalid id and 404 for a missing one", async function () {
        validateMiddlewareValues(await request(server).get(`${BASE}/abc`).expect(400));
        validateMiddlewareValues(await request(server).get(`${BASE}/999999`).expect(404));
      });
    });

    describe("PATCH", function () {
      it("changes the given fields and keeps the stored URL", async function () {
        const id = await createAsync();

        const response = await request(server)
          .patch(`${BASE}/${id}`)
          .send({ name: "Renamed", enabled: false, maxPerHour: 5 })
          .expect(200);
        validateMiddlewareValues(response);

        assert.deepInclude(response.body.content.data, {
          name: "Renamed",
          enabled: false,
          maxPerHour: 5,
          status: "ok",
        });
        assert.equal((await sprootDB.notificationDestinations.getByIdAsync(id))!.appriseUrl, URL);
      });

      it("replaces the URL, which clears needs_reentry", async function () {
        const id = await createAsync();
        await knex("notification_destinations")
          .where("id", id)
          .update({ apprise_url: encrypt(URL, "a different secret") });

        const response = await request(server)
          .patch(`${BASE}/${id}`)
          .send({ appriseUrl: "ntfys://ntfy.sh/private-topic" })
          .expect(200);

        assert.deepInclude(response.body.content.data, {
          scheme: "ntfys",
          maskedUrl: "ntfys://•••",
          status: "ok",
        });
        assert.equal(
          (await sprootDB.notificationDestinations.getByIdAsync(id))!.appriseUrl,
          "ntfys://ntfy.sh/private-topic",
        );
      });

      it("returns 400 for invalid fields and leaves the destination unchanged", async function () {
        const id = await createAsync();

        const response = await request(server)
          .patch(`${BASE}/${id}`)
          .send({ name: "Renamed", maxPerHour: 0 })
          .expect(400);
        validateMiddlewareValues(response);

        assert.deepEqual(response.body.error.details, [
          "Max per hour must be a whole number from 1 to 1000.",
        ]);
        assert.equal((await sprootDB.notificationDestinations.getByIdAsync(id))!.name, "Phone");
      });

      it("returns 400 for an invalid id and 404 for a missing one", async function () {
        await request(server).patch(`${BASE}/abc`).send({ name: "x" }).expect(400);
        await request(server).patch(`${BASE}/999999`).send({ name: "x" }).expect(404);
      });
    });

    describe("DELETE", function () {
      it("deletes a destination, then reports it missing", async function () {
        const id = await createAsync();

        validateMiddlewareValues(await request(server).delete(`${BASE}/${id}`).expect(200));
        assert.isUndefined(await sprootDB.notificationDestinations.getByIdAsync(id));
        await request(server).delete(`${BASE}/${id}`).expect(404);
      });

      it("returns 400 for an invalid id", async function () {
        await request(server).delete(`${BASE}/abc`).expect(400);
      });
    });

    describe("POST test", function () {
      it("sends a test message through Apprise to the stored URL", async function () {
        const id = await createAsync();

        const response = await request(server).post(`${BASE}/${id}/test`).expect(200);
        validateMiddlewareValues(response);

        assert.deepEqual(response.body.content.data, { sent: true });
        assert.lengthOf(fake.requests, 1);
        assert.deepInclude(fake.requests[0]!.body as object, {
          urls: URL,
          title: "Sproot test notification",
          type: "info",
          format: "text",
        });
      });

      it("returns 502 when Apprise cannot deliver the message", async function () {
        const id = await createAsync();
        fake.notifyStatus = 424;

        const response = await request(server).post(`${BASE}/${id}/test`).expect(502);
        validateMiddlewareValues(response);

        assert.deepEqual(response.body.error.details, [
          "Apprise could not deliver the notification (HTTP 424).",
        ]);
      });

      it("returns 502 when Apprise cannot be reached", async function () {
        const id = await createAsync();
        const unreachable = await FakeAppriseServer.startAsync();
        const url = unreachable.url;
        await unreachable.closeAsync();
        app.set(DI_KEYS.AppriseClient, new AppriseClient(url));

        const response = await request(server).post(`${BASE}/${id}/test`).expect(502);

        assert.match(response.body.error.details[0], /^Could not reach Apprise/);
      });

      it("returns 503 when outbound notifications are disabled", async function () {
        const id = await createAsync();
        app.set(DI_KEYS.AppriseClient, undefined);

        const response = await request(server).post(`${BASE}/${id}/test`).expect(503);
        validateMiddlewareValues(response);

        assert.include(response.body.error.details[0], "APPRISE_URL");
      });

      it("returns 409 when the URL needs to be re-entered", async function () {
        const id = await createAsync();
        await knex("notification_destinations")
          .where("id", id)
          .update({ apprise_url: encrypt(URL, "a different secret") });

        await request(server).post(`${BASE}/${id}/test`).expect(409);
        assert.lengthOf(fake.requests, 0);
      });

      it("returns 429 with Retry-After once the limit is reached", async function () {
        const id = await createAsync();
        app.set(DI_KEYS.NotificationTestSendLimiter, new SlidingWindowRateLimiter(1, 60_000));

        await request(server).post(`${BASE}/${id}/test`).expect(200);
        const response = await request(server).post(`${BASE}/${id}/test`).expect(429);
        validateMiddlewareValues(response);

        assert.equal(response.headers["retry-after"], "60");
        assert.lengthOf(fake.requests, 1);
      });

      it("returns 400 for an invalid id and 404 for a missing one", async function () {
        await request(server).post(`${BASE}/abc/test`).expect(400);
        await request(server).post(`${BASE}/999999/test`).expect(404);
      });
    });

    describe("GET notification-status", function () {
      it("reports a reachable Apprise server", async function () {
        const response = await request(server).get("/api/v2/notification-status").expect(200);
        validateMiddlewareValues(response);

        assert.deepEqual(response.body.content.data, { enabled: true, reachable: true });
      });

      it("reports an Apprise server whose status check fails", async function () {
        fake.statusStatus = 417;

        const response = await request(server).get("/api/v2/notification-status").expect(200);

        assert.deepEqual(response.body.content.data, { enabled: true, reachable: false });
      });

      it("reports delivery as disabled when Apprise is not configured", async function () {
        app.set(DI_KEYS.AppriseClient, undefined);

        const response = await request(server).get("/api/v2/notification-status").expect(200);

        assert.deepEqual(response.body.content.data, { enabled: false, reachable: null });
      });
    });
  });
});
