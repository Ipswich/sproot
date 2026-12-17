import { assert } from "chai";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  NOISE_PROLOGUE,
  NOISE_PROTOCOL_NAME,
  Op,
  OPS,
  PROTOCOL_VERSION,
  SERIAL_LINE_PREFIX,
  SerialCommandName,
} from "../Protocol";
import {
  formatSerialLine,
  isSerialProtocolLine,
  parseDeviceMessage,
  parseRequest,
  parseSerialCommand,
  parseSerialReply,
  Validated,
  validateEvent,
  validateReply,
  validateRequest,
} from "../ProtocolValidation";

const fixturesDir = path.resolve(__dirname, "../../../fixtures/esp32");

interface FixtureCase {
  name: string;
  valid: boolean;
  message?: unknown;
  text?: string;
  reason?: string;
  id?: number | null;
  op?: Op | null;
  command?: SerialCommandName;
}

interface MessageFixtures {
  noiseProtocolName: string;
  protocolVersion: number;
  prologue: string;
  serialLinePrefix: string;
  requests: FixtureCase[];
  replies: FixtureCase[];
  events: FixtureCase[];
  serialCommands: FixtureCase[];
  serialReplies: FixtureCase[];
}

interface NoiseVector {
  protocol_name: string;
  messages: { payload: string; ciphertext: string }[];
}

function readFixture<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(fixturesDir, name), "utf8")) as T;
}

const fixtures = readFixture<MessageFixtures>("protocol-messages.json");

function textOf(c: FixtureCase): string {
  return c.text ?? JSON.stringify(c.message);
}

function checkCase<T>(c: FixtureCase, result: Validated<T>): void {
  if (c.valid) {
    assert.isTrue(result.valid, result.valid ? "" : `${result.reason}: ${result.message}`);
    return;
  }
  assert.isFalse(result.valid, "expected the message to be rejected");
  if (!result.valid) {
    assert.strictEqual(result.reason, c.reason, result.message);
    assert.strictEqual(result.id, c.id ?? null);
  }
}

function forEachCase(cases: FixtureCase[], check: (c: FixtureCase) => void): void {
  for (const c of cases) {
    it(`${c.valid ? "accepts" : `rejects (${c.reason})`}: ${c.name}`, () => check(c));
  }
}

describe("ESP32 protocol", () => {
  describe("fixtures", () => {
    it("match the protocol constants", () => {
      assert.strictEqual(fixtures.noiseProtocolName, NOISE_PROTOCOL_NAME);
      assert.strictEqual(fixtures.protocolVersion, PROTOCOL_VERSION);
      assert.strictEqual(fixtures.prologue, NOISE_PROLOGUE);
      assert.strictEqual(fixtures.serialLinePrefix, SERIAL_LINE_PREFIX);
    });

    it("give each case exactly one of message and text, and a reason when invalid", () => {
      const all = [
        ...fixtures.requests,
        ...fixtures.replies,
        ...fixtures.events,
        ...fixtures.serialCommands,
        ...fixtures.serialReplies,
      ];
      for (const c of all) {
        assert.notStrictEqual("message" in c, "text" in c, c.name);
        assert.strictEqual(c.valid, c.reason === undefined, c.name);
      }
    });

    it("cover every op with a valid request and a valid reply", () => {
      for (const op of OPS) {
        assert.isTrue(
          fixtures.requests.some((c) => c.valid && (c.message as { op?: string }).op === op),
          `no valid ${op} request`,
        );
        assert.isTrue(
          fixtures.replies.some((c) => c.valid && c.op === op && "result" in (c.message as object)),
          `no valid ${op} reply`,
        );
      }
    });

    it("include the Noise test vector for the protocol", () => {
      const vectors = readFixture<NoiseVector[]>("noise-nnpsk0-vectors.json");
      const vector = vectors.find((v) => v.protocol_name === NOISE_PROTOCOL_NAME);
      assert.exists(vector);
      assert.lengthOf(vector!.messages, 6);
    });
  });

  describe("requests", () => {
    forEachCase(fixtures.requests, (c) => checkCase(c, parseRequest(textOf(c))));

    it("validates a parsed request without serializing it", () => {
      assert.isTrue(validateRequest({ id: 1, op: "ping" }).valid);
      assert.deepInclude(validateRequest(null), { valid: false, reason: "malformed" });
    });
  });

  describe("replies", () => {
    forEachCase(fixtures.replies, (c) =>
      checkCase(
        c,
        parseDeviceMessage(textOf(c), () => c.op ?? undefined),
      ),
    );

    it("returns the op of the request a reply answers", () => {
      const result = parseDeviceMessage('{"id":7,"result":{}}', (id) =>
        id === 7 ? "ping" : undefined,
      );
      assert.deepEqual(result, {
        valid: true,
        value: { kind: "reply", op: "ping", reply: { id: 7, result: {} } },
      });
    });

    it("returns a reply with a null id as a rejection", () => {
      const error = { code: "malformed", message: "not valid JSON" } as const;
      const result = parseDeviceMessage(JSON.stringify({ id: null, error }), () => undefined);
      assert.deepEqual(result, { valid: true, value: { kind: "rejection", error } });
    });

    it("validates a parsed reply for a given op", () => {
      assert.isTrue(validateReply("ping", { id: 1, result: {} }).valid);
      assert.deepInclude(validateReply("hello", { id: 1, result: {} }), {
        valid: false,
        reason: "invalid_result",
      });
      assert.deepInclude(validateReply("ping", "pong"), { valid: false, reason: "malformed" });
    });
  });

  describe("events", () => {
    forEachCase(fixtures.events, (c) =>
      checkCase(
        c,
        parseDeviceMessage(textOf(c), () => undefined),
      ),
    );

    it("rejects unknown events and non-objects", () => {
      assert.deepInclude(
        parseDeviceMessage(JSON.stringify({ event: "reading", value: 1 }), () => undefined),
        { valid: false, reason: "unknown_event" },
      );
      assert.deepInclude(validateEvent([]), { valid: false, reason: "malformed" });
    });

    it("accepts an outputsReset event as an event message", () => {
      assert.deepEqual(
        parseDeviceMessage(
          JSON.stringify({ event: "outputsReset", address: "0x41" }),
          () => undefined,
        ),
        {
          valid: true,
          value: { kind: "event", event: { event: "outputsReset", address: "0x41" } },
        },
      );
    });
  });

  describe("serial commands", () => {
    forEachCase(fixtures.serialCommands, (c) => checkCase(c, parseSerialCommand(textOf(c))));

    it("formats a command as one prefixed line that parses back", () => {
      const command = { v: PROTOCOL_VERSION, id: 1, op: "identify" } as const;
      const line = formatSerialLine(command);
      assert.isTrue(isSerialProtocolLine(line));
      assert.notInclude(line, "\n");
      assert.deepEqual(parseSerialCommand(line), { valid: true, value: command });
    });

    it("tells protocol lines from log output", () => {
      assert.isFalse(isSerialProtocolLine("Attempting to connect to Greenhouse..."));
      assert.isTrue(isSerialProtocolLine('@sproot {"v":1}'));
    });
  });

  describe("serial replies", () => {
    forEachCase(fixtures.serialReplies, (c) =>
      checkCase(c, parseSerialReply(c.command ?? "identify", textOf(c))),
    );
  });
});
