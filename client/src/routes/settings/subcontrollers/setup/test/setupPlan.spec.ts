import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { describe, expect, it } from "vitest";
import { type DeviceIdentity, SetupError } from "../../esp32/runSetup";
import type { WebSerialPort } from "../../esp32/SerialLink";
import { planSetup, type SetupChoices } from "../setupPlan";

const port = {} as WebSerialPort;
const CHOICES: SetupChoices = {
  wifiMode: "keep",
  name: "",
  flash: false,
  eraseAll: false,
};
const read = (identity: Partial<DeviceIdentity> = {}) => ({
  kind: "read" as const,
  port,
  identity: {
    hostName: "sproot-a.local",
    version: "1.0.0",
    protocol: PROTOCOL_VERSION,
    ssid: "Barn",
    ...identity,
  },
});
const plan = (
  deviceRead: Parameters<typeof planSetup>[0],
  choices: Partial<SetupChoices> = {},
) => planSetup(deviceRead, { ...CHOICES, ...choices }, "1.1.0", undefined);

describe("planSetup", () => {
  it("allows nothing before a device is read", () => {
    expect(plan({ kind: "idle" })).toMatchObject({
      port: null,
      needsFlash: false,
      canReset: false,
    });
  });

  it("follows the choices for a device that could be updated", () => {
    expect(plan(read())).toMatchObject({ flash: false, entersWifi: false });
    expect(plan(read(), { flash: true, wifiMode: "new" })).toMatchObject({
      flash: true,
      entersWifi: true,
    });
  });

  it("must flash a board that never answered or speaks another protocol", () => {
    const failed = {
      kind: "failed" as const,
      port,
      error: new SetupError("identify", "No answer"),
    };
    expect(plan(failed)).toMatchObject({ flash: true, canReset: false });
    expect(plan(read({ protocol: PROTOCOL_VERSION + 1 }))).toMatchObject({
      flash: true,
      canReset: true,
    });
  });

  it("does not flash the version a device already runs, except for a factory reset", () => {
    const current = read({ version: "1.1.0" });
    expect(plan(current, { flash: true })).toMatchObject({
      isUpToDate: true,
      flash: false,
    });
    expect(plan(current, { eraseAll: true })).toMatchObject({
      flash: true,
      entersWifi: true,
    });
  });

  it("asks for Wi-Fi only when the device says it has none", () => {
    expect(plan(read({ ssid: "" }))).toMatchObject({
      entersWifi: true,
      canReset: false,
    });
    const { ssid: _, ...identity } = read().identity;
    expect(plan({ kind: "read", port, identity })).toMatchObject({
      entersWifi: false,
      canReset: true,
    });
  });
});
