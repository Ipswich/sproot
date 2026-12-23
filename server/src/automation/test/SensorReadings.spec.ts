import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import type { SensorList } from "../../sensors/list/SensorList";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import { SensorReadings } from "../SensorReadings";

const { temperature } = ReadingType;

describe("SensorReadings", () => {
  const START = new Date(2026, 4, 10, 12);
  const after = (milliseconds: number) => new Date(START.getTime() + milliseconds);

  function createHarness() {
    const sensor: {
      lastReading: Partial<Record<ReadingType, string | undefined>>;
      lastReadingTime: Date | null;
    } = { lastReading: {}, lastReadingTime: null };
    const sensors: Record<string, typeof sensor> = { 5: sensor };
    const warn = sinon.stub();
    const readings = new SensorReadings(
      { sensors } as unknown as SensorList,
      { warn } as unknown as winston.Logger,
    );
    const report = (value: string | undefined, at: Date) => {
      sensor.lastReading = { [temperature]: value };
      sensor.lastReadingTime = at;
    };
    return { readings, sensor, sensors, warn, report };
  }

  it("gives the latest reading", () => {
    const { readings, report } = createHarness();
    report("21.5", START);
    assert.equal(readings.read(5, temperature, START), 21.5);
    report("0", after(1000));
    assert.equal(readings.read(5, temperature, after(1000)), 0);
  });

  it("holds the last reading for a while, then reports it missing once", () => {
    const { readings, sensor, warn, report } = createHarness();
    report("21.5", START);
    readings.read(5, temperature, START);

    sensor.lastReading = { [temperature]: undefined };
    assert.equal(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS)), 21.5);
    assert.isNull(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS + 1)));
    assert.isNull(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS + 2)));
    sinon.assert.calledOnce(warn);

    const later = after(MISSING_READING_MILLISECONDS * 2);
    report("22", later);
    assert.equal(readings.read(5, temperature, later), 22);
  });

  it("treats a reading that stopped changing long ago as missing", () => {
    const { readings, report } = createHarness();
    report("21.5", after(-MISSING_READING_MILLISECONDS - 1));
    assert.isNull(readings.read(5, temperature, START));
  });

  it("waits for the first reading before it reports it missing", () => {
    const { readings, report } = createHarness();
    assert.isUndefined(readings.read(5, temperature, START));
    assert.isUndefined(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS)));
    assert.isNull(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS + 1)));
    report("19", after(MISSING_READING_MILLISECONDS + 2));
    assert.equal(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS + 2)), 19);
  });

  it("ignores a reading that is not a number", () => {
    const { readings, report } = createHarness();
    report("NaN", START);
    assert.isUndefined(readings.read(5, temperature, START));
  });

  it("holds the reading of a sensor that is deleted, then reports it missing", () => {
    const { readings, sensors, report } = createHarness();
    report("21.5", START);
    readings.read(5, temperature, START);
    delete sensors[5];
    assert.equal(readings.read(5, temperature, after(1000)), 21.5);
    assert.isNull(readings.read(5, temperature, after(MISSING_READING_MILLISECONDS + 1)));
  });
});
