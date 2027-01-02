import { describe, expect, it } from "vitest";
import {
  convertFahrenheitToCelsius,
  formatDateForDisplay,
} from "../displayFormats";

describe("formatDateForDisplay", () => {
  it("should format date correctly for AM times", () => {
    const date = new Date("2024-06-15T09:05:00");
    const formatted = formatDateForDisplay(date);
    expect(formatted).toBe("6/15 9:05 am");
  });

  it("should format date correctly for PM times", () => {
    const date = new Date("2024-06-15T15:30:00");
    const formatted = formatDateForDisplay(date);
    expect(formatted).toBe("6/15 3:30 pm");
  });

  it("should handle string input", () => {
    const dateString = "2024-06-15T00:00:00";
    const formatted = formatDateForDisplay(dateString);
    expect(formatted).toBe("6/15 12:00 am");
  });
});

describe("convertFahrenheitToCelsius", () => {
  it("should convert Fahrenheit to Celsius correctly", () => {
    const fahrenheit = 77;
    const expectedCelsius = 25; // (77 - 32) * 5/9
    const result = convertFahrenheitToCelsius(fahrenheit);
    expect(result).toBe(expectedCelsius);
  });

  it("should handle string input", () => {
    const fahrenheit = "32";
    const expectedCelsius = 0; // (32 - 32) * 5/9
    const result = convertFahrenheitToCelsius(fahrenheit);
    expect(result).toBe(expectedCelsius);
  });

  it("should return undefined for undefined input", () => {
    const result = convertFahrenheitToCelsius(undefined);
    expect(result).toBeUndefined();
  });

  it("should return undefined for null input", () => {
    const result = convertFahrenheitToCelsius(null);
    expect(result).toBeUndefined();
  });
});
