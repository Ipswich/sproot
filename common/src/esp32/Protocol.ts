/**
 * The protocol between Sproot and its ESP32 subcontrollers: JSON messages inside Noise transport frames, carried
 * one frame per binary WebSocket message at `ws://<device>/api/ws`, and `@sproot` lines over USB serial.
 */

export const NOISE_PROTOCOL_NAME = "Noise_NNpsk0_25519_AESGCM_SHA256";

export const PROTOCOL_VERSION = 1;

/** Both sides pass this to the Noise handshake, so peers on different protocol versions fail the handshake. */
export const NOISE_PROLOGUE = `sproot/${PROTOCOL_VERSION}`;

export const DEVICE_WEBSOCKET_PATH = "/api/ws";

export const DEVICE_KEY_BYTES = 32;

/** The largest Noise message, ciphertext and tag included. */
export const NOISE_MAX_MESSAGE_BYTES = 65535;

/** Request and reply ids are unsigned 32-bit integers. */
export const MAX_MESSAGE_ID = 0xffffffff;

export const ERROR_CODES = [
  "malformed",
  "unsupported_version",
  "unknown_op",
  "invalid_params",
  "not_found",
  "device_error",
  "busy",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ProtocolError {
  code: ErrorCode;
  message: string;
}

/** Params of an op or command that takes none. Extra fields are ignored rather than rejected. */
export type NoParams = Record<never, never>;

export const ADS1115_GAINS = ["2/3", "1", "2", "4", "8", "16"] as const;
export type Ads1115Gain = (typeof ADS1115_GAINS)[number];

/** Parameters and results for each op. Addresses are hex strings as Sproot stores them, such as "0x76". */
export interface OpDefinitions {
  hello: {
    params: NoParams;
    result: { version: string; protocol: number; hostName: string };
  };
  ping: {
    params: NoParams;
    result: Record<string, never>;
  };
  ds18b20Addresses: {
    params: NoParams;
    result: { addresses: string[] };
  };
  ds18b20Read: {
    params: { address: string };
    result: { address: string; temperature: number };
  };
  bme280Read: {
    params: { address: string };
    result: { readings: { temperature: number; humidity: number; pressure: number } };
  };
  ads1115Read: {
    params: { address: string; pin: number; gain?: Ads1115Gain };
    result: { readings: { raw: number; voltage: number } };
  };
  pca9685Write: {
    params: { address: string; pin: number; value: number };
    result: { address: string; pin: number; value: number };
  };
  /**
   * Sets the value a channel goes to when the device has had no message from Sproot for FAILSAFE_TIMEOUT_MS.
   * A null value leaves the channel as it is. The device keeps the setting across restarts; `reset` clears it.
   */
  pca9685Failsafe: {
    params: { address: string; pin: number; value: number | null };
    result: { address: string; pin: number; value: number | null };
  };
  /**
   * Clears every channel's failsafe value, so each channel holds its value until Sproot sets a failsafe value for it
   * again. Sproot sends it before sending its outputs' failsafe values after each handshake, which drops values for
   * outputs deleted or moved while the device was out of reach.
   */
  pca9685FailsafeClear: {
    params: NoParams;
    result: Record<string, never>;
  };
  /** Starts a firmware update of `size` bytes, checked against `sha256` before the device switches to it. */
  updateBegin: {
    params: { size: number; sha256: string };
    result: Record<string, never>;
  };
  /**
   * The next part of the image, as base64 of at most FIRMWARE_CHUNK_BYTES bytes. `offset` must equal the bytes
   * received so far; the result is the new total.
   */
  updateChunk: {
    params: { offset: number; data: string };
    result: { received: number };
  };
  /** Checks the size and SHA-256. On success the device restarts on the new firmware after replying. */
  updateEnd: {
    params: NoParams;
    result: Record<string, never>;
  };
}

/** The most image bytes one `updateChunk` carries. */
export const FIRMWARE_CHUNK_BYTES = 2048;

export type Op = keyof OpDefinitions;

export const OPS = [
  "hello",
  "ping",
  "ds18b20Addresses",
  "ds18b20Read",
  "bme280Read",
  "ads1115Read",
  "pca9685Write",
  "pca9685Failsafe",
  "pca9685FailsafeClear",
  "updateBegin",
  "updateChunk",
  "updateEnd",
] as const satisfies readonly Op[];

export type OpParams<O extends Op> = OpDefinitions[O]["params"];
export type OpResult<O extends Op> = OpDefinitions[O]["result"];

export type Request<O extends Op = Op> = { [K in O]: { id: number; op: K } & OpParams<K> }[O];

export interface SuccessReply<O extends Op = Op> {
  id: number;
  result: OpResult<O>;
}

/** `id` is null when the device could not read the id of the request it is rejecting. */
export interface ErrorReply {
  id: number | null;
  error: ProtocolError;
}

export type Reply<O extends Op = Op> = SuccessReply<O> | ErrorReply;

/** How long the device goes without a message from Sproot before it sets each channel to its failsafe value. */
export const FAILSAFE_TIMEOUT_MS = 60000;

/** Events the device sends on its own. */
export interface EventDefinitions {
  /** The PCA9685 at `address` lost power or reset, so every channel on it is off until Sproot writes it again. */
  outputsReset: { address: string };
}

export type EventName = keyof EventDefinitions;

export const EVENTS = ["outputsReset"] as const satisfies readonly EventName[];

export type DeviceEvent<E extends EventName = EventName> = {
  [K in E]: { event: K } & EventDefinitions[K];
}[E];

/** Every serial message is one line: this prefix, then the JSON. Lines without it are ordinary log output. */
export const SERIAL_LINE_PREFIX = "@sproot ";

export interface SerialCommandDefinitions {
  /** `ssid` is the saved Wi-Fi network name, empty when none is saved. */
  identify: {
    params: NoParams;
    result: { hostName: string; version: string; protocol: number; ssid?: string };
  };
  /**
   * `key` is the device key as 64 hex characters. An empty `pass` joins an open network. Without `ssid` and `pass`,
   * the device keeps its saved Wi-Fi details.
   */
  provision: {
    params: { ssid?: string; pass?: string; key: string; apPassword: string };
    result: Record<string, never>;
  };
  /** Clears the device's stored settings; the device restarts after replying. */
  reset: {
    params: NoParams;
    result: Record<string, never>;
  };
}

export type SerialCommandName = keyof SerialCommandDefinitions;

export const SERIAL_COMMANDS = [
  "identify",
  "provision",
  "reset",
] as const satisfies readonly SerialCommandName[];

export type SerialCommand<C extends SerialCommandName = SerialCommandName> = {
  [K in C]: { v: number; id: number; op: K } & SerialCommandDefinitions[K]["params"];
}[C];

export type SerialReply<C extends SerialCommandName = SerialCommandName> =
  | { v: number; id: number; result: SerialCommandDefinitions[C]["result"] }
  | { v: number; id: number | null; error: ProtocolError };
