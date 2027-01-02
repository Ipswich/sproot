import { assert } from "chai";
import { convertCelsiusToFahrenheit, formatDecimalReadingForDisplay } from "../DisplayFormats";

describe("DisplayFormats.ts", function () {
  describe("formatDecimalReadingForDisplay", () => {
    it("should format decimal reading to three decimal places", () => {
      const input = "3.1415926535";
      const formatted = formatDecimalReadingForDisplay(input);
      assert.strictEqual(formatted, "3.142");
    });

    it("should handle integer input", () => {
      const input = "42";
      const formatted = formatDecimalReadingForDisplay(input);
      assert.strictEqual(formatted, "42.000");
    });
  });

  describe("convertCelsiusToFahrenheit", () => {
    it("should convert Celsius to Fahrenheit correctly", () => {
      const celsius = 25;
      const expectedFahrenheit = 77; // (25 * 9/5) + 32
      const result = convertCelsiusToFahrenheit(celsius);
      assert.strictEqual(result, expectedFahrenheit);
    });

    it("should handle string input", () => {
      const celsius = "0";
      const expectedFahrenheit = 32; // (0 * 9/5) + 32
      const result = convertCelsiusToFahrenheit(celsius);
      assert.strictEqual(result, expectedFahrenheit);
    });

    it("should return undefined for undefined input", () => {
      const result = convertCelsiusToFahrenheit(undefined);
      assert.strictEqual(result, undefined);
    });

    it("should return undefined for null input", () => {
      const result = convertCelsiusToFahrenheit(null);
      assert.strictEqual(result, undefined);
    });
  });
});
