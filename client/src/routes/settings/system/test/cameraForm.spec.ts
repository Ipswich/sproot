import { describe, expect, it } from "vitest";
import {
  type CameraValues,
  describeSources,
  newCameraValues,
  toCameraRequest,
  toCameraValues,
  validateCamera,
} from "../camera/cameraForm";

const VALUES = newCameraValues("Greenhouse");
const clock = (value: string) =>
  ({ mode: "clock", value, offsetMinutes: "" }) as const;

describe("validateCamera", () => {
  it("accepts a new camera", () => {
    expect(validateCamera(VALUES)).toEqual([]);
  });

  it.each<[Partial<CameraValues>, RegExp]>([
    [{ name: "  " }, /^Name must/],
    [{ refreshSeconds: "" }, /^Image capture interval/],
    [{ captureUrl: "cam" }, /^Capture URL must be a valid URL/],
    [{ healthUrl: "ftp://cam" }, /^Health URL must use http/],
    [{ captureUrl: "", streamUrl: " " }, /^Provide at least/],
    [{ retentionDays: "" }, /^Image retention days/],
    [{ retentionMegabytes: -1 }, /^Image retention size/],
    [
      { timelapseEnabled: true, captureUrl: "" },
      /^Capture URL is required when timelapse/,
    ],
    [{ timelapseEnabled: true, timelapseMinutes: "" }, /^Timelapse interval/],
    [{ timelapseStart: clock("08:00") }, /must both be set/],
  ])("refuses %j", (changes, message) => {
    const errors = validateCamera({ ...VALUES, ...changes });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(message);
  });

  it("does not need an interval without a timelapse", () => {
    expect(validateCamera({ ...VALUES, timelapseMinutes: "" })).toEqual([]);
  });
});

describe("toCameraRequest", () => {
  it("gives back what was loaded", () => {
    const { id: _id, ...settings } = {
      id: 1,
      ...toCameraRequest(VALUES),
      timelapseEnabled: true,
      timelapseStartTime: "sunrise",
      timelapseStartOffsetSeconds: -900,
      timelapseEndTime: "20:00",
      timelapseEndOffsetSeconds: null,
    };
    expect(toCameraRequest(toCameraValues({ id: 1, ...settings }))).toEqual(
      settings,
    );
  });

  it("trims the text and leaves out what is empty", () => {
    expect(
      toCameraRequest({
        ...VALUES,
        name: " Shed ",
        streamUrl: " http://cam ",
        timelapseMinutes: "",
      }),
    ).toMatchObject({
      name: "Shed",
      streamUrl: "http://cam",
      timelapseInterval: null,
      timelapseStartTime: null,
    });
  });
});

describe("describeSources", () => {
  it("lists the addresses that are filled in", () => {
    expect(describeSources(VALUES)).toBe("Latest capture • Live stream");
    expect(describeSources({ ...VALUES, captureUrl: "", streamUrl: "" })).toBe(
      "No camera source configured",
    );
  });
});
