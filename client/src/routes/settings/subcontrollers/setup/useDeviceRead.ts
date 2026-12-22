import { useEffect, useRef, useState } from "react";
import {
  readDeviceAsync,
  SetupCancelled,
  toSetupError,
} from "../esp32/runSetup";
import { getWebSerial, type WebSerialPort } from "../esp32/SerialLink";
import type { DeviceRead } from "./setupPlan";

/** Asks the browser for a port and reads the device on it. Unmounting stops the read. */
export function useDeviceRead() {
  const [deviceRead, setDeviceRead] = useState<DeviceRead>({ kind: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function selectDeviceAsync() {
    let port: WebSerialPort | null = null;
    try {
      port = (await getWebSerial()?.requestPort()) ?? null;
      if (!port) {
        return;
      }
      const abort = new AbortController();
      abortRef.current = abort;
      setDeviceRead({ kind: "reading", notice: null });
      const identity = await readDeviceAsync(port, {
        signal: abort.signal,
        onLog: () => {},
        onNotice: (notice) =>
          setDeviceRead((current) =>
            current.kind === "reading" ? { kind: "reading", notice } : current,
          ),
      });
      setDeviceRead({ kind: "read", port, identity });
    } catch (error) {
      if (error instanceof SetupCancelled) {
        setDeviceRead({ kind: "idle" });
        return;
      }
      const wasPickerClosed =
        port === null && (error as Error).name === "NotFoundError";
      if (wasPickerClosed) {
        return;
      }
      const failure = toSetupError(error);
      setDeviceRead({
        kind: "failed",
        port: failure.step === "port" ? null : port,
        error: failure,
      });
    }
  }

  return {
    deviceRead,
    selectDeviceAsync,
  };
}
