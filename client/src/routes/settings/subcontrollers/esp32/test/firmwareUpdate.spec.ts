import { describe, expect, it } from "vitest";
import { isFirmwareUpdateAvailable } from "../firmwareUpdate";

const manifest = {
  version: "v0.0.7",
  path: "/binary",
  size: 1,
  sha256: "0".repeat(64),
};

describe("isFirmwareUpdateAvailable", () => {
  it.each([
    ["older firmware", { online: true, version: "v0.0.6" }, true],
    ["the published firmware", { online: true, version: "v0.0.7" }, false],
    ["newer firmware", { online: true, version: "v0.0.8" }, false],
    ["an unreadable version", { online: true, version: "dev" }, false],
    ["no known version", { online: true }, false],
    [
      "older firmware but is offline",
      { online: false, version: "v0.0.6" },
      false,
    ],
  ])("for a device with %s", (_, connection, expected) => {
    expect(isFirmwareUpdateAvailable(connection, manifest)).toBe(expected);
  });

  it("is false until the connection and the published version are known", () => {
    expect(isFirmwareUpdateAvailable(undefined, manifest)).toBe(false);
    expect(
      isFirmwareUpdateAvailable({ online: true, version: "v0.0.6" }, undefined),
    ).toBe(false);
  });
});
