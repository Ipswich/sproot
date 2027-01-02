import { assert } from "chai";
import * as sinon from "sinon";
import { PowerReadings } from "../PowerReadings";

const EMPTY = { watts: null, volts: null, amps: null };

describe("PowerReadings", () => {
  let clock: sinon.SinonFakeTimers;

  beforeEach(() => {
    clock = sinon.useFakeTimers({ now: new Date("2026-01-01T00:00:00.000Z") });
  });

  afterEach(() => clock.restore());

  it("keeps the last reading for 30 seconds", () => {
    const readings = new PowerReadings();
    assert.deepEqual(readings.current, { ...EMPTY, isPartial: false, logTime: null });

    readings.add({ watts: 10, volts: 120, amps: 0.1 });
    clock.tick(30_000);
    assert.deepEqual(readings.current, {
      watts: 10,
      volts: 120,
      amps: 0.1,
      isPartial: false,
      logTime: new Date("2026-01-01T00:00:00.000Z"),
    });

    clock.tick(1);
    assert.deepEqual(readings.current, { ...EMPTY, isPartial: false, logTime: null });
  });

  it("averages each value over the readings of the minute that have it", () => {
    const readings = new PowerReadings();
    readings.add({ watts: 10, volts: 120, amps: null });
    readings.add({ watts: 20, volts: null, amps: null });
    readings.closeMinute();

    assert.deepEqual(readings.minuteAverage, { watts: 15, volts: 120, amps: null });
  });

  it("has an empty minute without readings, even while the last one is current", () => {
    const readings = new PowerReadings();
    readings.add({ watts: 10, volts: 120, amps: 0.1 });
    readings.closeMinute();
    readings.closeMinute();

    assert.equal(readings.current.watts, 10);
    assert.deepEqual(readings.minuteAverage, EMPTY);
  });

  it("averages zero watts as a reading", () => {
    const readings = new PowerReadings();
    readings.add({ watts: 0, volts: 120, amps: 0 });
    readings.closeMinute();

    assert.equal(readings.minuteAverage.watts, 0);
  });

  it("keeps the latest watts at any age, and past a reading without watts", () => {
    const readings = new PowerReadings();
    assert.isNull(readings.latestWatts);

    const readAt = new Date();
    readings.add({ watts: 10, volts: 120, amps: 0.1 });
    clock.tick(60_000);
    readings.add({ watts: null, volts: 120, amps: null });

    assert.deepEqual(readings.latestWatts, { watts: 10, readAt });
  });
});
