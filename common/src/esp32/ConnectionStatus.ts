/**
 * The state of Sproot's connection to one ESP32 subcontroller.
 *
 * - `connecting`: opening the WebSocket or running the handshake
 * - `connected`: the handshake succeeded and the device answers
 * - `unreachable`: the host name does not resolve, or the device does not answer
 * - `handshakeFailed`: the device refused the handshake: a wrong key, or a device with no key
 * - `oldFirmware`: the device answers `GET /ping`, so it runs firmware from before the encrypted connection and
 *   needs a USB reflash
 * - `notAdopted`: Sproot has no key for the device; set it up over USB
 */
export const CONNECTION_STATES = [
  "connecting",
  "connected",
  "unreachable",
  "handshakeFailed",
  "oldFirmware",
  "notAdopted",
] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

export interface ConnectionStatus {
  state: ConnectionState;
  /** Why the connection is in this state, such as the device's close reason. */
  detail?: string;
  /** The firmware version from the device's `hello` reply, once connected. */
  version?: string;
  /** When the connection entered this state, as an ISO 8601 time. */
  since: string;
}
