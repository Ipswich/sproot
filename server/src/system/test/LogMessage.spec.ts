import { assert } from "chai";
import { formatLogMessage } from "../LogMessage";
import { formatForDebug } from "../../logger";

describe("LogMessage", () => {
  describe("formatLogMessage", () => {
    it("returns the message alone when there is no error or field", () => {
      assert.strictEqual(
        formatLogMessage({ level: "info", message: "Server started", durationMs: 4 }),
        "Server started",
      );
    });

    it("appends the message of an Error", () => {
      assert.strictEqual(
        formatLogMessage({ message: "Failed to read sensor", err: new Error("timeout") }),
        "Failed to read sensor: timeout",
      );
    });

    it("appends the name of an Error without a message", () => {
      assert.strictEqual(
        formatLogMessage({ message: "Failed to read sensor", err: new TypeError() }),
        "Failed to read sensor: TypeError",
      );
    });

    it("appends errors that are strings, numbers or objects with a message", () => {
      assert.strictEqual(formatLogMessage({ message: "Failed", err: "boom" }), "Failed: boom");
      assert.strictEqual(formatLogMessage({ message: "Failed", err: 42 }), "Failed: 42");
      assert.strictEqual(
        formatLogMessage({ message: "Failed", err: { code: "E1", message: "refused" } }),
        "Failed: refused",
      );
      assert.strictEqual(
        formatLogMessage({ message: "Failed", err: { code: "E1" } }),
        'Failed: {"code":"E1"}',
      );
    });

    it("ignores a missing error", () => {
      assert.strictEqual(
        formatLogMessage({ message: "Failed", err: undefined, error: null }),
        "Failed",
      );
    });

    it("appends sproot fields in order and leaves other fields out", () => {
      assert.strictEqual(
        formatLogMessage({
          message: "Failed to read sensor",
          err: new Error("timeout"),
          "sproot.sensor.id": 3,
          "sproot.sensor.model": "BME280",
          "sproot.sensor.address": undefined,
          durationMs: 12,
        }),
        "Failed to read sensor: timeout (sproot.sensor.id=3 sproot.sensor.model=BME280)",
      );
    });

    it("quotes string values that contain spaces or quotes, or are empty", () => {
      assert.strictEqual(
        formatLogMessage({
          message: "Failed to get backup file",
          "sproot.backup.file": "my backup.tar.gz",
          "sproot.camera.name": 'say "hi"',
          "sproot.output.name": "",
        }),
        'Failed to get backup file (sproot.backup.file="my backup.tar.gz" sproot.camera.name="say \\"hi\\"" sproot.output.name="")',
      );
    });

    it("writes booleans, null and objects as JSON-like text", () => {
      assert.strictEqual(
        formatLogMessage({
          message: "Skipped",
          "sproot.flag": false,
          "sproot.nothing": null,
          "sproot.ids": [1, 2],
        }),
        "Skipped (sproot.flag=false sproot.nothing=null sproot.ids=[1,2])",
      );
    });

    it("writes circular objects with String", () => {
      const circular: Record<string, unknown> = {};
      circular["self"] = circular;
      assert.strictEqual(
        formatLogMessage({ message: "Skipped", "sproot.value": circular }),
        "Skipped (sproot.value=[object Object])",
      );
    });

    it("handles a missing or non-string message", () => {
      assert.strictEqual(formatLogMessage({ err: new Error("boom") }), ": boom");
      assert.strictEqual(formatLogMessage({ message: 5 }), "5");
    });
  });

  describe("formatForDebug", () => {
    it("includes the error, sproot fields and duration", () => {
      assert.strictEqual(
        formatForDebug({
          level: "error",
          message: "Failed to read sensor",
          timestamp: "now",
          err: new Error("timeout"),
          "sproot.sensor.id": 3,
          durationMs: 12,
        }),
        "[now] error: Failed to read sensor: timeout (sproot.sensor.id=3) (12ms)",
      );
    });
  });
});
