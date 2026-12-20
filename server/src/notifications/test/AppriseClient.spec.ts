import { assert } from "chai";
import { AppriseClient } from "../AppriseClient";
import { FakeAppriseServer } from "./FakeAppriseServer";

describe("AppriseClient.ts", function () {
  let fake: FakeAppriseServer;

  beforeEach(async function () {
    fake = await FakeAppriseServer.startAsync();
  });

  afterEach(async function () {
    await fake.closeAsync();
  });

  const message = {
    url: "pover://user@token",
    title: "Title",
    body: "Body",
    type: "warning" as const,
  };

  describe("fromEnvironment", function () {
    it("returns null when APPRISE_URL is unset or blank", function () {
      assert.isNull(AppriseClient.fromEnvironment({}));
      assert.isNull(AppriseClient.fromEnvironment({ APPRISE_URL: "" }));
      assert.isNull(AppriseClient.fromEnvironment({ APPRISE_URL: "  " }));
    });

    it("returns a client when APPRISE_URL is set", function () {
      assert.instanceOf(
        AppriseClient.fromEnvironment({ APPRISE_URL: "http://127.0.0.1:3003" }),
        AppriseClient,
      );
    });
  });

  describe("sendAsync", function () {
    it("posts one URL to the stateless notify endpoint as plain text", async function () {
      const client = new AppriseClient(`${fake.url}/`);

      const result = await client.sendAsync(message);

      assert.deepEqual(result, { ok: true });
      assert.lengthOf(fake.requests, 1);
      const request = fake.requests[0]!;
      assert.equal(request.method, "POST");
      assert.equal(request.path, "/notify/");
      assert.include(request.headers["content-type"], "application/json");
      assert.deepEqual(request.body, {
        urls: "pover://user@token",
        title: "Title",
        body: "Body",
        type: "warning",
        format: "text",
      });
    });

    const failures: [number, string][] = [
      [400, "Apprise rejected the destination URL (HTTP 400)."],
      [424, "Apprise could not deliver the notification (HTTP 424)."],
      [429, "Apprise is rate limiting requests (HTTP 429)."],
      [500, "Apprise responded with HTTP 500."],
    ];
    for (const [status, reason] of failures) {
      it(`reports HTTP ${status} as a failure without the destination URL`, async function () {
        fake.notifyStatus = status;
        const client = new AppriseClient(fake.url);

        const result = await client.sendAsync(message);

        assert.deepEqual(result, { ok: false, statusCode: status, reason });
        assert.notInclude(reason, "token");
      });
    }

    it("reports a timeout", async function () {
      fake.responseDelayMs = 200;
      const client = new AppriseClient(fake.url, 50);

      const result = await client.sendAsync(message);

      assert.deepEqual(result, {
        ok: false,
        reason: "Apprise did not respond within 0.05 seconds.",
      });
    });

    it("reports a server that cannot be reached", async function () {
      const url = fake.url;
      await fake.closeAsync();
      fake = await FakeAppriseServer.startAsync();
      const client = new AppriseClient(url);

      const result = await client.sendAsync(message);

      assert.isFalse(result.ok);
      assert.match((result as { reason: string }).reason, /^Could not reach Apprise/);
    });
  });

  describe("isReachableAsync", function () {
    it("is true when /status answers 200", async function () {
      assert.isTrue(await new AppriseClient(fake.url).isReachableAsync());
      assert.equal(fake.requests[0]!.path, "/status");
    });

    it("is false when /status reports a problem", async function () {
      fake.statusStatus = 417;
      assert.isFalse(await new AppriseClient(fake.url).isReachableAsync());
    });

    it("is false when the server cannot be reached", async function () {
      const url = fake.url;
      await fake.closeAsync();
      fake = await FakeAppriseServer.startAsync();
      assert.isFalse(await new AppriseClient(url).isReachableAsync());
    });
  });
});
