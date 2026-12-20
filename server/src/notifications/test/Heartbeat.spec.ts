import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { HeartbeatSender } from "../Heartbeat";
import { FakeAppriseServer } from "./FakeAppriseServer";

const NOW = new Date("2026-12-20T15:53:30Z");

describe("Heartbeat.ts", function () {
  let watchdog: FakeAppriseServer;
  let logger: winston.Logger;
  let warn: sinon.SinonSpy;
  let info: sinon.SinonSpy;

  before(async function () {
    watchdog = await FakeAppriseServer.startAsync();
  });

  after(async function () {
    await watchdog.closeAsync();
  });

  beforeEach(function () {
    watchdog.requests.length = 0;
    watchdog.notifyStatus = 200;
    watchdog.responseDelayMs = 0;
    logger = winston.createLogger({ silent: true });
    warn = sinon.spy(logger, "warn");
    info = sinon.spy(logger, "info");
  });

  function sender(
    url: string | null,
    lastEvaluatedAt: Date | null = new Date(NOW.getTime() - 1000),
    timeoutMs = 2000,
  ) {
    return new HeartbeatSender(
      { getAsync: sinon.stub().resolves(url) } as never,
      () => lastEvaluatedAt,
      logger,
      timeoutMs,
    );
  }

  it("sends nothing while no URL is set", async function () {
    assert.equal(await sender(null).runAsync(NOW), "disabled");
    assert.isEmpty(watchdog.requests);
  });

  it("pings the URL with a GET while automations are evaluating", async function () {
    assert.equal(await sender(`${watchdog.url}/ping/abc?rid=1`).runAsync(NOW), "sent");

    assert.lengthOf(watchdog.requests, 1);
    assert.deepInclude(watchdog.requests[0], { method: "GET", path: "/ping/abc?rid=1" });
    assert.isTrue(warn.notCalled);
  });

  it("withholds the ping when automations have not evaluated for two minutes", async function () {
    for (const lastEvaluatedAt of [null, new Date(NOW.getTime() - 121_000)]) {
      assert.equal(await sender(watchdog.url, lastEvaluatedAt).runAsync(NOW), "stalled");
    }
    assert.isEmpty(watchdog.requests);
    assert.equal(
      await sender(watchdog.url, new Date(NOW.getTime() - 119_000)).runAsync(NOW),
      "sent",
    );
  });

  it("reports a non-2xx answer, a timeout and an unreachable watchdog as failures", async function () {
    watchdog.notifyStatus = 500;
    assert.equal(await sender(watchdog.url).runAsync(NOW), "failed");
    assert.include(warn.lastCall.args[0], "HTTP 500");

    watchdog.notifyStatus = 200;
    watchdog.responseDelayMs = 500;
    assert.equal(await sender(watchdog.url, undefined, 100).runAsync(NOW), "failed");
    assert.include(warn.lastCall.args[0], "no answer within 0.1 seconds");

    assert.equal(await sender("http://127.0.0.1:1/ping").runAsync(NOW), "failed");
    assert.include(warn.lastCall.args[0], "the request could not be made");
  });

  it("logs only when the outcome changes, and never the URL", async function () {
    const heartbeat = sender(`${watchdog.url}/secret-check-id`);
    watchdog.notifyStatus = 503;
    await heartbeat.runAsync(NOW);
    await heartbeat.runAsync(NOW);
    watchdog.notifyStatus = 200;
    await heartbeat.runAsync(NOW);
    await heartbeat.runAsync(NOW);

    assert.equal(warn.callCount, 1);
    assert.equal(info.callCount, 1);
    assert.equal(info.firstCall.args[0], "Heartbeat ping succeeded again.");
    for (const call of [...warn.getCalls(), ...info.getCalls()]) {
      assert.notInclude(JSON.stringify(call.args), "secret-check-id");
    }
  });
});
