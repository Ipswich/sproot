import { describe, expect, it } from "vitest";
import { sameHostName, wifiDetailsError } from "../runSetup";

describe("wifiDetailsError", () => {
  it.each([
    ["a", ""],
    ["a".repeat(32), "p".repeat(8)],
    ["greenhouse", "p".repeat(63)],
  ])("accepts the network %j with password %j", (ssid, password) => {
    expect(wifiDetailsError(ssid, password)).toBeNull();
  });

  it.each(["", "a".repeat(33), "é".repeat(17)])(
    "rejects the network name %j",
    (ssid) => {
      expect(wifiDetailsError(ssid, "")).toMatch(/network name/);
    },
  );

  it.each(["p".repeat(7), "p".repeat(64)])(
    "rejects the password %j",
    (password) => {
      expect(wifiDetailsError("greenhouse", password)).toMatch(/password/);
    },
  );
});

describe("sameHostName", () => {
  it("ignores case and the .local suffix", () => {
    expect(sameHostName("Sproot-1A2B.local", "sproot-1a2b")).toBe(true);
  });

  it("tells different devices apart", () => {
    expect(sameHostName("sproot-1a2b", "sproot-1a2c")).toBe(false);
  });
});
