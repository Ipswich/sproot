import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { Span, trace } from "@opentelemetry/api";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { ISensorsRepository } from "../../../database/repositories/sensors/ISensorsRepository";
import { SensorBase, sensorLogFields } from "../SensorBase";
import { SENSOR_READ_DURATION_METRIC } from "../../../telemetry/Metrics";
import { InMemoryTelemetry } from "../../../telemetry/test/InMemoryTelemetry";

class TestSensor extends SensorBase {
  constructor(sdbSensor: Partial<SDBSensor>) {
    super(
      sdbSensor as SDBSensor,
      {} as ISensorsRepository,
      5,
      5,
      5,
      [ReadingType.temperature],
      {} as winston.Logger,
    );
  }

  override async takeReadingAsync(): Promise<void> {}
}

/** Reads on an interval, with each read's behaviour set by the test. */
class PollingTestSensor extends SensorBase {
  readonly readAsync = sinon.stub<[PollingTestSensor], Promise<void>>().resolves();

  constructor(logger: winston.Logger) {
    super(
      { id: 6, model: "DS18B20" } as SDBSensor,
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

    it("leaves out the address and subcontroller when the sensor has none", () => {
      const sensor = new TestSensor({
        id: 3,
        model: "CAPACITIVE_MOISTURE_SENSOR",
        address: null,
        subcontrollerId: null,
      });

      assert.deepEqual(sensor.logFields, {
        "sproot.sensor.id": 3,
        "sproot.sensor.model": "CAPACITIVE_MOISTURE_SENSOR",
      });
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
