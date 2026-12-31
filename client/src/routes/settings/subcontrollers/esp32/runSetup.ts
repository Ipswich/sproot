import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import type { ESP32ConnectionStatus } from "@sproot/common/api/v2/Schemas";
import { ApiError } from "../../../../requests/api";
import {
  adoptESP32Async,
  confirmESP32ProvisionedAsync,
  getSubcontrollerConnectionStatusAsync,
} from "../../../../requests/subcontrollers";
import { SerialLink, WebSerialPort } from "./SerialLink";

export const SETUP_STEPS = [
  "flash",
  "identify",
  "adopt",
  "provision",
  "connect",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const SETUP_STEP_LABELS: Record<SetupStep, string> = {
  flash: "Flash the firmware",
  identify: "Identify the device",
  adopt: "Adopt it in Sproot",
  provision: "Send the key and Wi-Fi credentials",
  connect: "Wait for the device to connect",
};

const IDENTIFY_ATTEMPT_MS = 2000;
/**
 * Opening the port restarts the board, and a device with saved Wi-Fi credentials reads serial only after it joins or
 * gives up, which takes up to a minute.
 */
const IDENTIFY_TOTAL_MS = 75000;
const IDENTIFY_SLOW_NOTICE_MS = 10000;
const PROVISION_TIMEOUT_MS = 5000;
const CONNECT_POLL_MS = 2000;
/** Covers the device restarting and joining Wi-Fi, mDNS discovery, and Sproot's reconnect backoff of up to 30 s. */
const CONNECT_TOTAL_MS = 120000;

export class SetupError extends Error {
  readonly step: SetupStep | "port";
  readonly hint: string | undefined;

  constructor(step: SetupStep | "port", message: string, hint?: string) {
    super(message);
    this.name = "SetupError";
    this.step = step;
    this.hint = hint;
  }
}

/** Wraps anything that is not a `SetupError` as a problem with the port. */
export function toSetupError(error: unknown): SetupError {
  return error instanceof SetupError
    ? error
    : new SetupError("port", (error as Error).message);
}

export class SetupCancelled extends Error {
  constructor() {
    super("Setup cancelled");
    this.name = "SetupCancelled";
  }
}

export interface DeviceIdentity {
  hostName: string;
  version: string;
  protocol: number;
  /** The saved Wi-Fi network name; empty or absent when none is saved or the firmware does not report it. */
  ssid?: string;
}

export interface WifiDetails {
  ssid: string;
  password: string;
}

/** `keep` uses the device's saved Wi-Fi credentials, and asks for new ones only when it has none. */
export type WifiChoice = { keep: true } | ({ keep: false } & WifiDetails);

export interface SetupOptions {
  port: WebSerialPort;
  flash: boolean;
  eraseAll: boolean;
  wifi: WifiChoice;
  /** Asks the user for Wi-Fi credentials when `wifi` keeps the saved ones but the device has none. */
  askForWifi: (identity: DeviceIdentity) => Promise<WifiDetails>;
  /** The name for a device Sproot has not seen before. */
  name?: string;
  /** Set when setting up a known subcontroller, so a different board is refused. */
  expectedHostName?: string;
  signal: AbortSignal;
  onStep: (step: SetupStep) => void;
  onNotice: (notice: string | null) => void;
  onLog: (line: string) => void;
  onFlashProgress: (percent: number) => void;
  onIdentity: (identity: DeviceIdentity) => void;
  onConnectionStatus: (status: ESP32ConnectionStatus | undefined) => void;
}

export interface SetupResult {
  id: number;
  hostName: string;
  apPassword: string;
}

/** Flashes (if asked), identifies, adopts and provisions a device over USB, then waits for Sproot to connect to it. */
export async function runSetupAsync(
  options: SetupOptions,
): Promise<SetupResult> {
  const { port, signal } = options;

  if (options.flash) {
    options.onStep("flash");
    try {
      const { flashFirmwareAsync } = await import("./flashFirmware");
      await flashFirmwareAsync(port, {
        eraseAll: options.eraseAll,
        onProgress: options.onFlashProgress,
        onLog: options.onLog,
      });
    } catch (error) {
      throw flashError(error);
    }
    throwIfAborted(signal);
  }

  options.onStep("identify");
  const link = await openLinkAsync(port, options.onLog);
  try {
    const identity = await identifyAsync(link, options);
    options.onIdentity(identity);
    checkIdentity(identity, options.expectedHostName);
    const wifi = await resolveWifiAsync(identity, options);
    throwIfAborted(signal);

    options.onStep("adopt");
    const adoption = await adoptAsync(identity, options.name);
    throwIfAborted(signal);

    options.onStep("provision");
    options.onLog(
      wifi
        ? "Sending provision with new Wi-Fi credentials (the key and passwords are hidden)"
        : "Sending provision, keeping the saved Wi-Fi credentials (the key and password are hidden)",
    );
    const outcome = await link.sendAsync(
      "provision",
      {
        ...(wifi ? { ssid: wifi.ssid, pass: wifi.password } : {}),
        key: adoption.key,
        apPassword: adoption.apPassword,
      },
      PROVISION_TIMEOUT_MS,
    );
    if (outcome.kind === "timeout") {
      throw new SetupError(
        "provision",
        "The device did not answer the provision command.",
        "Unplug the board, plug it back in and try again without flashing.",
      );
    }
    if (outcome.kind === "error") {
      throw new SetupError(
        "provision",
        `The device refused the settings: ${outcome.error.message}.`,
        "Check the Wi-Fi network name and password, then try again without flashing.",
      );
    }
    await confirmProvisionedAsync(
      adoption.id,
      adoption.apPassword,
      options.onLog,
    );

    options.onStep("connect");
    options.onNotice(
      "The device is restarting and joining Wi-Fi. Its log appears below.",
    );
    await waitForConnectionAsync(adoption.id, options);
    return {
      id: adoption.id,
      hostName: identity.hostName,
      apPassword: adoption.apPassword,
    };
  } finally {
    await link.closeAsync();
  }
}

/**
 * Clears the device's saved Wi-Fi credentials, key and hotspot password; the device restarts into
 * its open setup hotspot.
 */
export async function resetDeviceAsync(
  port: WebSerialPort,
  onLog: (line: string) => void,
): Promise<void> {
  const link = await openLinkAsync(port, onLog);
  try {
    onLog("Sending reset to erase the Wi-Fi and key");
    const started = Date.now();
    let outcome = await link.sendAsync("reset", {}, IDENTIFY_ATTEMPT_MS);
    let notified = false;
    while (
      outcome.kind === "timeout" &&
      Date.now() - started < IDENTIFY_TOTAL_MS
    ) {
      if (!notified && Date.now() - started > IDENTIFY_SLOW_NOTICE_MS) {
        onLog(
          "Still waiting for the device. One with saved Wi-Fi credentials can take up to a minute to start answering.",
        );
        notified = true;
      }
      outcome = await link.sendAsync("reset", {}, IDENTIFY_ATTEMPT_MS);
    }
    if (outcome.kind === "timeout") {
      throw new SetupError(
        "port",
        "The device did not answer the erase command.",
        link.sawOutput
          ? "The board is running but did not answer, so it probably has older firmware. Flash it with Factory reset ticked instead."
          : "Nothing came from the board. Check that you chose the ESP32's port.",
      );
    }
    if (outcome.kind === "error") {
      throw new SetupError(
        "port",
        `The device refused to erase its settings: ${outcome.error.message}.`,
      );
    }
  } finally {
    await link.closeAsync();
  }
}

/** Checks a Wi-Fi network name and password against the limits the device enforces, or returns null if they pass. */
export function wifiDetailsError(
  ssid: string,
  password: string,
): string | null {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  if (bytes(ssid) < 1 || bytes(ssid) > 32) {
    return "The network name must be 1 to 32 bytes.";
  }
  if (password.length > 0 && (bytes(password) < 8 || bytes(password) > 63)) {
    return "The password must be 8 to 63 characters, or empty for an open network.";
  }
  return null;
}

/** Compares host names as Sproot stores them, ignoring case and the `.local` suffix. */
export function sameHostName(a: string, b: string): boolean {
  const bare = (hostName: string) =>
    hostName.replace(/\.local$/i, "").toLowerCase();
  return bare(a) === bare(b);
}

/** The Wi-Fi credentials to send, or null to keep the device's saved ones. */
async function resolveWifiAsync(
  identity: DeviceIdentity,
  options: SetupOptions,
): Promise<WifiDetails | null> {
  if (!options.wifi.keep) {
    return { ssid: options.wifi.ssid, password: options.wifi.password };
  }
  if (identity.ssid) {
    return null;
  }
  return options.askForWifi(identity);
}

async function openLinkAsync(
  port: WebSerialPort,
  onLog: (line: string) => void,
): Promise<SerialLink> {
  try {
    return await SerialLink.openAsync(port, onLog);
  } catch (error) {
    throw new SetupError(
      "port",
      `The serial port could not be opened: ${(error as Error).message}`,
      "Close any serial monitor or other tab using the board, then try again.",
    );
  }
}

type IdentifyOptions = Pick<
  SetupOptions,
  "flash" | "signal" | "onNotice" | "onLog"
>;

/** Reads the device's host name, firmware and saved Wi-Fi network over USB without changing anything on it. */
export async function readDeviceAsync(
  port: WebSerialPort,
  options: Omit<IdentifyOptions, "flash">,
): Promise<DeviceIdentity> {
  const link = await openLinkAsync(port, options.onLog);
  try {
    return await identifyAsync(link, { ...options, flash: false });
  } finally {
    options.onNotice(null);
    await link.closeAsync();
  }
}

async function identifyAsync(
  link: SerialLink,
  options: IdentifyOptions,
): Promise<DeviceIdentity> {
  const started = Date.now();
  while (Date.now() - started < IDENTIFY_TOTAL_MS) {
    throwIfAborted(options.signal);
    if (Date.now() - started > IDENTIFY_SLOW_NOTICE_MS) {
      options.onNotice(
        "Still waiting for the device. One with saved Wi-Fi credentials can take up to a minute to start answering.",
      );
    }
    const outcome = await link.sendAsync("identify", {}, IDENTIFY_ATTEMPT_MS);
    if (outcome.kind === "result") {
      options.onNotice(null);
      return outcome.result;
    }
    if (outcome.kind === "error") {
      if (
        outcome.error.code === "unsupported_version" ||
        outcome.error.code === "invalid_result"
      ) {
        throw new SetupError(
          "identify",
          `The device's firmware does not match this Sproot: ${outcome.error.message}.`,
          "Flash the firmware from this Sproot by ticking Flash firmware.",
        );
      }
      options.onLog(`identify failed (${outcome.error.message}); retrying`);
    }
  }
  options.onNotice(null);
  if (link.sawOutput && options.flash) {
    throw new SetupError(
      "identify",
      "The board is running the firmware Sproot just flashed, but never answered.",
      "The firmware this Sproot serves does not support setup over USB. Update Sproot, then try again.",
    );
  }
  if (link.sawOutput) {
    throw new SetupError(
      "identify",
      "The board is running but never answered.",
      "It probably has firmware from before encrypted connections. Tick Flash firmware and try again.",
    );
  }
  throw new SetupError(
    "identify",
    "Nothing came from the board.",
    "Check that you chose the ESP32's port. If the board is new, tick Flash firmware.",
  );
}

function checkIdentity(
  identity: DeviceIdentity,
  expectedHostName: string | undefined,
): void {
  if (identity.protocol !== PROTOCOL_VERSION) {
    throw new SetupError(
      "identify",
      `The device speaks protocol ${identity.protocol}, and this Sproot speaks protocol ${PROTOCOL_VERSION}.`,
      "Flash the firmware from this Sproot by ticking Flash firmware.",
    );
  }
  if (expectedHostName && !sameHostName(identity.hostName, expectedHostName)) {
    throw new SetupError(
      "identify",
      `This board is ${identity.hostName}, not ${expectedHostName.replace(/\.local$/i, "")}.`,
      "Plug in the board you chose, or set this one up with Set up ESP32 on the subcontrollers page.",
    );
  }
}

async function adoptAsync(identity: DeviceIdentity, name: string | undefined) {
  try {
    return await adoptESP32Async({
      hostName: identity.hostName,
      version: identity.version,
      protocol: identity.protocol,
      ...(name ? { name } : {}),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new SetupError(
        "adopt",
        error.message,
        error.statusCode === 409
          ? "Another kind of subcontroller has this host name. Remove it first."
          : undefined,
      );
    }
    throw new SetupError(
      "adopt",
      `Sproot could not be reached: ${(error as Error).message}`,
      "Check your connection to Sproot and try again without flashing.",
    );
  }
}

/**
 * The device uses the new hotspot password from here on, whether or not it joins Wi-Fi. A failure only logs, since
 * Sproot also records the password at the device's first handshake.
 */
async function confirmProvisionedAsync(
  id: number,
  apPassword: string,
  onLog: (line: string) => void,
): Promise<void> {
  try {
    await confirmESP32ProvisionedAsync(id, apPassword);
  } catch (error) {
    onLog(
      `Sproot could not record the new hotspot password (${(error as Error).message}). It records it once the device connects; until then, use the password shown at the end of setup.`,
    );
  }
}

async function waitForConnectionAsync(
  id: number,
  options: SetupOptions,
): Promise<void> {
  const started = Date.now();
  let last: ESP32ConnectionStatus | undefined;
  while (Date.now() - started < CONNECT_TOTAL_MS) {
    throwIfAborted(options.signal);
    try {
      const reply = await getSubcontrollerConnectionStatusAsync(id);
      last = reply.status;
      options.onConnectionStatus(last);
      if (reply.online) {
        options.onNotice(null);
        return;
      }
    } catch {
      // A failed poll is retried until the deadline.
    }
    await delayAsync(CONNECT_POLL_MS, options.signal);
  }
  options.onNotice(null);
  throw new SetupError(
    "connect",
    `The device did not connect to Sproot within ${CONNECT_TOTAL_MS / 1000} seconds${
      last
        ? ` (last status: ${last.state}${last.detail ? `, ${last.detail}` : ""})`
        : ""
    }.`,
    "Check the device log below. If it could not join Wi-Fi, set it up again without flashing and enter new Wi-Fi credentials. Sproot keeps trying, so it may still connect.",
  );
}

function flashError(error: unknown): SetupError {
  const message = (error as Error).message ?? String(error);
  if (/open/i.test(message) && /port/i.test(message)) {
    return new SetupError(
      "flash",
      `The serial port could not be opened: ${message}`,
      "Close any serial monitor or other tab using the board, then try again.",
    );
  }
  return new SetupError(
    "flash",
    `Flashing failed: ${message}`,
    "Check that you chose the ESP32's port. If it still fails, hold the board's BOOT button while flashing starts.",
  );
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new SetupCancelled();
  }
}

function delayAsync(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
