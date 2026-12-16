import {
  ADS1115_GAINS,
  DeviceEvent,
  ERROR_CODES,
  EVENTS,
  FIRMWARE_CHUNK_BYTES,
  MAX_MESSAGE_ID,
  Op,
  OPS,
  PROTOCOL_VERSION,
  ProtocolError,
  Reply,
  Request,
  SERIAL_COMMANDS,
  SERIAL_LINE_PREFIX,
  SerialCommand,
  SerialCommandName,
  SerialReply,
} from "./Protocol";

/**
 * Why a message was rejected. For requests and serial commands, the first four are also the error code the
 * device replies with.
 */
export type ValidationFailureReason =
  | "malformed"
  | "unsupported_version"
  | "unknown_op"
  | "invalid_params"
  | "unexpected_reply"
  | "invalid_result"
  | "invalid_error"
  | "unknown_event"
  | "invalid_event";

export type Validated<T> =
  | { valid: true; value: T }
  | {
      valid: false;
      reason: ValidationFailureReason;
      message: string;
      /** The message's id when it could be read, so a rejection can be answered. */
      id: number | null;
    };

/** A `rejection` is an error reply with a null id: the device could not read the id of a message it rejected. */
export type DeviceMessage =
  | { kind: "reply"; op: Op; reply: Reply }
  | { kind: "event"; event: DeviceEvent }
  | { kind: "rejection"; error: ProtocolError };

export const SERIAL_MAX_LINE_BYTES = 512;
/** The size of an app slot in the `min_spiffs.csv` partition table. */
export const MAX_FIRMWARE_BYTES = 0x1e0000;

type JsonObject = Record<string, unknown>;

class Rejection extends Error {
  constructor(
    readonly reason: ValidationFailureReason,
    message: string,
  ) {
    super(message);
  }
}

function reject(reason: ValidationFailureReason, message: string): never {
  throw new Rejection(reason, message);
}

function attempt<T>(id: number | null, check: () => T): Validated<T> {
  try {
    return { valid: true, value: check() };
  } catch (e) {
    if (e instanceof Rejection) {
      return { valid: false, reason: e.reason, message: e.message, id };
    }
    throw e;
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isPositiveInteger(value: unknown): value is number {
  return isInteger(value, 1, Number.MAX_SAFE_INTEGER);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

function isHex(value: unknown, length: number): value is string {
  return typeof value === "string" && new RegExp(`^[0-9a-fA-F]{${length}}$`).test(value);
}

/** Matches the firmware's I2C address parsing: optional "0x", then hex digits, within [min, max]. */
export function isI2cAddress(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string" || !/^(0[xX])?[0-9a-fA-F]+$/.test(value)) {
    return false;
  }
  const address = parseInt(value.replace(/^0[xX]/, ""), 16);
  return address >= min && address <= max;
}

/** A DS18B20 ROM code: 16 hex characters with the family code 0x28 first. */
export function isDs18b20Address(value: unknown): value is string {
  return isHex(value, 16) && value.startsWith("28");
}

function isMessageId(value: unknown): value is number {
  return isInteger(value, 0, MAX_MESSAGE_ID);
}

function parseJsonObject(text: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    reject("malformed", "not valid JSON");
  }
  if (!isObject(value)) {
    reject("malformed", "not a JSON object");
  }
  return value;
}

function readId(message: JsonObject): number | null {
  return isMessageId(message["id"]) ? message["id"] : null;
}

function requireId(message: JsonObject): number {
  const id = readId(message);
  if (id === null) {
    reject("malformed", `id must be an integer from 0 to ${MAX_MESSAGE_ID}`);
  }
  return id;
}

function requireParam(condition: boolean, message: string): void {
  if (!condition) {
    reject("invalid_params", message);
  }
}

function checkOpParams(op: Op, m: JsonObject): void {
  switch (op) {
    case "hello":
    case "ping":
    case "ds18b20Addresses":
    case "pca9685FailsafeClear":
      return;
    case "ds18b20Read":
      requireParam(
        isDs18b20Address(m["address"]),
        "address must be a DS18B20 ROM code: 16 hex characters starting with 28",
      );
      return;
    case "bme280Read":
      requireParam(isI2cAddress(m["address"], 0x76, 0x77), "address must be 0x76 or 0x77");
      return;
    case "ads1115Read":
      requireParam(isI2cAddress(m["address"], 0x48, 0x4b), "address must be 0x48 to 0x4B");
      requireParam(isInteger(m["pin"], 0, 3), "pin must be an integer from 0 to 3");
      requireParam(
        m["gain"] === undefined || (ADS1115_GAINS as readonly unknown[]).includes(m["gain"]),
        `gain must be one of ${ADS1115_GAINS.join(", ")}`,
      );
      return;
    case "pca9685Write":
      requireParam(isI2cAddress(m["address"], 0x40, 0x7f), "address must be 0x40 to 0x7F");
      requireParam(isInteger(m["pin"], 0, 15), "pin must be an integer from 0 to 15");
      requireParam(isInteger(m["value"], 0, 100), "value must be an integer from 0 to 100");
      return;
    case "pca9685Failsafe":
      requireParam(isI2cAddress(m["address"], 0x40, 0x7f), "address must be 0x40 to 0x7F");
      requireParam(isInteger(m["pin"], 0, 15), "pin must be an integer from 0 to 15");
      requireParam(
        m["value"] === null || isInteger(m["value"], 0, 100),
        "value must be null or an integer from 0 to 100",
      );
      return;
    case "updateBegin":
      requireParam(
        isInteger(m["size"], 1, MAX_FIRMWARE_BYTES),
        `size must be an integer from 1 to ${MAX_FIRMWARE_BYTES}`,
      );
      requireParam(isHex(m["sha256"], 64), "sha256 must be 64 hex characters");
      return;
    case "updateChunk":
      requireParam(
        isInteger(m["offset"], 0, MAX_FIRMWARE_BYTES - 1),
        `offset must be an integer from 0 to ${MAX_FIRMWARE_BYTES - 1}`,
      );
      requireParam(
        isChunkData(m["data"]),
        `data must be base64 of 1 to ${FIRMWARE_CHUNK_BYTES} bytes`,
      );
      return;
    case "updateEnd":
      return;
  }
}

/** Padded base64 of 1 to FIRMWARE_CHUNK_BYTES bytes. */
function isChunkData(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  ) {
    return false;
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return (value.length / 4) * 3 - padding <= FIRMWARE_CHUNK_BYTES;
}

/** Checks a request from Sproot, as the device does. Unknown extra fields are ignored. */
export function validateRequest(value: unknown): Validated<Request> {
  if (!isObject(value)) {
    return attempt(null, () => reject("malformed", "not a JSON object"));
  }
  const id = readId(value);
  return attempt(id, () => {
    requireId(value);
    const op = value["op"];
    if (typeof op !== "string") {
      reject("malformed", "op must be a string");
    }
    if (!(OPS as readonly string[]).includes(op)) {
      reject("unknown_op", `unknown op: ${op}`);
    }
    checkOpParams(op as Op, value);
    return value as unknown as Request;
  });
}

export function parseRequest(text: string): Validated<Request> {
  const parsed = attempt(null, () => parseJsonObject(text));
  return parsed.valid ? validateRequest(parsed.value) : parsed;
}

function checkResult(op: Op, r: unknown): void {
  const ensure = (condition: boolean, message: string) => {
    if (!condition) {
      reject("invalid_result", `${op} result: ${message}`);
    }
  };
  ensure(isObject(r), "must be an object");
  const result = r as JsonObject;
  switch (op) {
    case "hello":
      ensure(isNonEmptyString(result["version"]), "version must be a non-empty string");
      ensure(isPositiveInteger(result["protocol"]), "protocol must be a positive integer");
      ensure(isNonEmptyString(result["hostName"]), "hostName must be a non-empty string");
      return;
    case "ping":
    case "pca9685FailsafeClear":
    case "updateBegin":
    case "updateEnd":
      return;
    case "updateChunk":
      ensure(
        isInteger(result["received"], 1, MAX_FIRMWARE_BYTES),
        `received must be an integer from 1 to ${MAX_FIRMWARE_BYTES}`,
      );
      return;
    case "ds18b20Addresses":
      ensure(
        isRomCodeList(result["addresses"]),
        "addresses must be an array of 16-character hex ROM codes",
      );
      return;
    case "ds18b20Read":
      ensure(isHex(result["address"], 16), "address must be a 16-character hex ROM code");
      ensure(isFiniteNumber(result["temperature"]), "temperature must be a number");
      return;
    case "bme280Read":
      ensure(
        isBme280Readings(result["readings"]),
        "readings must hold numeric temperature, humidity and pressure",
      );
      return;
    case "ads1115Read":
      ensure(
        isAds1115Readings(result["readings"]),
        "readings must hold a 16-bit integer raw and a numeric voltage",
      );
      return;
    case "pca9685Write":
      ensure(isI2cAddress(result["address"], 0x40, 0x7f), "address must be 0x40 to 0x7F");
      ensure(isInteger(result["pin"], 0, 15), "pin must be an integer from 0 to 15");
      ensure(isInteger(result["value"], 0, 100), "value must be an integer from 0 to 100");
      return;
    case "pca9685Failsafe":
      ensure(isI2cAddress(result["address"], 0x40, 0x7f), "address must be 0x40 to 0x7F");
      ensure(isInteger(result["pin"], 0, 15), "pin must be an integer from 0 to 15");
      ensure(isFailsafeValue(result["value"]), "value must be null or an integer from 0 to 100");
      return;
  }
}

function isRomCodeList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((address) => isHex(address, 16));
}

function isBme280Readings(value: unknown): boolean {
  return (
    isObject(value) &&
    isFiniteNumber(value["temperature"]) &&
    isFiniteNumber(value["humidity"]) &&
    isFiniteNumber(value["pressure"])
  );
}

function isAds1115Readings(value: unknown): boolean {
  return (
    isObject(value) && isInteger(value["raw"], -32768, 32767) && isFiniteNumber(value["voltage"])
  );
}

function isFailsafeValue(value: unknown): value is number | null {
  return value === null || isInteger(value, 0, 100);
}

function checkError(error: unknown): ProtocolError {
  if (
    !isObject(error) ||
    !(ERROR_CODES as readonly unknown[]).includes(error["code"]) ||
    typeof error["message"] !== "string"
  ) {
    reject("invalid_error", `error must have a code (${ERROR_CODES.join(", ")}) and a message`);
  }
  return error as unknown as ProtocolError;
}

/** Checks a reply envelope: an id, and exactly one of `result` and `error`. */
function checkReplyEnvelope(message: JsonObject): void {
  const hasResult = "result" in message;
  const hasError = "error" in message;
  if (hasResult === hasError) {
    reject("malformed", "a reply must have exactly one of result and error");
  }
  if (hasError) {
    if (message["id"] !== null) {
      requireId(message);
    }
    checkError(message["error"]);
  } else {
    requireId(message);
  }
}

/** Checks a device's reply to a request for `op`. */
export function validateReply<O extends Op>(op: O, value: unknown): Validated<Reply<O>> {
  if (!isObject(value)) {
    return attempt(null, () => reject("malformed", "not a JSON object"));
  }
  return attempt(readId(value), () => {
    checkReplyEnvelope(value);
    if ("result" in value) {
      checkResult(op, value["result"]);
    }
    return value as unknown as Reply<O>;
  });
}

function checkEvent(m: JsonObject): DeviceEvent {
  const name = m["event"];
  if (typeof name !== "string") {
    reject("malformed", "event must be a string");
  }
  if (!(EVENTS as readonly string[]).includes(name)) {
    reject("unknown_event", `unknown event: ${name}`);
  }
  if (name === "outputsReset" && !isI2cAddress(m["address"], 0x40, 0x7f)) {
    reject("invalid_event", "outputsReset address must be 0x40 to 0x7F");
  }
  return m as unknown as DeviceEvent;
}

export function validateEvent(value: unknown): Validated<DeviceEvent> {
  if (!isObject(value)) {
    return attempt(null, () => reject("malformed", "not a JSON object"));
  }
  return attempt(null, () => checkEvent(value));
}

/**
 * Parses one decrypted message from a device: an event, or a reply to a pending request. `pendingOp` returns the
 * op of the request a reply's id answers, or undefined when no such request is waiting.
 */
export function parseDeviceMessage(
  text: string,
  pendingOp: (id: number) => Op | undefined,
): Validated<DeviceMessage> {
  const parsed = attempt(null, () => parseJsonObject(text));
  if (!parsed.valid) {
    return parsed;
  }
  const message = parsed.value;
  if ("event" in message) {
    const event = validateEvent(message);
    return event.valid ? { valid: true, value: { kind: "event", event: event.value } } : event;
  }
  const id = readId(message);
  return attempt(id, () => {
    checkReplyEnvelope(message);
    if (id === null) {
      return { kind: "rejection", error: message["error"] as ProtocolError };
    }
    const op = pendingOp(id);
    if (op === undefined) {
      reject("unexpected_reply", `no request is waiting for id ${id}`);
    }
    if ("result" in message) {
      checkResult(op, message["result"]);
    }
    return { kind: "reply", op, reply: message as unknown as Reply };
  });
}

export function formatSerialLine(message: SerialCommand | SerialReply): string {
  return `${SERIAL_LINE_PREFIX}${JSON.stringify(message)}`;
}

/** True for a serial line that carries a protocol message rather than log output. */
export function isSerialProtocolLine(line: string): boolean {
  return line.startsWith(SERIAL_LINE_PREFIX);
}

function parseSerialLine(line: string): JsonObject {
  const trimmed = line.replace(/\r?\n$/, "");
  if (!isSerialProtocolLine(trimmed)) {
    reject("malformed", `a serial message must start with "${SERIAL_LINE_PREFIX}"`);
  }
  if (utf8Length(trimmed) > SERIAL_MAX_LINE_BYTES) {
    reject("malformed", `a serial message must be at most ${SERIAL_MAX_LINE_BYTES} bytes`);
  }
  return parseJsonObject(trimmed.slice(SERIAL_LINE_PREFIX.length));
}

function checkSerialVersion(message: JsonObject): void {
  if (!isInteger(message["v"], 0, Number.MAX_SAFE_INTEGER)) {
    reject("malformed", "v must be an integer");
  }
  if (message["v"] !== PROTOCOL_VERSION) {
    reject("unsupported_version", `v must be ${PROTOCOL_VERSION}`);
  }
}

function checkProvisionParams(m: JsonObject): void {
  const { ssid, pass, key, apPassword } = m;
  const keepsWifi = !("ssid" in m) && !("pass" in m);
  if (!keepsWifi) {
    requireParam("ssid" in m && "pass" in m, "ssid and pass must be sent together");
    requireParam(
      typeof ssid === "string" && utf8Length(ssid) >= 1 && utf8Length(ssid) <= 32,
      "ssid must be 1 to 32 bytes",
    );
    requireParam(
      typeof pass === "string" &&
        (pass.length === 0 || (utf8Length(pass) >= 8 && utf8Length(pass) <= 63)),
      "pass must be empty or 8 to 63 bytes",
    );
  }
  requireParam(isHex(key, 64), "key must be 64 hex characters");
  requireParam(
    typeof apPassword === "string" && utf8Length(apPassword) >= 8 && utf8Length(apPassword) <= 63,
    "apPassword must be 8 to 63 bytes",
  );
}

/** Checks a serial command line from the browser, as the device does. */
export function parseSerialCommand(line: string): Validated<SerialCommand> {
  const parsed = attempt(null, () => parseSerialLine(line));
  if (!parsed.valid) {
    return parsed;
  }
  const message = parsed.value;
  return attempt(readId(message), () => {
    requireId(message);
    checkSerialVersion(message);
    const op = message["op"];
    if (typeof op !== "string") {
      reject("malformed", "op must be a string");
    }
    if (!(SERIAL_COMMANDS as readonly string[]).includes(op)) {
      reject("unknown_op", `unknown command: ${op}`);
    }
    if (op === "provision") {
      checkProvisionParams(message);
    }
    return message as unknown as SerialCommand;
  });
}

/** Checks the device's serial reply to `command`. */
export function parseSerialReply<C extends SerialCommandName>(
  command: C,
  line: string,
): Validated<SerialReply<C>> {
  const parsed = attempt(null, () => parseSerialLine(line));
  if (!parsed.valid) {
    return parsed;
  }
  const message = parsed.value;
  return attempt(readId(message), () => {
    checkSerialVersion(message);
    checkReplyEnvelope(message);
    if (command === "identify" && "result" in message) {
      const result = message["result"];
      if (
        !isObject(result) ||
        !isNonEmptyString(result["hostName"]) ||
        !isNonEmptyString(result["version"]) ||
        !isInteger(result["protocol"], 1, Number.MAX_SAFE_INTEGER)
      ) {
        reject("invalid_result", "identify result must hold hostName, version and protocol");
      }
      const ssid = result["ssid"];
      if (ssid !== undefined && (typeof ssid !== "string" || utf8Length(ssid) > 32)) {
        reject("invalid_result", "identify ssid must be a string of at most 32 bytes");
      }
    } else if ("result" in message && !isObject(message["result"])) {
      reject("invalid_result", `${command} result must be an object`);
    }
    return message as unknown as SerialReply<C>;
  });
}
