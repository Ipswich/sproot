import { assert } from "chai";
import { Knex } from "knex";
import winston from "winston";
import { ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { AutomationsRepository } from "../database/repositories/automations/AutomationsRepository";
import { SensorConditionsRepository } from "../database/repositories/automations/conditions/SensorConditionsRepository";
import { OutputConditionsRepository } from "../database/repositories/automations/conditions/OutputConditionsRepository";
import { AutomationService } from "../automation/AutomationService";
import { MemoryEventBus } from "../eventbus/MemoryEventBus";
import { Events } from "../eventbus/events/Events";
import { AutomationsTriggeredEvent } from "../eventbus/events/automations/AutomationsTriggeredEvent";
import { SensorList } from "../sensors/list/SensorList";
import { OutputList } from "../outputs/list/OutputList";

const MINUTE_MS = 60_000;
const LOOKBACK_MINUTES = 30;

type Reading = { minutesAgo: number; value: number };

/**
 * Each case shares its readings with its neighbour, so the strict and inclusive operators can only
 * pass if they treat a reading equal to the comparison value differently.
 */
const OPERATOR_CASES: {
  operator: ConditionOperator;
  readings: Reading[];
  expectedMinutesAgo: number | null;
}[] = [
  {
    operator: "equal",
    readings: [
      { minutesAgo: 2, value: 20 },
      { minutesAgo: 4, value: 21 },
      { minutesAgo: 6, value: 20 },
    ],
    expectedMinutesAgo: 4,
  },
  {
    operator: "notEqual",
    readings: [
      { minutesAgo: 2, value: 21 },
      { minutesAgo: 4, value: 20 },
      { minutesAgo: 6, value: 21 },
    ],
    expectedMinutesAgo: 4,
  },
  {
    operator: "greater",
    readings: [
      { minutesAgo: 2, value: 21 },
      { minutesAgo: 4, value: 20 },
      { minutesAgo: 6, value: 19 },
    ],
    expectedMinutesAgo: 4,
  },
  {
    operator: "greaterOrEqual",
    readings: [
      { minutesAgo: 2, value: 21 },
      { minutesAgo: 4, value: 20 },
      { minutesAgo: 6, value: 19 },
    ],
    expectedMinutesAgo: 6,
  },
  {
    operator: "less",
    readings: [
      { minutesAgo: 2, value: 19 },
      { minutesAgo: 4, value: 20 },
      { minutesAgo: 6, value: 21 },
    ],
    expectedMinutesAgo: 4,
  },
  {
    operator: "lessOrEqual",
    readings: [
      { minutesAgo: 2, value: 19 },
      { minutesAgo: 4, value: 20 },
      { minutesAgo: 6, value: 21 },
    ],
    expectedMinutesAgo: 6,
  },
];

describe("Automation condition queries", function () {
  this.timeout(10000);

  let knex: Knex;
  const sensorIds: number[] = [];
  const outputIds: number[] = [];
  const automationIds: number[] = [];
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);

  before(() => {
    knex = app.get(DI_KEYS.KnexConnection);
  });

  after(async () => {
    await knex("automations").whereIn("id", automationIds).delete();
    await knex("sensor_data").whereIn("sensor_id", sensorIds).delete();
    await knex("output_data").whereIn("output_id", outputIds).delete();
    await knex("sensors").whereIn("id", sensorIds).delete();
    await knex("outputs").whereIn("id", outputIds).delete();
  });

  function minutesBefore(reference: Date, minutes: number): Date {
    return new Date(reference.getTime() - minutes * MINUTE_MS);
  }

  async function insertSensorAsync(): Promise<number> {
    const [row] = await knex("sensors")
      .insert({
        model: "BME280",
        address: "0x77",
        name: "Condition Query Sensor",
        color: "#000000",
      })
      .returning("id");
    sensorIds.push(row.id);
    return row.id;
  }

  async function insertOutputAsync(): Promise<number> {
    const [row] = await knex("outputs")
      .insert({
        model: "ESP32_PCA9685",
        address: "0x40",
        name: "Condition Query Output",
        color: "#000000",
        pin: "0",
        isPwm: true,
        isInvertedPwm: false,
        automationTimeout: 0,
      })
      .returning("id");
    outputIds.push(row.id);
    return row.id;
  }

  async function insertSensorReadingsAsync(
    sensorId: number,
    readings: Reading[],
    reference: Date = now,
    metric: ReadingType = ReadingType.temperature,
  ): Promise<void> {
    await knex("sensor_data").insert(
      readings.map((reading) => ({
        sensor_id: sensorId,
        metric,
        data: reading.value,
        units: "°C",
        logTime: minutesBefore(reference, reading.minutesAgo),
      })),
    );
  }

  async function insertOutputReadingsAsync(outputId: number, readings: Reading[]): Promise<void> {
    await knex("output_data").insert(
      readings.map((reading) => ({
        output_id: outputId,
        value: reading.value,
        controlMode: "automatic",
        logTime: minutesBefore(now, reading.minutesAgo),
      })),
    );
  }

  describe("SensorConditionsRepository.getMostRecentViolationAsync", () => {
    let repository: SensorConditionsRepository;

    before(() => {
      repository = new SensorConditionsRepository(knex);
    });

    function getViolationAsync(
      sensorId: number,
      operator: ConditionOperator,
      comparisonValue: number,
      lookbackMinutes: number = LOOKBACK_MINUTES,
    ): Promise<Date | null> {
      return repository.getMostRecentViolationAsync(
        sensorId,
        ReadingType.temperature,
        operator,
        comparisonValue,
        lookbackMinutes,
        now,
      );
    }

    for (const { operator, readings, expectedMinutesAgo } of OPERATOR_CASES) {
      it(`returns the latest reading that breaks "${operator} 20"`, async () => {
        const sensorId = await insertSensorAsync();
        await insertSensorReadingsAsync(sensorId, readings);

        const violation = await getViolationAsync(sensorId, operator, 20);

        assert.deepEqual(violation, minutesBefore(now, expectedMinutesAgo!));
      });
    }

    it("compares decimal readings without rounding them", async () => {
      const sensorId = await insertSensorAsync();
      await insertSensorReadingsAsync(sensorId, [
        { minutesAgo: 2, value: 20.6 },
        { minutesAgo: 4, value: 20.4 },
      ]);

      const violation = await getViolationAsync(sensorId, "greater", 20.5);

      assert.deepEqual(violation, minutesBefore(now, 4));
    });

    it("returns null when every reading in the lookback window satisfies the condition", async () => {
      const sensorId = await insertSensorAsync();
      await insertSensorReadingsAsync(sensorId, [
        { minutesAgo: 2, value: 25 },
        { minutesAgo: 10, value: 30 },
      ]);

      assert.isNull(await getViolationAsync(sensorId, "greater", 20));
    });

    it("returns null when the sensor has no readings", async () => {
      const sensorId = await insertSensorAsync();

      assert.isNull(await getViolationAsync(sensorId, "greater", 20));
    });

    it("excludes a violation exactly one lookback before now and includes one a second later", async () => {
      const sensorId = await insertSensorAsync();
      await insertSensorReadingsAsync(sensorId, [{ minutesAgo: LOOKBACK_MINUTES, value: 10 }]);

      assert.isNull(await getViolationAsync(sensorId, "greater", 20));

      await insertSensorReadingsAsync(sensorId, [
        { minutesAgo: LOOKBACK_MINUTES - 1 / 60, value: 10 },
      ]);
      assert.deepEqual(
        await getViolationAsync(sensorId, "greater", 20),
        new Date(minutesBefore(now, LOOKBACK_MINUTES).getTime() + 1000),
      );
    });

    it("ignores violations from other sensors and other reading types", async () => {
      const sensorId = await insertSensorAsync();
      const otherSensorId = await insertSensorAsync();
      await insertSensorReadingsAsync(sensorId, [{ minutesAgo: 2, value: 25 }]);
      await insertSensorReadingsAsync(
        sensorId,
        [{ minutesAgo: 3, value: 10 }],
        now,
        ReadingType.humidity,
      );
      await insertSensorReadingsAsync(otherSensorId, [{ minutesAgo: 3, value: 10 }]);

      assert.isNull(await getViolationAsync(sensorId, "greater", 20));
    });
  });

  describe("OutputConditionsRepository.getMostRecentViolationAsync", () => {
    let repository: OutputConditionsRepository;

    before(() => {
      repository = new OutputConditionsRepository(knex);
    });

    function getViolationAsync(
      outputId: number,
      operator: ConditionOperator,
      comparisonValue: number,
      lookbackMinutes: number = LOOKBACK_MINUTES,
    ): Promise<Date | null> {
      return repository.getMostRecentViolationAsync(
        outputId,
        operator,
        comparisonValue,
        lookbackMinutes,
        now,
      );
    }

    for (const { operator, readings, expectedMinutesAgo } of OPERATOR_CASES) {
      it(`returns the latest value that breaks "${operator} 20"`, async () => {
        const outputId = await insertOutputAsync();
        await insertOutputReadingsAsync(outputId, readings);

        const violation = await getViolationAsync(outputId, operator, 20);

        assert.deepEqual(violation, minutesBefore(now, expectedMinutesAgo!));
      });
    }

    it("returns null when every value in the lookback window satisfies the condition", async () => {
      const outputId = await insertOutputAsync();
      await insertOutputReadingsAsync(outputId, [
        { minutesAgo: 2, value: 25 },
        { minutesAgo: LOOKBACK_MINUTES + 5, value: 10 },
      ]);

      assert.isNull(await getViolationAsync(outputId, "greater", 20));
    });

    it("excludes a violation exactly one lookback before now and includes one a second later", async () => {
      const outputId = await insertOutputAsync();
      await insertOutputReadingsAsync(outputId, [{ minutesAgo: LOOKBACK_MINUTES, value: 10 }]);

      assert.isNull(await getViolationAsync(outputId, "greater", 20));

      await insertOutputReadingsAsync(outputId, [
        { minutesAgo: LOOKBACK_MINUTES - 1 / 60, value: 10 },
      ]);
      assert.deepEqual(
        await getViolationAsync(outputId, "greater", 20),
        new Date(minutesBefore(now, LOOKBACK_MINUTES).getTime() + 1000),
      );
    });

    it("ignores values logged by other outputs", async () => {
      const outputId = await insertOutputAsync();
      const otherOutputId = await insertOutputAsync();
      await insertOutputReadingsAsync(outputId, [{ minutesAgo: 2, value: 25 }]);
      await insertOutputReadingsAsync(otherOutputId, [{ minutesAgo: 3, value: 10 }]);

      assert.isNull(await getViolationAsync(outputId, "greater", 20));
    });
  });

  describe("AutomationService.evaluateAllAutomationsAsync with a lookback condition", () => {
    const silentLogger = {
      info: () => {},
      debug: () => {},
      warn: () => {},
      error: () => {},
    } as unknown as winston.Logger;

    /**
     * Builds an automation whose only condition is "temperature greater than 20 for the last 10
     * minutes", logs the given readings for its sensor, and reports whether it triggers while the
     * sensor's latest reading is 25.
     */
    async function evaluateAutomationWithReadingsAsync(readings: Reading[]): Promise<boolean> {
      const automationsRepository = new AutomationsRepository(knex);
      const sensorId = await insertSensorAsync();
      const automationId = await automationsRepository.addAsync("Lookback automation", "and");
      automationIds.push(automationId);
      await automationsRepository.conditions.sensor.addAsync(
        automationId,
        "allOf",
        "greater",
        20,
        10,
        sensorId,
        ReadingType.temperature,
      );
      await insertSensorReadingsAsync(sensorId, readings, new Date());

      const sensorList = {
        sensors: { [sensorId]: { lastReading: { [ReadingType.temperature]: "25" } } },
      } as unknown as SensorList;
      const outputList = { outputs: {} } as unknown as OutputList;
      const eventBus = new MemoryEventBus(silentLogger);
      const service = await AutomationService.createInstanceAsync(
        automationsRepository,
        eventBus,
        sensorList,
        outputList,
        undefined,
        silentLogger,
      );

      let triggered: AutomationsTriggeredEvent | undefined;
      eventBus.subscribe(Events.AUTOMATIONS_TRIGGERED_EVENT, (event) => {
        triggered = event;
      });
      await service.evaluateAllAutomationsAsync(new Date());

      assert.exists(triggered);
      return triggered!.payload.has(automationId);
    }

    it("triggers when every reading in the lookback window satisfies the condition", async () => {
      const triggered = await evaluateAutomationWithReadingsAsync([
        { minutesAgo: 15, value: 12 },
        { minutesAgo: 8, value: 23 },
        { minutesAgo: 3, value: 24 },
      ]);

      assert.isTrue(triggered);
    });

    it("does not trigger when a logged reading broke the condition within the lookback window", async () => {
      const triggered = await evaluateAutomationWithReadingsAsync([
        { minutesAgo: 8, value: 23 },
        { minutesAgo: 5, value: 18 },
        { minutesAgo: 3, value: 24 },
      ]);

      assert.isFalse(triggered);
    });
  });
});
