import { createHash } from "node:crypto";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";

import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { ESP32ConnectionRegistry, probeOldFirmwareAsync } from "../ESP32ConnectionRegistry";
import { ConnectionTiming, ESP32Connection, ESP32RequestError } from "../ESP32Connection";
import { FakeDevice } from "./FakeDevice";
import {
  SUBCONTROLLER_CONNECTION_STATE_METRIC,
  SUBCONTROLLER_FIRMWARE_METRIC,
} from "../../telemetry/SystemMetrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";
import { Span, trace } from "@opentelemetry/api";

const KEY = "33".repeat(32);
const NEW_KEY = "44".repeat(32);

const FAST_TIMING: Partial<ConnectionTiming> = {
  handshakeTimeoutMs: 300,
  requestTimeoutMs: 300,
  heartbeatIntervalMs: 60000,
  reconnectInitialMs: 20,
  reconnectMaxMs: 100,
};

async function waitForAsync(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("condition not met in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function row(overrides: Partial<SDBSubcontroller>): SDBSubcontroller {
  return {
    id: 1,
    name: "ESP32",
    type: "ESP32",
    hostName: "sproot-one",
    deviceKey: KEY,
    pendingDeviceKey: null,
    hotspotPassword: null,
    pendingHotspotPassword: null,
    ...overrides,
  };
}

describe("ESP32ConnectionRegistry.ts tests", function () {
  this.timeout(5000);
  const devices: FakeDevice[] = [];
  let registry: ESP32ConnectionRegistry | null = null;

  afterEach(async () => {
    await registry?.[Symbol.asyncDispose]();
    registry = null;
    await Promise.all(devices.splice(0).map((device) => device.closeAsync()));
    sinon.restore();
  });

  async function setupAsync(
    rows: SDBSubcontroller[],
    addresses: Record<string, string> | ((hostName: string) => string | null),
  ) {
    const repository: sinon.SinonStubbedInstance<ISubcontrollersRepository> = {
      getAllAsync: sinon.stub<[], Promise<SDBSubcontroller[]>>().resolves(rows),
      addAsync: sinon.stub(),
      updateAsync: sinon.stub(),
      deleteAsync: sinon.stub(),
      setPendingDeviceKeyAsync: sinon.stub(),
      promotePendingDeviceKeyAsync: sinon.stub<[number, string], Promise<number>>().resolves(1),
      confirmPendingHotspotPasswordAsync: sinon
        .stub<[number, string], Promise<number>>()
        .resolves(1),
    };
    const logger = { info: sinon.spy(), warn: sinon.spy(), error: sinon.spy(), debug: sinon.spy() };
    registry = await new ESP32ConnectionRegistry(
      repository,
      typeof addresses === "function" ? addresses : (hostName) => addresses[hostName] ?? null,
      logger as unknown as winston.Logger,
      { timing: FAST_TIMING, probeOldFirmwareAsync: async () => false },
    ).initializeAsync();
    return { registry, repository, logger };
  }

  async function deviceAsync(key: string | null): Promise<FakeDevice> {
    const device = await FakeDevice.startAsync(key);
    devices.push(device);
    return device;
  }

  it("connects to each ESP32 subcontroller and routes requests by id", async function () {
    const one = await deviceAsync(KEY);
    const two = await deviceAsync(KEY);
    one.version = "1.0.1";
    two.version = "1.0.2";
    const { registry } = await setupAsync(
      [
        row({ id: 1, hostName: "sproot-one" }),
        row({ id: 2, hostName: "sproot-two" }),
        row({ id: 3, hostName: "other", type: "OTHER" }),
      ],
      { "sproot-one": one.address, "sproot-two": two.address },
    );

    await waitForAsync(
      () =>
        registry.statusOf(1)?.state === "connected" && registry.statusOf(2)?.state === "connected",
    );
    assert.equal(registry.statusOf(1)!.version, "1.0.1");
    assert.equal(registry.statusOf(2)!.version, "1.0.2");
    assert.isUndefined(registry.get(3));
    assert.isUndefined(registry.statusOf(3));

    await registry.requestAsync(2, "ping", {});
    assert.equal(two.requests.at(-1)!.op, "ping");
    assert.equal(one.requests.at(-1)!.op, "hello");
  });

  it("reports each connection's state as a metric until it is removed or disposed", async function () {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const device = await deviceAsync(KEY);
      const { registry } = await setupAsync([row({ id: 1 }), row({ id: 2, hostName: "missing" })], {
        "sproot-one": device.address,
      });
      await waitForAsync(
        () =>
          registry.statusOf(1)?.state === "connected" &&
          registry.statusOf(2)?.state === "unreachable",
      );

      const current = async () =>
        (await telemetry.getDataPointsAsync(SUBCONTROLLER_CONNECTION_STATE_METRIC))
          .filter((point) => point.value === 1)
          .map((point) => point.attributes);

      assert.sameDeepMembers(await current(), [
        { "sproot.subcontroller.id": 1, "sproot.subcontroller.connection.state": "connected" },
        { "sproot.subcontroller.id": 2, "sproot.subcontroller.connection.state": "unreachable" },
      ]);

      await registry.removeAsync(2);

      assert.sameDeepMembers(
        await current(),
        [{ "sproot.subcontroller.id": 1, "sproot.subcontroller.connection.state": "connected" }],
        "a removed subcontroller is not reported as unreachable",
      );

      const getStatus = sinon.spy(ESP32Connection.prototype, "status", ["get"]);
      await registry[Symbol.asyncDispose]();
      await telemetry.getMetricsAsync();
      assert.isTrue(getStatus.get.notCalled);
    } finally {
      await telemetry.unregisterAsync();
    }
  });

  it("reports each subcontroller's firmware version as a metric, moving to a new version when it changes", async function () {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const device = await deviceAsync(KEY);
      device.version = "1.0.0";
      const { registry } = await setupAsync([row({ id: 1 })], { "sproot-one": device.address });
      const established = sinon.spy();
      registry.on("established", established);
      await waitForAsync(() => registry.statusOf(1)?.state === "connected");

      const versions = async () =>
        (await telemetry.getDataPointsAsync(SUBCONTROLLER_FIRMWARE_METRIC)).map(
          (point): Record<string, unknown> => ({
            ...point.attributes,
            value: point.value,
          }),
        );

      assert.deepEqual(await versions(), [
        { "sproot.subcontroller.id": 1, "sproot.esp32.firmware.version": "1.0.0", value: 1 },
      ]);

      device.version = "1.1.0";
      device.drop();
      await waitForAsync(() => established.callCount === 2);

      assert.sameDeepMembers(await versions(), [
        { "sproot.subcontroller.id": 1, "sproot.esp32.firmware.version": "1.0.0", value: 0 },
        { "sproot.subcontroller.id": 1, "sproot.esp32.firmware.version": "1.1.0", value: 1 },
      ]);

      await registry.removeAsync(1);

      assert.sameDeepMembers(await versions(), [
        { "sproot.subcontroller.id": 1, "sproot.esp32.firmware.version": "1.0.0", value: 0 },
        { "sproot.subcontroller.id": 1, "sproot.esp32.firmware.version": "1.1.0", value: 0 },
      ]);
    } finally {
      await telemetry.unregisterAsync();
    }
  });

  it("refuses requests for a subcontroller without a connection", async function () {
    const { registry } = await setupAsync([], {});

    try {
      await registry.requestAsync(9, "ping", {});
      assert.fail("expected a rejection");
    } catch (error) {
      assert.instanceOf(error, ESP32RequestError);
      assert.equal((error as ESP32RequestError).code, "not_connected");
    }
  });

  it("starts an update through the subcontroller's connection and reports its status", async function () {
    const device = await deviceAsync(KEY);
    const { registry } = await setupAsync([row({ id: 4 })], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(4)?.state === "connected");
    assert.equal(registry.updateStatusOf(4)!.state, "idle");

    const image = Buffer.from("firmware");
    const expected = {
      size: image.length,
      sha256: createHash("sha256").update(image).digest("hex"),
    };
    await registry.startUpdateAsync(4, image, expected, "v0.0.6");
    assert.deepInclude(
      device.requests.find((r) => r.op === "updateBegin"),
      expected,
    );
    await waitForAsync(() => registry.updateStatusOf(4)?.state === "succeeded");
    assert.deepEqual(device.installed, image);
    assert.equal(registry.updateStatusOf(4)!.version, "v0.0.6");
    assert.isUndefined(registry.updateStatusOf(9));
  });

  it("refuses an update for a subcontroller without a connection", async function () {
    const { registry } = await setupAsync([], {});

    try {
      await registry.startUpdateAsync(
        9,
        Buffer.from("x"),
        { size: 1, sha256: "a".repeat(64) },
        "v1.0.0",
      );
      assert.fail("expected a rejection");
    } catch (error) {
      assert.instanceOf(error, ESP32RequestError);
      assert.equal((error as ESP32RequestError).code, "not_connected");
    }
  });

  it("emits established with the subcontroller id after each handshake", async function () {
    const device = await deviceAsync(KEY);
    const { registry } = await setupAsync([row({ id: 5 })], { "sproot-one": device.address });
    const established: number[] = [];
    registry.on("established", (id: number) => established.push(id));

    await waitForAsync(() => established.length === 1);
    device.drop();
    await waitForAsync(() => established.length === 2);
    assert.deepEqual(established, [5, 5]);
  });

  it("emits device events with the subcontroller id", async function () {
    const device = await deviceAsync(KEY);
    const { registry } = await setupAsync([row({ id: 5 })], { "sproot-one": device.address });
    const events: unknown[][] = [];
    registry.on("event", (...args: unknown[]) => events.push(args));
    await waitForAsync(() => registry.statusOf(5)?.state === "connected");

    device.sendText(JSON.stringify({ event: "outputsReset", address: "0x40" }));

    await waitForAsync(() => events.length === 1);
    assert.deepEqual(events, [[5, { event: "outputsReset", address: "0x40" }]]);
  });

  it("promotes a pending key through the repository", async function () {
    const device = await deviceAsync(NEW_KEY);
    const { registry, repository } = await setupAsync([row({ pendingDeviceKey: NEW_KEY })], {
      "sproot-one": device.address,
    });

    await waitForAsync(() => registry.statusOf(1)?.state === "connected");
    assert.isTrue(repository.promotePendingDeviceKeyAsync.calledOnceWith(1, NEW_KEY));
  });

  it("rebuilds a connection from the subcontroller's current row", async function () {
    const device = await deviceAsync(NEW_KEY);
    const rows = [row({ deviceKey: KEY })];
    const { registry, repository } = await setupAsync(rows, { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "handshakeFailed");

    repository.getAllAsync.resolves([row({ pendingDeviceKey: NEW_KEY })]);
    await registry.rebuildAsync(1);

    await waitForAsync(() => registry.statusOf(1)?.state === "connected");
  });

  it("connects outside the trace of the request that rebuilt the connection", async function () {
    const telemetry = new InMemoryTelemetry();
    telemetry.register();
    try {
      const device = await deviceAsync(KEY);
      const activeWhileResolving: (Span | undefined)[] = [];
      const { registry, repository } = await setupAsync([], () => {
        activeWhileResolving.push(trace.getActiveSpan());
        return device.address;
      });

      repository.getAllAsync.resolves([row({})]);
      await trace
        .getTracer("test")
        .startActiveSpan("PATCH /api/v2/subcontrollers/:id", (span) =>
          registry.rebuildAsync(1).finally(() => span.end()),
        );
      await waitForAsync(() => registry.statusOf(1)?.state === "connected");

      assert.isNotEmpty(activeWhileResolving);
      assert.deepEqual(
        activeWhileResolving,
        activeWhileResolving.map(() => undefined),
      );
    } finally {
      await telemetry.unregisterAsync();
    }
  });

  it("removes a connection on rebuild when the subcontroller is gone", async function () {
    const device = await deviceAsync(KEY);
    const { registry, repository } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "connected");

    repository.getAllAsync.resolves([]);
    await registry.rebuildAsync(1);

    assert.isUndefined(registry.get(1));
  });

  it("closes a removed connection", async function () {
    const device = await deviceAsync(KEY);
    const { registry } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => device.connected);

    await registry.removeAsync(1);
    await registry.removeAsync(1);

    assert.isUndefined(registry.get(1));
    await waitForAsync(() => !device.connected);
  });

  it("clears a connected device's failsafe values before removing it", async function () {
    const device = await deviceAsync(KEY);
    device.handle = (request) =>
      request.op === "pca9685FailsafeClear"
        ? { reply: JSON.stringify({ id: request.id, result: {} }) }
        : device.defaultReply(request);
    const { registry } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "connected");

    await registry.removeAsync(1);

    assert.equal(device.requests.at(-1)!.op, "pca9685FailsafeClear");
    assert.isUndefined(registry.get(1));
    await waitForAsync(() => !device.connected);
  });

  it("removes a device whose firmware cannot clear failsafe values without a warning", async function () {
    const device = await deviceAsync(KEY);
    const { registry, logger } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "connected");

    await registry.removeAsync(1);

    assert.equal(device.requests.at(-1)!.op, "pca9685FailsafeClear");
    assert.isTrue(logger.warn.notCalled);
    assert.isUndefined(registry.get(1));
  });

  it("warns and still removes a device when clearing its failsafe values fails", async function () {
    const device = await deviceAsync(KEY);
    device.handle = (request) =>
      request.op === "pca9685FailsafeClear"
        ? {
            reply: JSON.stringify({
              id: request.id,
              error: { code: "device_error", message: "flash write failed" },
            }),
          }
        : device.defaultReply(request);
    const { registry, logger } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "connected");

    await registry.removeAsync(1);

    assert.isTrue(logger.warn.calledOnce);
    assert.equal(
      logger.warn.firstCall.args[0],
      "ESP32 failed to clear its failsafe values on removal",
    );
    assert.deepInclude(logger.warn.firstCall.args[1], {
      "sproot.subcontroller.id": 1,
      "sproot.subcontroller.hostname": "sproot-one",
    });
    assert.equal(logger.warn.firstCall.args[1].err.message, "flash write failed");
    assert.isUndefined(registry.get(1));
  });

  it("does not try to clear failsafe values on a device that is not connected", async function () {
    const device = await deviceAsync(NEW_KEY);
    const { registry } = await setupAsync([row({})], { "sproot-one": device.address });
    await waitForAsync(() => registry.statusOf(1)?.state === "handshakeFailed");

    await registry.removeAsync(1);

    assert.isEmpty(device.requests);
    assert.isUndefined(registry.get(1));
  });

  describe("rebuilding and removing at the same time", function () {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((done) => (resolve = done));
      return { promise, resolve };
    }

    function countConnections() {
      const started = sinon.spy(ESP32Connection.prototype, "start");
      const disposed = sinon.spy(ESP32Connection.prototype, Symbol.asyncDispose);
      return { open: () => started.callCount - disposed.callCount, started };
    }

    async function flushAsync() {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
    }

    it("leaves one connection after concurrent rebuilds whose reads finish out of order", async function () {
      const connections = countConnections();
      const { registry, repository } = await setupAsync([row({})], {});
      const first = deferred<SDBSubcontroller[]>();
      const second = deferred<SDBSubcontroller[]>();
      repository.getAllAsync.onSecondCall().returns(first.promise);
      repository.getAllAsync.onThirdCall().returns(second.promise);

      const rebuilds = Promise.all([registry.rebuildAsync(1), registry.rebuildAsync(1)]);
      await flushAsync();
      assert.equal(repository.getAllAsync.callCount, 2, "the second rebuild waits for the first");
      first.resolve([row({ name: "first" })]);
      await flushAsync();
      second.resolve([row({ name: "second", pendingDeviceKey: NEW_KEY })]);
      await rebuilds;

      assert.equal(connections.open(), 1);
      assert.equal(connections.started.lastCall.thisValue, registry.get(1));
      assert.equal(repository.getAllAsync.callCount, 3);
    });

    it("does not bring back a connection removed while a rebuild reads its row", async function () {
      const connections = countConnections();
      const { registry, repository } = await setupAsync([row({})], {});
      const read = deferred<SDBSubcontroller[]>();
      repository.getAllAsync.onSecondCall().returns(read.promise);

      const rebuild = registry.rebuildAsync(1);
      const removal = registry.removeAsync(1);
      read.resolve([row({})]);
      await Promise.all([rebuild, removal]);

      assert.isUndefined(registry.get(1));
      assert.equal(connections.open(), 0);
    });

    it("runs a rebuild after a failed one", async function () {
      const { registry, repository } = await setupAsync([row({})], {});
      repository.getAllAsync.onSecondCall().rejects(new Error("down"));

      const results = await Promise.allSettled([
        registry.rebuildAsync(1),
        registry.rebuildAsync(1),
      ]);

      assert.equal(results[0]!.status, "rejected");
      assert.equal(results[1]!.status, "fulfilled");
      assert.isDefined(registry.get(1));
    });

    it("does not serialize rebuilds of different subcontrollers", async function () {
      const { registry, repository } = await setupAsync([row({}), row({ id: 2 })], {});
      const read = deferred<SDBSubcontroller[]>();
      repository.getAllAsync.onSecondCall().returns(read.promise);

      const slow = registry.rebuildAsync(1);
      await registry.rebuildAsync(2);
      assert.isDefined(registry.get(2));

      read.resolve([row({}), row({ id: 2 })]);
      await slow;
      assert.isDefined(registry.get(1));
    });

    it("creates nothing for a rebuild that finishes after the registry is disposed", async function () {
      const connections = countConnections();
      const { registry: current, repository } = await setupAsync([row({})], {});
      registry = null;
      const read = deferred<SDBSubcontroller[]>();
      repository.getAllAsync.onSecondCall().returns(read.promise);

      const rebuild = current.rebuildAsync(1);
      const disposal = current[Symbol.asyncDispose]();
      read.resolve([row({})]);
      await Promise.all([rebuild, disposal]);

      assert.isUndefined(current.get(1));
      assert.equal(connections.open(), 0);
    });
  });

  it("reports a subcontroller without keys as not adopted", async function () {
    const { registry } = await setupAsync([row({ deviceKey: null })], {});

    await waitForAsync(() => registry.statusOf(1)?.state === "notAdopted");
  });

  describe("probeOldFirmwareAsync", function () {
    let server: Server | null = null;

    afterEach(async () => {
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      server = null;
    });

    async function serveAsync(status: number, body: string): Promise<string> {
      server = createServer((request, response) => {
        response.writeHead(request.url === "/ping" ? status : 404, {
          "Content-Type": "application/json",
        });
        response.end(body);
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()));
      return `127.0.0.1:${(server.address() as AddressInfo).port}`;
    }

    it("recognizes the old firmware's ping reply", async function () {
      assert.isTrue(await probeOldFirmwareAsync(await serveAsync(200, '{"status":"pong"}')));
    });

    it("rejects a reply other than pong", async function () {
      assert.isFalse(await probeOldFirmwareAsync(await serveAsync(200, '{"status":"ok"}')));
    });

    it("rejects an error status", async function () {
      assert.isFalse(await probeOldFirmwareAsync(await serveAsync(500, '{"status":"pong"}')));
    });

    it("rejects a reply that is not JSON", async function () {
      assert.isFalse(await probeOldFirmwareAsync(await serveAsync(200, "pong")));
    });

    it("rejects an address that refuses connections", async function () {
      const address = await serveAsync(200, "");
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
      assert.isFalse(await probeOldFirmwareAsync(address));
    });
  });
});
