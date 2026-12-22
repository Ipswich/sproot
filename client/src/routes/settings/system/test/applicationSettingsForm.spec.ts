import { describe, expect, it } from "vitest";
import {
  getChangedSettings,
  parseRetention,
  toFormValues,
  validateSettings,
} from "../applicationSettingsForm";

const VALUES = toFormValues({ "sensors.data_retention": "2 weeks" });

describe("parseRetention", () => {
  it.each([
    ["1 day", 1, "days"],
    ["2 weeks", 2, "weeks"],
    [" 3 Months ", 3, "months"],
    ["4years", 4, "years"],
  ])("reads %j", (text, amount, unit) => {
    expect(parseRetention(text)).toEqual({ isForever: false, amount, unit });
  });

  it.each([null, undefined, "", "soon", "1.5 days"])(
    "keeps data forever for %j",
    (text) => {
      expect(parseRetention(text).isForever).toBe(true);
    },
  );
});

describe("getChangedSettings", () => {
  it("is empty when nothing changed", () => {
    expect(getChangedSettings({ ...VALUES }, VALUES)).toEqual({});
  });

  it("holds only the changed settings, with null for empty ones", () => {
    const saved = { ...VALUES, latitude: "40" };
    expect(
      getChangedSettings(
        {
          ...saved,
          sensors: { ...VALUES.sensors, isForever: true },
          latitude: " ",
          logDebug: true,
        },
        saved,
      ),
    ).toEqual({
      "sensors.data_retention": null,
      "system.latitude": null,
      "system.log_debug": true,
    });
  });
});

describe("validateSettings", () => {
  it("accepts the limits and empty coordinates", () => {
    expect(validateSettings(VALUES)).toEqual({});
    expect(
      validateSettings({ ...VALUES, latitude: "-90", longitude: "180" }),
    ).toEqual({});
  });

  it("refuses coordinates that are out of range or not numbers", () => {
    expect(
      validateSettings({ ...VALUES, latitude: "90.1", longitude: "west" }),
    ).toEqual({
      latitude: "Enter a latitude between -90 and 90.",
      longitude: "Enter a longitude between -180 and 180.",
    });
  });

  it("checks a retention period only when it is used", () => {
    const empty = { ...VALUES.sensors, amount: "" as const };
    expect(validateSettings({ ...VALUES, sensors: empty })).toHaveProperty(
      "sensors",
    );
    expect(
      validateSettings({ ...VALUES, sensors: { ...empty, isForever: true } }),
    ).toEqual({});
  });
});
