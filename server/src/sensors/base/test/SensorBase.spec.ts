import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { Span, trace } from "@opentelemetry/api";
import { SensorConfiguration } from "../../SensorConfiguration";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ISensorsRepository } from "../../../database/repositories/sensors/ISensorsRepository";
import { SensorBase, sensorLogFields } from "../SensorBase";
import { SENSOR_READ_DURATION_METRIC, SENSOR_READ_SKIPS_METRIC } from "../../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../../telemetry/test/InMemoryTelemetry";

class TestSensor extends SensorBase {
  constructor(
    configuration: Partial<SensorConfiguration>,
    sensorsRepository = {} as ISensorsRepository,
    logger = {} as winston.Logger,
  ) {
    super(
      configuration as SensorConfiguration,
      sensorsRepository,
      5,
      5,
      5,
      [ReadingType.temperature],
      logger,
    );
  }

  override async takeReadingAsync(): Promise<void> {}

  override recordReadings(readings: Partial<Record<ReadingType, number>>): void {
    super.recordReadings(readings);
  }
}

/** Reads on an interval, with each read's behaviour set by the test. */
class PollingTestSensor extends SensorBase {
  readonly readAsync = sinon.stub<[PollingTestSensor], Promise<void>>().resolves();

  constructor(logger: winston.Logger) {
    super(
      { id: 6, model: "DS18B20" } as SensorConfiguration,
      {} as ISensorsRepository,
      5,
      5,
      5,
      [ReadingType.temperature],
      logger,
    );
  }

  override async takeReadingAsync(): Promise<void> {
    await this.readAsync(this);
  }

  protected override async initializeCacheAsync(): Promise<void> {}

  startPollingAsync(intervalMs: number): Promise<this | null> {
    return this.initializeAsync(intervalMs);
  }
}

describe("SensorBase", () => {
  describe("sensorLogFields", () => {
    it("identifies a sensor from its database row", () => {
      const fields = sensorLogFields({
        id: 4,
        model: "BME280",
        address: "0x77",
        subcontrollerId: null,
      });

      assert.deepEqual(fields, {
        "sproot.sensor.id": 4,
        "sproot.sensor.model": "BME280",
        "sproot.sensor.address": "0x77",
      });
    });
  });

  describe("logFields", () => {
    it("identifies the sensor, its address and its subcontroller", () => {
      const sensor = new TestSensor({
        id: 7,
        model: "ESP32_BME280",
        address: "0x76",
        subcontrollerId: 2,
      });

      assert.deepEqual(sensor.logFields, {
        "sproot.sensor.id": 7,
        "sproot.sensor.model": "ESP32_BME280",
        "sproot.sensor.address": "0x76",
        "sproot.subcontroller.id": 2,
      });
    });

    it("leaves out the subcontroller when the sensor has none", () => {
      const sensor = new TestSensor({
        id: 3,
        model: "CAPACITIVE_MOISTURE_SENSOR",
        address: "0x48",
        subcontrollerId: null,
      });

      assert.deepEqual(sensor.logFields, {
        "sproot.sensor.id": 3,
        "sproot.sensor.model": "CAPACITIVE_MOISTURE_SENSOR",
        "sproot.sensor.address": "0x48",
      });
    });
  });

  describe("recordReadings", () => {
    function createSensor() {
      const error = sinon.stub();
      const sensor = new TestSensor({ id: 1, model: "BME280" }, undefined, {
        error,
      } as Partial<winston.Logger> as winston.Logger);
      return { sensor, error };
    }

    it("keeps the readings and the time they were taken", () => {
      const { sensor, error } = createSensor();

      sensor.recordReadings({ temperature: 0, humidity: 48.12 });

      assert.deepEqual(sensor.lastReading, { temperature: 0, humidity: 48.12 });
      assert.instanceOf(sensor.lastReadingTime, Date);
      sinon.assert.notCalled(error);
    });

    for (const value of [NaN, Infinity, -Infinity]) {
      it(`treats ${value} as missing and keeps the sensor's other readings`, () => {
        const { sensor, error } = createSensor();
        sensor.recordReadings({ temperature: 20, humidity: 40 });

        sensor.recordReadings({ temperature: 21, humidity: value });

        assert.deepEqual(sensor.lastReading, { temperature: 21, humidity: undefined });
        sinon.assert.calledOnceWithMatch(error, "Sensor returned an invalid reading", {
          "sproot.sensor.id": 1,
          "sproot.sensor.reading_type": "humidity",
          "sproot.sensor.reading.raw": String(value),
        });
      });
    }

    it("leaves the reading time as it was when no reading is usable", () => {
      const { sensor } = createSensor();
      sensor.recordReadings({ temperature: 20 });
      const time = sensor.lastReadingTime;

      sensor.recordReadings({ temperature: NaN });

      assert.deepEqual(sensor.lastReading, { temperature: undefined });
      assert.strictEqual(sensor.lastReadingTime, time);
    });
  });

  describe("updateDataStoresAsync", () => {
    let addSensorReadingAsync: sinon.SinonStub;
    let logger: { info: sinon.SinonStub; error: sinon.SinonStub };
    let sensor: TestSensor;

    function createSensor() {
      return new TestSensor(
        { id: 1, model: "DS18B20" },
        { addSensorReadingAsync } as Partial<ISensorsRepository> as ISensorsRepository,
        logger as unknown as winston.Logger,
      );
    }

    beforeEach(() => {
      addSensorReadingAsync = sinon.stub().resolves();
      logger = { info: sinon.stub(), error: sinon.stub() };
      sensor = createSensor();
    });

    function takeReading(value: number, time: Date) {
      sensor.lastReading[ReadingType.temperature] = value;
      sensor.lastReadingTime = time;
    }

    function cachedTemperatures() {
      return (sensor.getCachedReadings()[ReadingType.temperature] ?? []).map((r) => r.data);
    }

    it("stores a new reading in the cache and the database", async () => {
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));

      await sensor.updateDataStoresAsync();

      assert.isTrue(addSensorReadingAsync.calledOnceWith(sensor));
      assert.deepEqual(cachedTemperatures(), [21.5]);
    });

    it("stores nothing before the first reading", async () => {
      await sensor.updateDataStoresAsync();

      assert.isTrue(addSensorReadingAsync.notCalled);
      assert.deepEqual(cachedTemperatures(), []);
    });

    it("does not cache a reading that a failed read has cleared", async () => {
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));
      sensor.lastReading[ReadingType.temperature] = undefined;

      await sensor.updateDataStoresAsync();

      assert.deepEqual(cachedTemperatures(), []);
      assert.isTrue(logger.error.notCalled);
    });

    it("does not store the same reading twice", async () => {
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));
      await sensor.updateDataStoresAsync();

      await sensor.updateDataStoresAsync();

      assert.isTrue(addSensorReadingAsync.calledOnce);
      assert.deepEqual(cachedTemperatures(), [21.5]);
    });

    it("does not store a reading whose time matches the last stored one", async () => {
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));
      await sensor.updateDataStoresAsync();
      sensor.lastReadingTime = new Date("2026-12-18T10:00:00Z");

      await sensor.updateDataStoresAsync();

      assert.isTrue(addSensorReadingAsync.calledOnce);
    });

    it("stores the next reading once the sensor reads again", async () => {
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));
      await sensor.updateDataStoresAsync();
      await sensor.updateDataStoresAsync();

      takeReading(22.0, new Date("2026-12-18T10:02:00Z"));
      await sensor.updateDataStoresAsync();

      assert.isTrue(addSensorReadingAsync.calledTwice);
      assert.deepEqual(cachedTemperatures(), [21.5, 22]);
    });

    it("logs and throws a failed database write, and still caches the reading", async () => {
      const failure = new Error("connection lost");
      addSensorReadingAsync.rejects(failure);
      takeReading(21.5, new Date("2026-12-18T10:00:00Z"));

      let thrown: unknown;
      try {
        await sensor.updateDataStoresAsync();
      } catch (error) {
        thrown = error;
      }

      assert.equal(thrown, failure);

      assert.isTrue(
        logger.error.calledWithMatch("Error adding reading to database for sensor", {
          "sproot.sensor.id": 1,
        }),
      );
      assert.deepEqual(cachedTemperatures(), [21.5]);
    });
  });

  describe("reading on an interval", () => {
    let clock: sinon.SinonFakeTimers;
    let telemetry: InMemoryTelemetry;
    let logger: { error: sinon.SinonStub };

    beforeEach(() => {
      clock = sinon.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      logger = { error: sinon.stub() };
    });

    afterEach(async () => {
      clock.restore();
      await telemetry.unregisterAsync();
    });

    async function pollAsync(configure: (sensor: PollingTestSensor) => void) {
      const sensor = new PollingTestSensor({
        ...logger,
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger);
      configure(sensor);
      await sensor.startPollingAsync(1000);
      await clock.tickAsync(1000);
      await sensor[Symbol.asyncDispose]();
      return telemetry.getHistogramCountsAsync(SENSOR_READ_DURATION_METRIC);
    }

    it("records a read that sets a reading time as a success", async () => {
      const points = await pollAsync((sensor) =>
        sensor.readAsync.callsFake(async (self) => {
          self.lastReadingTime = new Date();
        }),
      );

      assert.deepEqual(points, [
        {
          "sproot.sensor.id": 6,
          "sproot.sensor.model": "DS18B20",
          "sproot.outcome": "success",
          count: 1,
        },
      ]);
    });

    it("records a read that leaves the reading time unchanged as a failure", async () => {
      const points = await pollAsync(() => {});

      assert.equal(points[0]?.["sproot.outcome"], "failure");
      assert.isTrue(logger.error.notCalled);
    });

    it("records and logs a read that throws as a failure", async () => {
      const points = await pollAsync((sensor) => sensor.readAsync.rejects(new Error("bus busy")));

      assert.equal(points[0]?.["sproot.outcome"], "failure");
      assert.isTrue(
        logger.error.calledWithMatch("Error taking reading for sensor", {
          "sproot.sensor.id": 6,
          err: sinon.match.instanceOf(Error).and(sinon.match.has("message", "bus busy")),
        }),
      );
    });
  });

  describe("a read that outlasts the interval", () => {
    let clock: sinon.SinonFakeTimers;
    let telemetry: InMemoryTelemetry;
    let sensor: PollingTestSensor;

    beforeEach(() => {
      clock = sinon.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      telemetry = new InMemoryTelemetry();
      telemetry.register();
      sensor = new PollingTestSensor({
        error: sinon.stub(),
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger);
    });

    afterEach(async () => {
      await sensor[Symbol.asyncDispose]();
      clock.restore();
      await telemetry.unregisterAsync();
    });

    it("counts each read skipped while it runs, and none after it ends", async () => {
      let finishRead!: () => void;
      sensor.readAsync.onFirstCall().returns(
        new Promise<void>((resolve) => {
          finishRead = resolve;
        }),
      );
      await sensor.startPollingAsync(1000);

      await clock.tickAsync(3000);
      sinon.assert.calledOnce(sensor.readAsync);
      const [skips] = await telemetry.getDataPointsAsync(SENSOR_READ_SKIPS_METRIC);
      assert.equal(skips!.value, 2);
      assert.deepEqual(skips!.attributes, {
        "sproot.sensor.id": 6,
        "sproot.sensor.model": "DS18B20",
      });

      finishRead();
      await clock.tickAsync(2000);
      sinon.assert.calledThrice(sensor.readAsync);
      const [skipsAfter] = await telemetry.getDataPointsAsync(SENSOR_READ_SKIPS_METRIC);
      assert.equal(skipsAfter!.value, 2);
    });
  });

  describe("reading on an interval started inside a trace", () => {
    let telemetry: InMemoryTelemetry;

    beforeEach(() => {
      telemetry = new InMemoryTelemetry();
      telemetry.register();
    });

    afterEach(async () => {
      await telemetry.unregisterAsync();
    });

    it("takes readings outside that trace", async () => {
      const sensor = new PollingTestSensor({
        error: sinon.stub(),
        startTimer: () => ({ done: () => {} }),
      } as unknown as winston.Logger);
      const activeDuringRead = new Promise<Span | undefined>((resolve) => {
        sensor.readAsync.callsFake(async () => resolve(trace.getActiveSpan()));
      });

      await trace.getTracer("test").startActiveSpan("POST /api/v2/sensors", async (request) => {
        await sensor.startPollingAsync(1);
        request.end();
      });

      try {
        assert.isUndefined(await activeDuringRead);
      } finally {
        await sensor[Symbol.asyncDispose]();
      }
    });
  });
});
