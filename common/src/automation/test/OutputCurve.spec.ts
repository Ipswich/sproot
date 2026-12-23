import { assert } from "chai";
import {
  CURVE_TRANSITIONS,
  CurveTransition,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  OutputCurve,
  parseOutputCurve,
} from "../OutputCurve";

const at = (hours: number, minutes = 0) => hours * 3600 + minutes * 60;

function curveOf(...points: [time: string, level: number, transition: CurveTransition][]) {
  return {
    input: "timeOfDay",
    points: points.map(([time, level, transition]) => ({ time, level, transition })),
  } satisfies OutputCurve;
}

describe("OutputCurve", () => {
  describe("evaluateOutputCurveAt", () => {
    it("has exactly the level of a point at its time, for every transition", () => {
      for (const transition of CURVE_TRANSITIONS) {
        const curve = curveOf(["06:00", 20, transition], ["12:00", 60, transition]);
        assert.equal(evaluateOutputCurveAt(curve, at(6)), 20, transition);
        assert.equal(evaluateOutputCurveAt(curve, at(12)), 60, transition);
      }
    });

    const halfway: [CurveTransition, number][] = [
      ["step", 0],
      ["linear", 50],
      ["smooth", 50],
      ["easeOut", 71],
      ["easeIn", 29],
    ];
    for (const [transition, expected] of halfway) {
      it(`is at ${expected}% halfway from 0 to 100 with ${transition}`, () => {
        const curve = curveOf(["06:00", 0, transition], ["12:00", 100, "step"]);
        assert.equal(evaluateOutputCurveAt(curve, at(9)), expected);
      });
    }

    it("starts and ends flat with smooth", () => {
      const curve = curveOf(["06:00", 0, "smooth"], ["12:00", 100, "step"]);
      assert.equal(evaluateOutputCurveAt(curve, at(7, 30)), 15);
      assert.equal(evaluateOutputCurveAt(curve, at(10, 30)), 85);
    });

    it("makes a half sine from easeOut up and easeIn down", () => {
      const curve = curveOf(
        ["06:00", 0, "easeOut"],
        ["12:00", 100, "easeIn"],
        ["18:00", 0, "step"],
      );
      for (let minutes = 0; minutes <= 12 * 60; minutes += 10) {
        const expected = Math.round(100 * Math.sin((minutes / (12 * 60)) * Math.PI));
        assert.equal(evaluateOutputCurveAt(curve, at(6, minutes)), expected);
      }
    });

    it("leads from the last point of the day to the first of the next", () => {
      const curve = curveOf(["06:00", 30, "step"], ["18:00", 10, "linear"]);
      assert.equal(evaluateOutputCurveAt(curve, at(21)), 15);
      assert.equal(evaluateOutputCurveAt(curve, at(0)), 20);
      assert.equal(evaluateOutputCurveAt(curve, at(3)), 25);
      assert.equal(evaluateOutputCurveAt(curve, at(12)), 30);
    });

    it("stays within the levels of the points around it", () => {
      for (const transition of CURVE_TRANSITIONS) {
        const curve = curveOf(["06:00", 20, transition], ["18:00", 60, transition]);
        for (let minutes = 0; minutes < 24 * 60; minutes += 7) {
          const level = evaluateOutputCurveAt(curve, at(0, minutes));
          assert.isTrue(Number.isInteger(level) && level >= 20 && level <= 60, transition);
        }
      }
    });

    it("does not need its points in time order", () => {
      const curve = curveOf(["18:00", 10, "linear"], ["06:00", 30, "step"]);
      assert.equal(evaluateOutputCurveAt(curve, at(0)), 20);
    });
  });

  it("follows the local time of a date", () => {
    const curve = curveOf(["06:00", 0, "linear"], ["12:00", 100, "step"]);
    assert.equal(evaluateOutputCurve(curve, new Date(2026, 4, 10, 9, 0)), 50);
  });

  describe("parseOutputCurve", () => {
    it("returns a valid curve with its points in time order and without unknown fields", () => {
      const { curve, errors } = parseOutputCurve({
        input: "timeOfDay",
        extra: true,
        points: [
          { time: "18:00", level: 0, transition: "step", extra: 1 },
          { time: "06:00", level: 100, transition: "easeIn" },
        ],
      });
      assert.deepEqual(errors, []);
      assert.deepEqual(curve, curveOf(["06:00", 100, "easeIn"], ["18:00", 0, "step"]));
    });

    it("rejects anything that is not an object", () => {
      for (const value of [null, undefined, "curve", 5, []]) {
        assert.deepEqual(parseOutputCurve(value).errors, ["Curve must be an object."]);
      }
    });

    it("rejects an unknown input and a wrong number of points", () => {
      const point = { time: "06:00", level: 1, transition: "step" };
      for (const points of [undefined, [], [point], Array(25).fill(point)]) {
        assert.deepEqual(parseOutputCurve({ input: "moon", points }).errors, [
          "Curve input must be: timeOfDay.",
          "Curve must have 2 to 24 points.",
        ]);
      }
    });

    it("names every problem with the points", () => {
      const { curve, errors } = parseOutputCurve({
        input: "timeOfDay",
        points: [
          { time: "24:00", level: 101, transition: "wiggle" },
          { time: "06:00", level: 0.5, transition: "step" },
          { time: "06:00", level: "5", transition: "step" },
          null,
        ],
      });
      assert.isNull(curve);
      assert.deepEqual(errors, [
        "Curve point 1: time must be HH:MM.",
        "Curve point 1: level must be a whole number from 0 to 100.",
        "Curve point 1: transition must be one of: step, linear, smooth, easeOut, easeIn.",
        "Curve point 2: level must be a whole number from 0 to 100.",
        "Curve point 3: another point is already at 06:00.",
        "Curve point 3: level must be a whole number from 0 to 100.",
        "Curve point 4 must be an object.",
      ]);
    });
  });
});
