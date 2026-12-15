import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { createServer } from "node:net";
import { AddressInfo } from "node:net";

import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { DeviceEvent } from "@sproot/common/esp32/Protocol";
import { FirmwareUpdateStatus } from "@sproot/common/esp32/FirmwareUpdate";
import {
  ConnectionTiming,
  ESP32Connection,
  ESP32ConnectionOptions,
  ESP32RequestError,
} from "../ESP32Connection";
import { FakeDevice } from "./FakeDevice";

const KEY = "11".repeat(32);
const OTHER_KEY = "22".repeat(32);

const FAST_TIMING: ConnectionTiming = {
  connectTimeoutMs: 1000,
  handshakeTimeoutMs: 300,
  requestTimeoutMs: 300,
  heartbeatIntervalMs: 60000,
  reconnectInitialMs: 20,
  reconnectMaxMs: 100,
  updateStallTimeoutMs: 60000,
};

const UPDATE = {
  url: "http://sproot.local/api/v2/subcontrollers/firmware/esp32/binary",
  size: 1000,
  sha256: "ab".repeat(32),
};

function createLogger() {
  return {
    info: sinon.spy(),
    warn: sinon.spy(),
    error: sinon.spy(),
    debug: sinon.spy(),
  };
}

async function waitForAsync(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("condition not met in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function rejectionOf(promise: Promise<unknown>): Promise<ESP32RequestError> {
  try {
    await promise;
  } catch (error) {
    assert.instanceOf(error, ESP32RequestError);
    return error as ESP32RequestError;
  }
  throw new Error("expected the promise to reject");
}

/** A port on 127.0.0.1 that nothing listens on. */
async function closedPortAsync(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

describe("ESP32Connection.ts tests", function () {
  this.timeout(5000);
  let device: FakeDevice | null = null;
  let connection: ESP32Connection | null = null;

  afterEach(async () => {
    await connection?.[Symbol.asyncDispose]();
    connection = null;
    await device?.closeAsync();
    device = null;
    sinon.restore();
  });

  function connect(options: Partial<ESP32ConnectionOptions> = {}) {
    const logger = createLogger();
    const promotePendingKeyAsync = sinon.stub<[string], Promise<boolean>>().resolves(true);
    const probeOldFirmwareAsync = sinon.stub<[string], Promise<boolean>>().resolves(false);
    const established = sinon.spy();
    const statuses: ConnectionStatus[] = [];
    connection = new ESP32Connection({
      id: 3,
      hostName: "sproot-fake",
      deviceKey: KEY,
      pendingDeviceKey: null,
      resolveAddress: () => device?.address ?? null,
      promotePendingKeyAsync,
      probeOldFirmwareAsync,
      logger: logger as unknown as winston.Logger,
      timing: FAST_TIMING,
      ...options,
    });
    connection.on("established", established);
    connection.on("status", (status: ConnectionStatus) => statuses.push(status));
    connection.start();
    return {
      connection,
      logger,
      promotePendingKeyAsync,
      probeOldFirmwareAsync,
      established,
      statuses,
    };
  }

  it("connects with the right key, says hello and answers requests", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.version = "2.3.4";
    device.handle = (request) =>
      request.op === "ds18b20Read"
        ? {
            reply: JSON.stringify({
              id: request.id,
              result: { address: request["address"], temperature: 21.5 },
            }),
          }
        : device!.defaultReply(request);
    const { connection, established, logger } = connect();

    await waitForAsync(() => connection.status.state === "connected");
    assert.equal(connection.status.version, "2.3.4");
    assert.isTrue(established.calledOnce);
    assert.equal(device.requests[0]!.op, "hello");

    const result = await connection.requestAsync("ds18b20Read", { address: "28ff641e8016043c" });
    assert.deepEqual(result, { address: "28ff641e8016043c", temperature: 21.5 });
    assert.deepInclude(device.requests.at(-1), { op: "ds18b20Read", address: "28ff641e8016043c" });
    assert.isTrue(
      logger.debug.calledWithMatch(/^ESP32 sproot-fake -> .*"op":"ds18b20Read"/),
      "decrypted requests are logged at debug",
    );
    assert.isTrue(logger.debug.calledWithMatch(/^ESP32 sproot-fake <- .*"temperature":21.5/));
  });

  it("waits for the first connection before sending a request", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection } = connect();

    assert.deepEqual(await connection.requestAsync("ping", {}), {});
  });

  it("reports a wrong key as a failed handshake and refuses requests", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    const { connection } = connect();

    await waitForAsync(() => connection.status.state === "handshakeFailed");
    assert.equal(connection.status.detail, "handshake failed");
    const error = await rejectionOf(connection.requestAsync("ping", {}));
    assert.equal(error.code, "not_connected");
    assert.include(error.message, "handshakeFailed");
  });

  it("reports a device with no key as a failed handshake", async function () {
    device = await FakeDevice.startAsync(null);
    const { connection } = connect();

    await waitForAsync(() => connection.status.state === "handshakeFailed");
    assert.equal(connection.status.detail, "device has no key");
  });

  it("reports an address that does not resolve as unreachable and keeps trying", async function () {
    let resolves = 0;
    const { connection } = connect({
      resolveAddress: () => {
        resolves++;
        return null;
      },
    });

    await waitForAsync(() => resolves >= 3);
    assert.equal(connection.status.state, "unreachable");
  });

  it("reports a device that refuses connections as unreachable", async function () {
    const port = await closedPortAsync();
    const { connection, probeOldFirmwareAsync } = connect({
      resolveAddress: () => `127.0.0.1:${port}`,
    });

    await waitForAsync(() => connection.status.state === "unreachable");
    assert.isTrue(probeOldFirmwareAsync.calledWith(`127.0.0.1:${port}`));
    const error = await rejectionOf(connection.requestAsync("ping", {}));
    assert.equal(error.code, "not_connected");
  });

  it("reports firmware from before the encrypted connection", async function () {
    const port = await closedPortAsync();
    const { connection, probeOldFirmwareAsync } = connect({
      resolveAddress: () => `127.0.0.1:${port}`,
    });
    probeOldFirmwareAsync.resolves(true);

    await waitForAsync(() => connection.status.state === "oldFirmware");
    assert.include(connection.status.detail, "reflash");
  });

  it("reports a device that never answers the handshake as unreachable", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.ignoreHandshake = true;
    const { connection } = connect();

    await waitForAsync(() => connection.status.state === "unreachable");
    assert.include(connection.status.detail, "did not answer the handshake");
  });

  it("does not connect without a key", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection } = connect({ deviceKey: null, pendingDeviceKey: "not hex" });

    await waitForAsync(() => connection.status.state === "notAdopted");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(device.connections, 0);
    const error = await rejectionOf(connection.requestAsync("ping", {}));
    assert.equal(error.code, "not_connected");
  });

  it("times out a request the device does not answer", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "bme280Read" ? { silent: true } : device!.defaultReply(request);
    const { connection } = connect();

    const error = await rejectionOf(connection.requestAsync("bme280Read", { address: "0x76" }));
    assert.equal(error.code, "timeout");
    assert.equal(connection.status.state, "connected");
  });

  it("rejects a malformed reply with invalid_reply", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "ds18b20Read"
        ? { reply: JSON.stringify({ id: request.id, result: { temperature: "hot" } }) }
        : device!.defaultReply(request);
    const { connection } = connect();

    const error = await rejectionOf(
      connection.requestAsync("ds18b20Read", { address: "28ff641e8016043c" }),
    );
    assert.equal(error.code, "invalid_reply");
  });

  it("ignores a reply that is not JSON and lets the request time out", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "ds18b20Addresses" ? { reply: "{not json" } : device!.defaultReply(request);
    const { connection, logger } = connect();

    const error = await rejectionOf(connection.requestAsync("ds18b20Addresses", {}));
    assert.equal(error.code, "timeout");
    assert.isTrue(logger.warn.calledWithMatch(/ignored a message/));
  });

  it("passes on the device's error code", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "bme280Read"
        ? {
            reply: JSON.stringify({
              id: request.id,
              error: { code: "not_found", message: "no BME280 at 0x77" },
            }),
          }
        : device!.defaultReply(request);
    const { connection } = connect();

    const error = await rejectionOf(connection.requestAsync("bme280Read", { address: "0x77" }));
    assert.equal(error.code, "not_found");
    assert.equal(error.message, "no BME280 at 0x77");
  });

  it("fails a request when the connection drops, then reconnects and says hello again", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "pca9685Write" ? { close: true } : device!.defaultReply(request);
    const { connection, established } = connect();
    await waitForAsync(() => connection.status.state === "connected");

    const error = await rejectionOf(
      connection.requestAsync("pca9685Write", { address: "0x40", pin: 0, value: 50 }),
    );
    assert.equal(error.code, "disconnected");

    await waitForAsync(() => established.callCount === 2);
    assert.equal(connection.status.state, "connected");
    assert.equal(device.handshakes, 2);
    assert.equal(device.requests.filter((request) => request.op === "hello").length, 2);
  });

  it("reconnects after the device closes an established session", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection, established, statuses } = connect();
    await waitForAsync(() => connection.status.state === "connected");

    device.drop();

    await waitForAsync(() => established.callCount === 2);
    assert.isTrue(
      statuses.some(
        (status) => status.state === "connecting" && status.detail?.includes("session timed out"),
      ),
    );
    assert.deepEqual(await connection.requestAsync("ping", {}), {});
  });

  it("sends an encrypted ping as a heartbeat", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection } = connect({ timing: { ...FAST_TIMING, heartbeatIntervalMs: 20 } });
    await waitForAsync(() => connection.status.state === "connected");

    await waitForAsync(() => device!.requests.filter((r) => r.op === "ping").length >= 2);
  });

  it("reconnects when a heartbeat goes unanswered", async function () {
    device = await FakeDevice.startAsync(KEY);
    let silent = false;
    device.handle = (request) =>
      silent && request.op === "ping" ? { silent: true } : device!.defaultReply(request);
    const { connection, established } = connect({
      timing: { ...FAST_TIMING, heartbeatIntervalMs: 50, requestTimeoutMs: 50 },
    });
    await waitForAsync(() => connection.status.state === "connected");

    silent = true;
    await waitForAsync(() => device!.connections >= 2);
    silent = false;
    await waitForAsync(() => established.callCount >= 2);
  });

  it("emits events from the device", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection } = connect();
    await waitForAsync(() => connection.status.state === "connected");
    const events: DeviceEvent[] = [];
    connection.on("event", (event: DeviceEvent) => events.push(event));

    device.sendText(JSON.stringify({ event: "updateProgress", received: 10, size: 100 }));

    await waitForAsync(() => events.length === 1);
    assert.deepEqual(events[0], { event: "updateProgress", received: 10, size: 100 });
  });

  it("uses a pending key that the device accepts and promotes it", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    const { connection, promotePendingKeyAsync } = connect({ pendingDeviceKey: OTHER_KEY });

    await waitForAsync(() => connection.status.state === "connected");
    assert.isTrue(promotePendingKeyAsync.calledOnceWith(OTHER_KEY));

    device.drop();
    await waitForAsync(() => device!.handshakes === 2 && connection.status.state === "connected");
    assert.isTrue(promotePendingKeyAsync.calledOnce, "a promoted key is not promoted again");
  });

  it("falls back to the current key when the device refuses the pending key", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection, promotePendingKeyAsync, statuses } = connect({
      pendingDeviceKey: OTHER_KEY,
    });

    await waitForAsync(() => connection.status.state === "connected");
    assert.isTrue(statuses.some((status) => status.state === "handshakeFailed"));
    assert.isTrue(promotePendingKeyAsync.notCalled);
  });

  it("stays connected when the pending key could not be stored", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    const { connection, promotePendingKeyAsync, logger } = connect({
      pendingDeviceKey: OTHER_KEY,
    });
    promotePendingKeyAsync.rejects(new Error("database down"));

    await waitForAsync(() => connection.status.state === "connected");
    assert.isTrue(logger.error.calledWithMatch(/database down/));
  });

  it("fails pending requests and stops reconnecting once disposed", async function () {
    device = await FakeDevice.startAsync(KEY);
    device.handle = (request) =>
      request.op === "ds18b20Addresses" ? { silent: true } : device!.defaultReply(request);
    const { connection } = connect();
    await waitForAsync(() => connection.status.state === "connected");

    const pending = rejectionOf(connection.requestAsync("ds18b20Addresses", {}));
    await connection[Symbol.asyncDispose]();

    assert.equal((await pending).code, "disconnected");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(device.connections, 1);
  });
  describe("firmware updates", function () {
    function acceptUpdates(target: FakeDevice) {
      target.handle = (request) =>
        request.op === "update"
          ? { reply: JSON.stringify({ id: request.id, result: {} }) }
          : target.defaultReply(request);
    }

    it("starts idle", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      assert.equal(connection.updateStatus.state, "idle");
    });

    it("sends the update op, then follows the device's progress to success", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection, logger } = connect();
      const updates: FirmwareUpdateStatus[] = [];
      connection.on("update", (status: FirmwareUpdateStatus) => updates.push(status));
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(UPDATE, "v0.0.6");
      assert.deepInclude(device.requests.at(-1), { op: "update", ...UPDATE });
      assert.deepInclude(connection.updateStatus, {
        state: "updating",
        version: "v0.0.6",
        received: 0,
        size: 1000,
      });

      device.sendText(JSON.stringify({ event: "updateProgress", received: 400, size: 1000 }));
      await waitForAsync(() => connection.updateStatus.received === 400);
      assert.equal(connection.updateStatus.state, "updating");
      assert.equal(connection.updateStatus.version, "v0.0.6");

      device.sendText(
        JSON.stringify({
          event: "updateFinished",
          success: true,
          message: "Update complete, restarting",
        }),
      );
      await waitForAsync(() => connection.updateStatus.state === "succeeded");
      assert.deepInclude(connection.updateStatus, {
        version: "v0.0.6",
        message: "Update complete, restarting",
      });
      assert.deepEqual(
        updates.map((update) => update.state),
        ["updating", "updating", "succeeded"],
      );
      assert.isTrue(logger.info.calledWithMatch(/firmware update succeeded/));
    });

    it("reports the device's failure message", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection, logger } = connect();
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      device.sendText(
        JSON.stringify({
          event: "updateFinished",
          success: false,
          message: "The firmware SHA-256 does not match the update",
        }),
      );
      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.equal(
        connection.updateStatus.message,
        "The firmware SHA-256 does not match the update",
      );
      assert.isTrue(logger.warn.calledWithMatch(/firmware update failed: The firmware SHA-256/));
    });

    it("passes on a busy reply and leaves the status alone", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "update"
          ? {
              reply: JSON.stringify({
                id: request.id,
                error: { code: "busy", message: "An update is already in progress" },
              }),
            }
          : device!.defaultReply(request);
      const { connection } = connect();

      const error = await rejectionOf(connection.startUpdateAsync(UPDATE, "v0.0.6"));
      assert.equal(error.code, "busy");
      assert.equal(error.message, "An update is already in progress");
      assert.equal(connection.updateStatus.state, "idle");
    });

    it("refuses to start an update without a connection", async function () {
      device = await FakeDevice.startAsync(OTHER_KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "handshakeFailed");

      const error = await rejectionOf(connection.startUpdateAsync(UPDATE, "v0.0.6"));
      assert.equal(error.code, "not_connected");
      assert.equal(connection.updateStatus.state, "idle");
    });

    it("marks an update failed when the device stops reporting progress", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection } = connect({ timing: { ...FAST_TIMING, updateStallTimeoutMs: 100 } });
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.deepInclude(connection.updateStatus, {
        version: "v0.0.6",
        message: "The device sent no update progress for 0.1 s",
      });
    });

    it("each progress event restarts the stall timer", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection } = connect({ timing: { ...FAST_TIMING, updateStallTimeoutMs: 150 } });
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      for (const received of [100, 200, 300]) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        device.sendText(JSON.stringify({ event: "updateProgress", received, size: 1000 }));
      }
      await waitForAsync(() => connection.updateStatus.received === 300);
      assert.equal(connection.updateStatus.state, "updating");
    });

    it("marks an update succeeded when the device reconnects on the new version", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection, established } = connect();
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      device.version = "v0.0.6";
      device.drop(1001, "restarting");
      await waitForAsync(() => established.callCount === 2);
      assert.deepInclude(connection.updateStatus, {
        state: "succeeded",
        version: "v0.0.6",
        message: "The device restarted on v0.0.6",
      });
    });

    it("stays updating when the device reconnects on the old version", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection, established } = connect();
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      device.drop(1001, "session timed out");
      await waitForAsync(() => established.callCount === 2);
      assert.equal(connection.updateStatus.state, "updating");
    });

    it("stops the stall timer once disposed", async function () {
      device = await FakeDevice.startAsync(KEY);
      acceptUpdates(device);
      const { connection, logger } = connect({
        timing: { ...FAST_TIMING, updateStallTimeoutMs: 50 },
      });
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(UPDATE, "v0.0.6");

      await connection[Symbol.asyncDispose]();
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(connection.updateStatus.state, "updating");
      assert.isFalse(logger.warn.calledWithMatch(/firmware update failed/));
    });
  });
});
