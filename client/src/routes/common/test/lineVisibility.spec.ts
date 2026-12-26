import { describe, expect, it } from "vitest";
import { isLineShown, setLinesShown, toggleOnlyLine } from "../lineVisibility";

const FAN = { id: 1, name: "Fan" };
const PUMP = { id: 2, name: "Pump" };
const LAMP = { id: 3, name: "Lamp" };
const LINES = [FAN, PUMP, LAMP];

describe("isLineShown", () => {
  it("knows lines hidden by id and by name", () => {
    expect(isLineShown(FAN, ["1"])).toBe(false);
    expect(isLineShown(FAN, ["Fan"])).toBe(false);
    expect(isLineShown(FAN, ["2", "Pump"])).toBe(true);
  });

  it("does not take the id of another line for a name", () => {
    expect(isLineShown({ id: 1, name: "2" }, ["2"])).toBe(true);
  });
});

describe("setLinesShown", () => {
  it("hides lines once, and leaves the others as they are", () => {
    expect(setLinesShown(["3", "Fan"], [FAN, PUMP], false)).toEqual([
      "3",
      "1",
      "2",
    ]);
  });

  it("shows lines hidden by id or by name", () => {
    expect(setLinesShown(["Fan", "2", "3"], [FAN, PUMP], true)).toEqual(["3"]);
  });
});

describe("toggleOnlyLine", () => {
  it("leaves only the line, even when it was hidden", () => {
    expect(toggleOnlyLine(["1"], LINES, FAN)).toEqual(["2", "3"]);
  });

  it("shows every line when it is already the only one", () => {
    expect(toggleOnlyLine(["2", "Lamp"], LINES, FAN)).toEqual([]);
  });

  it("moves on from another only line", () => {
    expect(toggleOnlyLine(["2", "3"], LINES, PUMP)).toEqual(["1", "3"]);
  });
});
