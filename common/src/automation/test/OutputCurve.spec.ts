import { assert } from "chai";
import { ReadingType } from "../../sensors/ReadingType";
import {
  CURVE_TRANSITIONS,
  curveEvents,
  CurveTransition,
  evaluateOutputCurve,
  evaluateOutputCurveAt,
  evaluateSensorCurve,
  parseOutputCurve,
  TimeOfDayCurve,
  CycleCurve,
  SunCurve,
  SensorCurve,
  pointSecondsOfDay,
  secondsOfCycle,
} from "../OutputCurve";

const at = (hours: number, minutes = 0) => hours * 3600 + minutes * 60;

function curveOf(...points: [time: string, level: number, transition: CurveTransition][]) {
  return {
    input: "timeOfDay",
    points: points.map(([time, level, transition]) => ({ time, level, transition })),
  } satisfies TimeOfDayCurve;
}

describe("OutputCurve", () => {
  describe("sun", () => {
    const summer: SunCurve = {
      input: "sun",
      latitude: 45,
      date: "06-21",
      noon: "13:00",
      fullSun: "year",
    };
    const winterDay = new Date(2026, 11, 21, 13);

    it("peaks at its noon, and is 0 at night", () => {
      assert.equal(evaluateOutputCurveAt(summer, at(13)), 100);
      assert.equal(evaluateOutputCurveAt(summer, at(9)), evaluateOutputCurveAt(summer, at(17)));
      assert.equal(evaluateOutputCurveAt(summer, at(2)), 0);
      assert.equal(evaluateOutputCurveAt({ ...summer, noon: "00:00" }, at(23)), 98);
    });

    it("stays at its date, or follows the calendar without one", () => {
      assert.equal(evaluateOutputCurve(summer, winterDay), 100);
      assert.equal(evaluateOutputCurve({ ...summer, date: null }, winterDay), 40);
    });

    it("uses the real solar noon when it has no time, and is 0 when that is unknown", () => {
      const curve = { ...summer, noon: null };
      assert.equal(evaluateOutputCurveAt(curve, at(12, 9), { solarNoon: at(12, 9) }), 100);
      assert.equal(evaluateOutputCurveAt(curve, at(12, 9)), 0);
      assert.deepEqual(curveEvents(curve), ["solarNoon"]);
      assert.deepEqual(curveEvents(summer), []);
    });

    it("parses a valid curve, without unknown fields and with null for what is left out", () => {
      assert.deepEqual(parseOutputCurve({ ...summer, points: [] }), { curve: summer, errors: [] });
      const { curve } = parseOutputCurve({ input: "sun", latitude: -33.9, fullSun: "day" });
      assert.deepEqual(curve, {
        input: "sun",
        latitude: -33.9,
        date: null,
        noon: null,
        fullSun: "day",
      });
    });

    it("names every problem", () => {
      const errors = [
        "Curve latitude must be a number from -90 to 90.",
        "Curve date must be MM-DD, or null to follow the calendar.",
        "Curve noon must be HH:MM, or null for the real solar noon.",
        "Curve fullSun must be one of: day, year, overhead.",
      ];
      for (const value of [
        { latitude: 91, date: "02-30", noon: "24:00", fullSun: "week" },
        { latitude: NaN, date: 5, noon: "sunrise" },
        { latitude: "45", date: "", noon: 12, fullSun: null },
      ]) {
        assert.deepEqual(parseOutputCurve({ input: "sun", ...value }).errors, errors);
      }
    });
  });

  describe("cycles", () => {
    const pulse: CycleCurve = {
      input: "cycle",
      everySeconds: 600,
      points: [
        { atSeconds: 0, level: 80, transition: "step" },
        { atSeconds: 120, level: 20, transition: "linear" },
      ],
    };

    it("repeats every cycle, and leads from the last point to the first", () => {
      for (const hour of [0, 9, 23]) {
        for (const [minutes, level] of [
          [0, 80],
          [1, 80],
          [2, 20],
          [6, 50],
          [10, 80],
          [16, 50],
        ] as const) {
          assert.equal(evaluateOutputCurve(pulse, new Date(2026, 4, 10, hour, minutes)), level);
        }
      }
    });

    it("starts a cycle at midnight when its length divides a day", () => {
      for (const everySeconds of [10, 600, 5400, 86400]) {
        for (const midnight of [new Date(2026, 0, 1), new Date(2026, 6, 15)]) {
          assert.equal(secondsOfCycle({ everySeconds }, midnight), 0);
        }
      }
    });

    it("carries a cycle of another length over midnight", () => {
      const before = secondsOfCycle({ everySeconds: 420 }, new Date(2026, 4, 10, 23, 59, 59));
      const after = secondsOfCycle({ everySeconds: 420 }, new Date(2026, 4, 11, 0, 0, 0));
      assert.equal(after, (before + 1) % 420);
    });

    it("parses a cycle with its points in order and without unknown fields", () => {
      const { curve, errors } = parseOutputCurve({
        ...pulse,
        extra: 1,
        points: [{ ...pulse.points[1], time: "06:00" }, pulse.points[0]],
      });
      assert.deepEqual(errors, []);
      assert.deepEqual(curve, pulse);
      assert.deepEqual(curveEvents(pulse), []);
    });

    it("rejects an unusable length", () => {
      for (const everySeconds of [undefined, null, "600", 9, 10.5, 86401]) {
        assert.deepEqual(parseOutputCurve({ ...pulse, everySeconds }).errors, [
          "Curve everySeconds must be a whole number from 10 to 86400.",
        ]);
      }
    });

    it("names every problem with the points", () => {
      const at = (atSeconds: unknown) => ({ atSeconds, level: 5, transition: "step" });
      assert.deepEqual(
        parseOutputCurve({
          ...pulse,
          points: [at(0), at(0), at(600), at(-1), at("5"), { ...at(5), level: 101 }],
        }).errors,
        [
          "Curve point 2: another point is already at 0 seconds.",
          "Curve point 3: atSeconds must be a whole number from 0 to 599.",
          "Curve point 4: atSeconds must be a whole number from 0 to 599.",
          "Curve point 5: atSeconds must be a whole number from 0 to 599.",
          "Curve point 6: level must be a whole number from 0 to 100.",
        ],
      );
    });
  });

  describe("solar and lunar points", () => {
    const daylight: TimeOfDayCurve = {
      input: "timeOfDay",
      points: [
        { time: "sunrise", offsetSeconds: -3600, level: 0, transition: "linear" },
        { time: "solarNoon", level: 100, transition: "linear" },
        { time: "sunset", level: 0, transition: "step" },
      ],
    };

    it("follows the day's event times, with offsets", () => {
      const winter = { sunrise: at(8), solarNoon: at(12), sunset: at(16) };
      const summer = { sunrise: at(5), solarNoon: at(13), sunset: at(21) };
      assert.equal(evaluateOutputCurveAt(daylight, at(7), winter), 0);
      assert.equal(evaluateOutputCurveAt(daylight, at(12), winter), 100);
      assert.equal(evaluateOutputCurveAt(daylight, at(14), winter), 50);
      assert.equal(evaluateOutputCurveAt(daylight, at(17), winter), 0);
      assert.equal(evaluateOutputCurveAt(daylight, at(17), summer), 50);
    });

    it("mixes with clock times, in the order they fall that day", () => {
      const curve = curveOf(["18:00", 10, "step"], ["sunset", 80, "step"], ["06:00", 40, "step"]);
      assert.equal(evaluateOutputCurveAt(curve, at(17), { sunset: at(16) }), 80);
      assert.equal(evaluateOutputCurveAt(curve, at(19), { sunset: at(16) }), 10);
      assert.equal(evaluateOutputCurveAt(curve, at(19), { sunset: at(20) }), 10);
      assert.equal(evaluateOutputCurveAt(curve, at(21), { sunset: at(20) }), 80);
    });

    it("wraps an offset around midnight", () => {
      const point = { time: "sunset", offsetSeconds: 4 * 3600 };
      assert.equal(pointSecondsOfDay(point, { sunset: at(21) }), at(1));
      assert.equal(
        pointSecondsOfDay({ time: "sunrise", offsetSeconds: -7200 }, { sunrise: at(1) }),
        at(23),
      );
    });

    it("leaves out points whose event does not happen, and is 0 with fewer than two", () => {
      const noSunset = { sunrise: at(8), solarNoon: at(12), sunset: null };
      assert.equal(evaluateOutputCurveAt(daylight, at(12), noSunset), 100);
      assert.equal(evaluateOutputCurveAt(daylight, at(12), { solarNoon: at(12) }), 0);
      assert.equal(evaluateOutputCurveAt(daylight, at(12)), 0);
    });

    it("parses events in the order given, and drops an offset of 0", () => {
      const { curve } = parseOutputCurve({
        input: "timeOfDay",
        points: [
          { time: "sunset", offsetSeconds: 0, level: 0, transition: "step" },
          { time: "sunset", offsetSeconds: -1800, level: 50, transition: "linear" },
          { time: "06:00", offsetSeconds: null, level: 5, transition: "linear" },
        ],
      });
      assert.deepEqual((curve as TimeOfDayCurve).points, [
        { time: "sunset", level: 0, transition: "step" },
        { time: "sunset", offsetSeconds: -1800, level: 50, transition: "linear" },
        { time: "06:00", level: 5, transition: "linear" },
      ]);
      assert.deepEqual(curveEvents(curve!), ["sunset", "sunset"]);
    });

    it("rejects unusable offsets and repeated events", () => {
      const point = { level: 5, transition: "step" };
      const { errors } = parseOutputCurve({
        input: "timeOfDay",
        points: [
          { ...point, time: "sunset", offsetSeconds: 60 },
          { ...point, time: "sunset", offsetSeconds: 60 },
          { ...point, time: "06:00", offsetSeconds: 60 },
          { ...point, time: "sunrise", offsetSeconds: 43201 },
          { ...point, time: "sunrise", offsetSeconds: 1.5 },
          { ...point, time: "toString" },
        ],
      });
      const badOffset = "offsetSeconds must be a whole number from -43200 to 43200.";
      assert.deepEqual(errors, [
        "Curve point 2: another point is already at sunset.",
        "Curve point 3: an offset is only supported for solar/lunar points.",
        `Curve point 4: ${badOffset}`,
        `Curve point 5: ${badOffset}`,
        "Curve point 6: time must be HH:MM or a supported solar/lunar point.",
      ]);
    });
  });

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
          "Curve input must be one of: timeOfDay, cycle, sun, sensor.",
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
        "Curve point 1: time must be HH:MM or a supported solar/lunar point.",
        "Curve point 1: level must be a whole number from 0 to 100.",
        "Curve point 1: transition must be one of: step, linear, smooth, easeOut, easeIn.",
        "Curve point 2: level must be a whole number from 0 to 100.",
        "Curve point 3: another point is already at 06:00.",
        "Curve point 3: level must be a whole number from 0 to 100.",
        "Curve point 4 must be an object.",
      ]);
    });
  });

  describe("sensor", () => {
    const COOLING: SensorCurve = {
      input: "sensor",
      sensorId: 1,
      readingType: ReadingType.temperature,
      points: [
        { reading: 24, level: 0, transition: "linear" },
        { reading: 29, level: 100, transition: "linear" },
      ],
      fallbackLevel: 50,
    };

    it("moves between its points, and holds the level beyond them", () => {
      for (const [reading, level] of [
        [-10, 0],
        [24, 0],
        [25, 20],
        [26.5, 50],
        [29, 100],
        [60, 100],
      ] as const) {
        assert.equal(evaluateSensorCurve(COOLING, reading), level, `at ${reading}`);
      }
    });

    it("follows transitions, falling levels and points out of order", () => {
      const heating: SensorCurve = {
        ...COOLING,
        points: [
          { reading: 20, level: 0, transition: "linear" },
          { reading: -5, level: 100, transition: "step" },
          { reading: 10, level: 40, transition: "linear" },
        ],
      };
      assert.equal(evaluateSensorCurve(heating, 9.9), 100);
      assert.equal(evaluateSensorCurve(heating, 10), 40);
      assert.equal(evaluateSensorCurve(heating, 15), 20);
      assert.equal(evaluateSensorCurve(heating, 20), 0);
    });

    it("parses a curve, in the order of its readings", () => {
      const { curve } = parseOutputCurve({
        ...COOLING,
        points: [...COOLING.points].reverse(),
        extra: true,
      });
      assert.deepEqual(curve, COOLING);
      assert.deepEqual(curveEvents(COOLING), []);
    });

    it("names every problem", () => {
      const { curve, errors } = parseOutputCurve({
        input: "sensor",
        sensorId: "1",
        readingType: "mood",
        points: [
          { reading: "24", level: 0, transition: "linear" },
          { reading: 25, level: 0, transition: "linear" },
          { reading: 25, level: 101, transition: "linear" },
        ],
      });
      assert.isNull(curve);
      assert.deepEqual(errors, [
        "Curve sensorId must be the id of a sensor.",
        "Curve readingType must be one of: temperature, humidity, pressure, moisture, voltage.",
        "Curve fallbackLevel must be a whole number from 0 to 100.",
        "Curve point 1: reading must be a number.",
        "Curve point 3: another point is already at 25.",
        "Curve point 3: level must be a whole number from 0 to 100.",
      ]);
    });
  });
});
