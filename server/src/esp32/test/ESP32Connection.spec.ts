import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { AddressInfo } from "node:net";

import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { FirmwareUpdateStatus } from "@sproot/common/esp32/FirmwareUpdate";
import {
  ConnectionTiming,
  ESP32Connection,
  ESP32ConnectionOptions,
  ESP32RequestError,
} from "../ESP32Connection";
import { FIRMWARE_CHUNK_BYTES } from "@sproot/common/esp32/Protocol";
import { FakeDevice } from "./FakeDevice";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { ESP32_FIRMWARE_UPDATE_SPAN, ESP32_REQUEST_SPAN } from "../../telemetry/Spans";
import {
  SUBCONTROLLER_MDNS_FAILURES_METRIC,
  SUBCONTROLLER_REQUEST_DURATION_METRIC,
} from "../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../telemetry/test/InMemoryTelemetry";

const KEY = "11".repeat(32);
const OTHER_KEY = "22".repeat(32);

const FAST_TIMING: ConnectionTiming = {
  connectTimeoutMs: 1000,
  handshakeTimeoutMs: 300,
  requestTimeoutMs: 300,
  heartbeatIntervalMs: 60000,
  reconnectInitialMs: 20,
  reconnectMaxMs: 100,
  updateRestartTimeoutMs: 60000,
};

const IMAGE = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
const EXPECTED = { size: IMAGE.length, sha256: createHash("sha256").update(IMAGE).digest("hex") };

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

  it("waits for hello to finish before sending a request made after the handshake", async function () {
    device = await FakeDevice.startAsync(KEY);
    const fake = device;
    let helloId: number | null = null;
    fake.handle = (request) => {
      if (request.op === "hello") {
        helloId = request.id;
        return { silent: true };
      }
      return fake.defaultReply(request);
    };
    const { connection } = connect();
    await waitForAsync(() => helloId != null);
    assert.equal(connection.status.state, "connecting");

    const ping = connection.requestAsync("ping", {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(
      fake.requests.map((request) => request.op),
      ["hello"],
      "nothing is sent before hello is answered",
    );
    fake.sendText(
      JSON.stringify({
        id: helloId,
        result: { version: "1.0.0", protocol: 1, hostName: "sproot-fake" },
      }),
    );

    assert.deepEqual(await ping, {});
    assert.equal(connection.status.state, "connected");
  });

  it("refuses a request made during a hello that is never answered", async function () {
    device = await FakeDevice.startAsync(KEY);
    const fake = device;
    fake.handle = (request) =>
      request.op === "hello" ? { silent: true } : fake.defaultReply(request);
    const { connection } = connect();
    await waitForAsync(() => fake.requests.length > 0);

    const error = await rejectionOf(connection.requestAsync("ping", {}));

    assert.equal(error.code, "not_connected");
    assert.notInclude(
      fake.requests.map((request) => request.op),
      "ping",
    );
  });

  it("reports a wrong key as a failed handshake and refuses requests", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    const { connection, logger } = connect();

    await waitForAsync(() => connection.status.state === "handshakeFailed");
    assert.equal(connection.status.detail, "handshake failed");
    assert.isTrue(
      logger.warn.calledWith("ESP32 connection state changed", {
        "sproot.subcontroller.id": connection.id,
        "sproot.subcontroller.hostname": "sproot-fake",
        "sproot.subcontroller.connection.state": "handshakeFailed",
        "sproot.subcontroller.connection.detail": "handshake failed",
      }),
    );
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
    assert.isTrue(
      logger.warn.calledWithMatch("ESP32 message ignored", {
        "sproot.subcontroller.id": sinon.match.number,
        "sproot.subcontroller.hostname": "sproot-fake",
        "sproot.esp32.message.reason": sinon.match.string,
      }),
    );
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

  it("keeps the firmware version from hello while disconnected, and takes a new one on reconnect", async function () {
    device = await FakeDevice.startAsync(KEY);
    let reachable = true;
    const { connection, established } = connect({
      resolveAddress: () => (reachable ? device!.address : null),
    });
    assert.isNull(connection.firmwareVersion);
    await waitForAsync(() => connection.status.state === "connected");
    assert.equal(connection.firmwareVersion, "1.0.0");

    reachable = false;
    device.drop();
    await waitForAsync(() => connection.status.state === "unreachable");
    assert.equal(connection.firmwareVersion, "1.0.0");

    device.version = "1.1.0";
    reachable = true;
    await waitForAsync(() => established.callCount === 2);
    assert.equal(connection.firmwareVersion, "1.1.0");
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

  it("emits an outputsReset event from the device", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection } = connect();
    await waitForAsync(() => connection.status.state === "connected");
    const event = sinon.spy();
    connection.on("event", event);

    device.sendText(JSON.stringify({ event: "outputsReset", address: "0x41" }));

    await waitForAsync(() => event.called);
    assert.deepEqual(event.firstCall.args, [{ event: "outputsReset", address: "0x41" }]);
  });

  it("ignores events this protocol version does not define and stays connected", async function () {
    device = await FakeDevice.startAsync(KEY);
    const { connection, logger } = connect();
    await waitForAsync(() => connection.status.state === "connected");
    const event = sinon.spy();
    connection.on("event", event);

    device.sendText(JSON.stringify({ event: "reading", value: 21.5 }));

    await waitForAsync(() =>
      logger.warn.calledWithMatch("ESP32 message ignored", {
        "sproot.esp32.message.reason": sinon.match(/^unknown event/),
      }),
    );
    assert.isTrue(event.notCalled);
    assert.equal(connection.status.state, "connected");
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

  it("says hello before storing a pending key", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    const opsAtPromotion: string[][] = [];
    const { connection } = connect({
      pendingDeviceKey: OTHER_KEY,
      promotePendingKeyAsync: async () => {
        opsAtPromotion.push(device!.requests.map((request) => request.op));
        return true;
      },
    });

    await waitForAsync(() => connection.status.state === "connected");
    assert.deepEqual(opsAtPromotion, [["hello"]]);
  });

  it("does not store a pending key when hello fails", async function () {
    device = await FakeDevice.startAsync(OTHER_KEY);
    device.handle = (request) =>
      request.op === "hello" ? { close: true } : device!.defaultReply(request);
    const { promotePendingKeyAsync } = connect({ pendingDeviceKey: OTHER_KEY });

    await waitForAsync(() => device!.handshakes >= 2);
    assert.isTrue(promotePendingKeyAsync.notCalled);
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
    assert.isTrue(
      logger.error.calledWithMatch("ESP32 failed to store the key from adoption", {
        "sproot.subcontroller.id": sinon.match.number,
        err: sinon.match.instanceOf(Error).and(sinon.match.has("message", "database down")),
      }),
    );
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
    it("starts idle", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      assert.equal(connection.updateStatus.state, "idle");
    });

    it("sends the image in chunks, then ends the update", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection, logger } = connect();
      const updates: FirmwareUpdateStatus[] = [];
      connection.on("update", (status: FirmwareUpdateStatus) => updates.push(status));
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");
      assert.deepInclude(
        device.requests.find((r) => r.op === "updateBegin"),
        EXPECTED,
      );
      assert.deepInclude(updates[0], { state: "updating", version: "v0.0.6", received: 0 });

      await waitForAsync(() => connection.updateStatus.state === "succeeded");
      assert.deepEqual(device.installed, IMAGE);
      assert.deepInclude(connection.updateStatus, {
        version: "v0.0.6",
        received: IMAGE.length,
        size: IMAGE.length,
        message: "Update complete, restarting",
      });
      const chunks = device.requests.filter((r) => r.op === "updateChunk");
      assert.deepEqual(
        chunks.map((r) => r["offset"]),
        [0, FIRMWARE_CHUNK_BYTES, 2 * FIRMWARE_CHUNK_BYTES],
      );
      assert.equal(device.requests.at(-1)?.op, "updateEnd");
      assert.deepEqual(
        updates.map((update) => [update.state, update.received]),
        [
          ["updating", 0],
          ["updating", 2048],
          ["updating", 4096],
          ["updating", 5000],
          ["succeeded", 5000],
        ],
      );
      assert.isTrue(logger.info.calledWithMatch("ESP32 firmware update succeeded"));
    });

    it("reports the device refusing the image at the end", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection, logger } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, { ...EXPECTED, sha256: "ab".repeat(32) }, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.deepInclude(connection.updateStatus, {
        version: "v0.0.6",
        received: IMAGE.length,
        message: "The firmware SHA-256 does not match the update",
      });
      assert.isNull(device.installed);
      assert.isTrue(
        logger.warn.calledWithMatch("ESP32 firmware update failed", {
          "sproot.esp32.firmware.message": "The firmware SHA-256 does not match the update",
        }),
      );
    });

    it("stops at the first chunk the device refuses", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateChunk" && request["offset"] === FIRMWARE_CHUNK_BYTES
          ? {
              reply: JSON.stringify({
                id: request.id,
                error: { code: "device_error", message: "Writing the update failed" },
              }),
            }
          : device!.defaultReply(request);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.deepInclude(connection.updateStatus, {
        received: FIRMWARE_CHUNK_BYTES,
        message: "Writing the update failed",
      });
      assert.equal(device.requests.filter((r) => r.op === "updateChunk").length, 2);
      assert.isFalse(device.requests.some((r) => r.op === "updateEnd"));
    });

    it("fails when the device acknowledges the wrong byte count", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateChunk"
          ? { reply: JSON.stringify({ id: request.id, result: { received: 1 } }) }
          : device!.defaultReply(request);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.equal(connection.updateStatus.message, "the device reported 1 bytes after 2048");
    });

    it("fails when the connection drops during the upload", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateChunk" && request["offset"] === FIRMWARE_CHUNK_BYTES
          ? { close: true }
          : device!.defaultReply(request);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.equal(connection.updateStatus.received, FIRMWARE_CHUNK_BYTES);
    });

    it("refuses a second update while one is running, without asking the device", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateChunk" ? { silent: true } : device!.defaultReply(request);
      const { connection } = connect({ timing: { ...FAST_TIMING, requestTimeoutMs: 2000 } });
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      const error = await rejectionOf(connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6"));
      assert.equal(error.code, "busy");
      assert.equal(device.requests.filter((r) => r.op === "updateBegin").length, 1);
    });

    it("passes on a busy reply to updateBegin and leaves the status alone", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.update = { size: 1, sha256: "ab".repeat(32), chunks: [], received: 0 };
      const { connection } = connect();

      const error = await rejectionOf(connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6"));
      assert.equal(error.code, "busy");
      assert.equal(error.message, "An update is already in progress");
      assert.equal(connection.updateStatus.state, "idle");
      assert.isFalse(device.requests.some((r) => r.op === "updateChunk"));
    });

    it("refuses to start an update without a connection", async function () {
      device = await FakeDevice.startAsync(OTHER_KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "handshakeFailed");

      const error = await rejectionOf(connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6"));
      assert.equal(error.code, "not_connected");
      assert.equal(connection.updateStatus.state, "idle");
    });

    /** A device that installs the image at `updateEnd` and restarts on `version` without replying. */
    function restartOnEnd(target: FakeDevice, version: string) {
      target.handle = (request) => {
        if (request.op !== "updateEnd") {
          return target.defaultReply(request);
        }
        target.defaultReply(request);
        target.version = version;
        return { close: true };
      };
    }

    it("marks an update succeeded when the device restarts on the new version before replying to updateEnd", async function () {
      device = await FakeDevice.startAsync(KEY);
      restartOnEnd(device, "v0.0.6");
      const { connection, logger } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "succeeded");
      assert.deepInclude(connection.updateStatus, {
        version: "v0.0.6",
        received: IMAGE.length,
        size: IMAGE.length,
        message: "The device restarted on v0.0.6",
      });
      assert.deepEqual(device.installed, IMAGE);
      assert.isFalse(logger.warn.calledWithMatch("ESP32 firmware update failed"));
    });

    it("marks an update failed when the device restarts on another version", async function () {
      device = await FakeDevice.startAsync(KEY);
      restartOnEnd(device, "v0.0.5");
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.equal(
        connection.updateStatus.message,
        "The device restarted on v0.0.5 instead of v0.0.6",
      );
    });

    it("waits for the restart, then fails when the device does not come back", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateEnd" ? { silent: true } : device!.defaultReply(request);
      const { connection } = connect({ timing: { ...FAST_TIMING, updateRestartTimeoutMs: 300 } });
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(
        () => connection.updateStatus.message === "Waiting for the device to restart",
      );
      assert.equal(connection.updateStatus.state, "updating");
      await waitForAsync(() => connection.updateStatus.state === "failed");
      assert.equal(connection.updateStatus.message, "The device did not reconnect within 0.3 s");
    });

    it("stops waiting for the restart once disposed", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) =>
        request.op === "updateEnd" ? { silent: true } : device!.defaultReply(request);
      const { connection, logger } = connect({
        timing: { ...FAST_TIMING, updateRestartTimeoutMs: 200 },
      });
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");
      await waitForAsync(
        () => connection.updateStatus.message === "Waiting for the device to restart",
      );

      await connection[Symbol.asyncDispose]();
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(connection.updateStatus.state, "updating");
      assert.isFalse(logger.warn.calledWithMatch("ESP32 firmware update failed"));
    });

    it("can start again after a failed update", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");
      await connection.startUpdateAsync(IMAGE, { ...EXPECTED, sha256: "ab".repeat(32) }, "v0.0.6");
      await waitForAsync(() => connection.updateStatus.state === "failed");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");
      await waitForAsync(() => connection.updateStatus.state === "succeeded");
      assert.deepEqual(device.installed, IMAGE);
    });
  });

  describe("telemetry", function () {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      await telemetry.unregisterAsync();
    });

    function inRequestSpanAsync<T>(fn: () => Promise<T>): Promise<T> {
      return trace.getTracer("test").startActiveSpan("request", async (span) => {
        try {
          return await fn();
        } finally {
          span.end();
        }
      });
    }

    async function getRequestSpanAsync() {
      return (await telemetry.getFinishedSpansAsync("request"))[0]!;
    }

    it("records a request made inside a span as a client span under it", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();

      await inRequestSpanAsync(() => connection.requestAsync("ping", {}));

      const [span] = await telemetry.getFinishedSpansAsync(ESP32_REQUEST_SPAN);
      assert.equal(span!.kind, SpanKind.CLIENT);
      assert.equal(
        span!.parentSpanContext?.spanId,
        (await getRequestSpanAsync()).spanContext().spanId,
      );
      assert.deepEqual(span!.attributes, {
        "sproot.subcontroller.id": 3,
        "sproot.esp32.op": "ping",
      });
      assert.equal(span!.status.code, SpanStatusCode.UNSET);
    });

    it("records no span for a request made outside a span, or for the heartbeat", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect({ timing: { ...FAST_TIMING, heartbeatIntervalMs: 20 } });

      await connection.requestAsync("ping", {});
      await waitForAsync(() => device!.requests.filter((r) => r.op === "ping").length >= 3);

      assert.isEmpty(await telemetry.getFinishedSpansAsync(ESP32_REQUEST_SPAN));
    });

    it("marks a failed request's span with the error code", async function () {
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

      await rejectionOf(
        inRequestSpanAsync(() => connection.requestAsync("bme280Read", { address: "0x77" })),
      );

      const [span] = await telemetry.getFinishedSpansAsync(ESP32_REQUEST_SPAN);
      assert.equal(span!.status.code, SpanStatusCode.ERROR);
      assert.equal(span!.status.message, "no BME280 at 0x77");
      assert.equal(span!.attributes["sproot.esp32.error.code"], "not_found");
    });

    it("records the time of each request by op and outcome, with the error code of a failure", async function () {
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

      await connection.requestAsync("ping", {});
      await connection.requestAsync("ping", {});
      await rejectionOf(connection.requestAsync("bme280Read", { address: "0x77" }));

      assert.sameDeepMembers(
        await telemetry.getHistogramCountsAsync(SUBCONTROLLER_REQUEST_DURATION_METRIC),
        [
          {
            "sproot.subcontroller.id": 3,
            "sproot.esp32.op": "ping",
            "sproot.outcome": "success",
            count: 2,
          },
          {
            "sproot.subcontroller.id": 3,
            "sproot.esp32.op": "bme280Read",
            "sproot.outcome": "failure",
            "sproot.esp32.error.code": "not_found",
            count: 1,
          },
        ],
        "hello and the heartbeat are not requests made through requestAsync",
      );
    });

    it("records a request refused without a connection as a not_connected failure", async function () {
      const { connection } = connect({ deviceKey: null });
      await waitForAsync(() => connection.status.state === "notAdopted");

      await rejectionOf(connection.requestAsync("ping", {}));

      assert.deepEqual(
        await telemetry.getHistogramCountsAsync(SUBCONTROLLER_REQUEST_DURATION_METRIC),
        [
          {
            "sproot.subcontroller.id": 3,
            "sproot.esp32.op": "ping",
            "sproot.outcome": "failure",
            "sproot.esp32.error.code": "not_connected",
            count: 1,
          },
        ],
      );
    });

    it("counts each connection attempt whose host name does not resolve", async function () {
      let resolves = 0;
      connect({
        resolveAddress: () => {
          resolves++;
          return null;
        },
      });
      await waitForAsync(() => resolves >= 2);
      const attempts = resolves;

      const failures = await telemetry.getSumValuesAsync(
        SUBCONTROLLER_MDNS_FAILURES_METRIC,
        "sproot.subcontroller.id",
      );

      assert.isAtLeast(failures["3"]!, attempts);
    });

    it("counts no mDNS failure when the host name resolves", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      assert.isEmpty(await telemetry.getDataPointsAsync(SUBCONTROLLER_MDNS_FAILURES_METRIC));
    });

    it("records a firmware update as its own trace, linked to the request that started it", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await inRequestSpanAsync(() => connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6"));
      await waitForAsync(() => connection.updateStatus.state === "succeeded");

      const request = await getRequestSpanAsync();
      const [update] = await telemetry.getFinishedSpansAsync(ESP32_FIRMWARE_UPDATE_SPAN);
      assert.isUndefined(update!.parentSpanContext);
      assert.deepEqual(update!.links[0]!.context, request.spanContext());
      assert.deepEqual(update!.attributes, {
        "sproot.subcontroller.id": 3,
        "sproot.esp32.firmware.version": "v0.0.6",
        "sproot.esp32.firmware.size": IMAGE.length,
        "sproot.esp32.firmware.result": "succeeded",
        "sproot.esp32.firmware.bytes_sent": IMAGE.length,
      });
      const requests = await telemetry.getFinishedSpansAsync(ESP32_REQUEST_SPAN);
      assert.deepEqual(
        requests.map((span) => span.attributes["sproot.esp32.op"]),
        ["updateBegin"],
        "only updateBegin runs inside the request; the chunks record no spans",
      );
    });

    it("marks a failed firmware update's span as failed", async function () {
      device = await FakeDevice.startAsync(KEY);
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await inRequestSpanAsync(() =>
        connection.startUpdateAsync(IMAGE, { ...EXPECTED, sha256: "ab".repeat(32) }, "v0.0.6"),
      );
      await waitForAsync(() => connection.updateStatus.state === "failed");

      const [update] = await telemetry.getFinishedSpansAsync(ESP32_FIRMWARE_UPDATE_SPAN);
      assert.equal(update!.status.code, SpanStatusCode.ERROR);
      assert.equal(update!.attributes["sproot.esp32.firmware.result"], "failed");
    });

    it("ends the firmware update span when the device restarts before replying", async function () {
      device = await FakeDevice.startAsync(KEY);
      device.handle = (request) => {
        if (request.op !== "updateEnd") {
          return device!.defaultReply(request);
        }
        device!.defaultReply(request);
        return { close: true };
      };
      const { connection } = connect();
      await waitForAsync(() => connection.status.state === "connected");

      await connection.startUpdateAsync(IMAGE, EXPECTED, "v0.0.6");

      await waitForAsync(
        () => connection.updateStatus.message === "Waiting for the device to restart",
      );
      const [update] = await telemetry.getFinishedSpansAsync(ESP32_FIRMWARE_UPDATE_SPAN);
      assert.equal(update!.attributes["sproot.esp32.firmware.result"], "awaiting_restart");
      assert.equal(update!.status.code, SpanStatusCode.UNSET);
      assert.isEmpty(update!.links);
    });
  });
});
