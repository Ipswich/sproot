import { assert } from "chai";
import { dayOfYearOf, FullSun, parseMonthAndDay, sunStrength } from "../SunStrength";

const JUNE_SOLSTICE = parseMonthAndDay("06-21")!;
const DECEMBER_SOLSTICE = parseMonthAndDay("12-21")!;
const MARCH_EQUINOX = parseMonthAndDay("03-20")!;

const strength = (
  latitude: number,
  dayOfYear: number,
  hoursFromNoon = 0,
  fullSun: FullSun = "year",
) => sunStrength({ latitude, dayOfYear, secondsFromNoon: hoursFromNoon * 3600, fullSun });
const sineOf = (degrees: number) => Math.sin((degrees * Math.PI) / 180);

/** Hours the sun is up, to the minute. */
const dayLength = (latitude: number, dayOfYear: number) =>
  Array.from({ length: 1440 }, (_, minute) => minute / 60 - 12).filter(
    (hours) => strength(latitude, dayOfYear, hours) > 0,
  ).length / 60;

describe("SunStrength", () => {
  describe("sunStrength", () => {
    it("follows the height of the noon sun through the year", () => {
      assert.closeTo(strength(45, JUNE_SOLSTICE), 1, 0.002);
      assert.closeTo(strength(45, DECEMBER_SOLSTICE), sineOf(21.56) / sineOf(68.44), 0.002);
      assert.closeTo(strength(45, MARCH_EQUINOX), sineOf(45) / sineOf(68.44), 0.01);
      assert.closeTo(strength(0, MARCH_EQUINOX), 1, 0.001);
    });

    it("has the seasons the other way around in the south", () => {
      assert.closeTo(strength(-45, DECEMBER_SOLSTICE), 1, 0.002);
      assert.closeTo(strength(-45, JUNE_SOLSTICE), sineOf(21.56) / sineOf(68.44), 0.002);
    });

    it("has long days in summer and short ones in winter", () => {
      assert.closeTo(dayLength(45, JUNE_SOLSTICE), 15.43, 0.05);
      assert.closeTo(dayLength(45, DECEMBER_SOLSTICE), 8.57, 0.05);
      assert.closeTo(dayLength(0, JUNE_SOLSTICE), 12, 0.05);
    });

    it("is highest at noon, and the same as long before it as after it", () => {
      assert.equal(strength(45, 100, -3), strength(45, 100, 3));
      assert.isAbove(strength(45, 100, 0), strength(45, 100, 1));
      assert.equal(strength(45, 100, 12), 0);
    });

    it("takes the chosen sun as full strength", () => {
      assert.closeTo(strength(45, DECEMBER_SOLSTICE, 0, "day"), 1, 1e-9);
      assert.closeTo(strength(45, JUNE_SOLSTICE, 0, "year"), 1, 0.001);
      assert.closeTo(
        strength(45, DECEMBER_SOLSTICE, 0, "year"),
        sineOf(21.56) / sineOf(68.44),
        0.002,
      );
      assert.closeTo(strength(-45, DECEMBER_SOLSTICE, 0, "year"), 1, 0.001);
      assert.closeTo(strength(10, JUNE_SOLSTICE, 0, "year"), sineOf(76.56), 0.002);
    });

    it("stays down in a polar winter, and up in a polar summer", () => {
      for (const fullSun of ["day", "year"] as const) {
        assert.equal(strength(80, DECEMBER_SOLSTICE, 0, fullSun), 0);
        assert.isAbove(strength(80, JUNE_SOLSTICE, 12, fullSun), 0);
      }
    });
  });

  it("counts days from January 1", () => {
    assert.equal(dayOfYearOf(new Date(2026, 0, 1, 23, 59)), 0);
    assert.equal(dayOfYearOf(new Date(2026, 11, 31)), 364);
    assert.equal(parseMonthAndDay("01-01"), 0);
    assert.equal(parseMonthAndDay("12-31"), 364);
    assert.equal(parseMonthAndDay("02-29"), 59);
  });

  it("knows which dates exist", () => {
    for (const date of ["02-30", "04-31", "13-01", "00-10", "1-1", "June 21", ""]) {
      assert.isNull(parseMonthAndDay(date), date);
    }
  });
});
