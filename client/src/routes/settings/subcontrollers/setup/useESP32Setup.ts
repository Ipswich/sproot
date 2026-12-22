import type { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  CONNECTION_STATUS_KEY,
  HOTSPOT_PASSWORD_KEY,
  subcontrollersQuery,
} from "../../../../requests/subcontrollers";
import {
  type DeviceIdentity,
  resetDeviceAsync,
  runSetupAsync,
  SetupCancelled,
  type SetupError,
  type SetupOptions,
  type SetupResult,
  type SetupStep,
  toSetupError,
  type WifiDetails,
} from "../esp32/runSetup";
import type { WebSerialPort } from "../esp32/SerialLink";

export type SetupPhase =
  | { kind: "form" }
  | { kind: "running"; action: "setup" | "reset" }
  | { kind: "succeeded"; result: SetupResult }
  | { kind: "reset" }
  | { kind: "failed"; action: "setup" | "reset"; error: SetupError };

export interface LogLine {
  time: string;
  text: string;
}

export interface SetupProgress {
  step: SetupStep | null;
  /** Whether this setup flashes the firmware. */
  flash: boolean;
  notice: string | null;
  flashProgress: number;
  identity: DeviceIdentity | null;
  connectionStatus: ConnectionStatus | undefined;
}

const NO_PROGRESS: SetupProgress = {
  step: null,
  flash: false,
  notice: null,
  flashProgress: 0,
  identity: null,
  connectionStatus: undefined,
};

const MAX_LOG_LINES = 500;

/** Runs the setup or reset of a device and keeps track of how far it is. */
export function useESP32Setup() {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<SetupPhase>({ kind: "form" });
  const [progress, setProgress] = useState(NO_PROGRESS);
  const [log, setLog] = useState<LogLine[]>([]);
  const [wifiPrompt, setWifiPrompt] = useState<{
    identity: DeviceIdentity;
    answer: (wifi: WifiDetails) => void;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const report = (changes: Partial<SetupProgress>) =>
    setProgress((current) => ({ ...current, ...changes }));
  const appendLog = (text: string) =>
    setLog((lines) => [
      ...lines.slice(-(MAX_LOG_LINES - 1)),
      { time: new Date().toLocaleTimeString(), text },
    ]);

  /** Pauses setup until the user enters Wi-Fi credentials for a device that has none saved. */
  function askForWifiAsync(
    identity: DeviceIdentity,
    signal: AbortSignal,
  ): Promise<WifiDetails> {
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        setWifiPrompt(null);
        reject(new SetupCancelled());
      };
      signal.addEventListener("abort", onAbort, { once: true });
      setWifiPrompt({
        identity,
        answer: (wifi) => {
          signal.removeEventListener("abort", onAbort);
          setWifiPrompt(null);
          resolve(wifi);
        },
      });
    });
  }

  function begin(action: "setup" | "reset", flash: boolean) {
    setProgress({ ...NO_PROGRESS, flash });
    setLog([]);
    setPhase({ kind: "running", action });
  }

  /** Returns whether the device was set up. */
  async function startSetupAsync(
    options: Pick<
      SetupOptions,
      "port" | "flash" | "eraseAll" | "wifi" | "name" | "expectedHostName"
    >,
  ): Promise<boolean> {
    const abort = new AbortController();
    abortRef.current = abort;
    begin("setup", options.flash);
    try {
      const result = await runSetupAsync({
        ...options,
        askForWifi: (identity) => askForWifiAsync(identity, abort.signal),
        signal: abort.signal,
        onStep: (step) => report({ step }),
        onNotice: (notice) => report({ notice }),
        onLog: appendLog,
        onFlashProgress: (flashProgress) => report({ flashProgress }),
        onIdentity: (identity) => report({ identity }),
        onConnectionStatus: (connectionStatus) => report({ connectionStatus }),
      });
      setPhase({ kind: "succeeded", result });
      return true;
    } catch (error) {
      setPhase(
        error instanceof SetupCancelled
          ? { kind: "form" }
          : { kind: "failed", action: "setup", error: toSetupError(error) },
      );
      return false;
    } finally {
      abortRef.current = null;
      report({ notice: null });
      for (const queryKey of [
        subcontrollersQuery.queryKey,
        [CONNECTION_STATUS_KEY],
        [HOTSPOT_PASSWORD_KEY],
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }
  }

  async function startResetAsync(port: WebSerialPort) {
    begin("reset", false);
    try {
      await resetDeviceAsync(port, appendLog);
      setPhase({ kind: "reset" });
    } catch (error) {
      setPhase({
        kind: "failed",
        action: "reset",
        error: toSetupError(error),
      });
    }
  }

  return {
    phase,
    progress,
    log,
    wifiPrompt,
    startSetupAsync,
    startResetAsync,
    cancel: () => abortRef.current?.abort(),
    backToForm: () => setPhase({ kind: "form" }),
  };
}
