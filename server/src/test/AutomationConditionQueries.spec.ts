import { assert } from "chai";
import { Knex } from "knex";
import { ConditionOperator, OutputConditionMetric } from "@sproot/common/automation/ConditionTypes";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { app } from "./setup";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { AutomationsRepository } from "../database/repositories/automations/AutomationsRepository";
import { SensorConditionsRepository } from "../database/repositories/automations/conditions/SensorConditionsRepository";
import { OutputConditionsRepository } from "../database/repositories/automations/conditions/OutputConditionsRepository";
import winston from "winston";
import { AutomationService } from "../automation/AutomationService";
import { MemoryEventBus } from "../eventbus/MemoryEventBus";
import { Events } from "../eventbus/events/Events";
import { AutomationsEvaluatedPayload } from "../eventbus/events/automations/AutomationsEvaluatedEvent";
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
      metric: OutputConditionMetric = "value",
    ): Promise<Date | null> {
      return repository.getMostRecentViolationAsync(
        outputId,
        metric,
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

    it("compares whole levels with a fractional value", async () => {
      const outputId = await insertOutputAsync();
      await insertOutputReadingsAsync(outputId, [
        { minutesAgo: 2, value: 8 },
        { minutesAgo: 4, value: 7 },
      ]);

      assert.deepEqual(await getViolationAsync(outputId, "greater", 7.5), minutesBefore(now, 4));
    });

    it("compares watts for a condition on power, and skips minutes without a reading", async () => {
      const outputId = await insertOutputAsync();
      const row = { output_id: outputId, value: 100, controlMode: "automatic" };
      await knex("output_data").insert([
        { ...row, watts: null, logTime: minutesBefore(now, 2) },
        { ...row, watts: 0, logTime: minutesBefore(now, 4) },
        { ...row, watts: 8.5, logTime: minutesBefore(now, 6) },
        { ...row, watts: 9, logTime: minutesBefore(now, 8) },
      ]);

      assert.deepEqual(
        await getViolationAsync(outputId, "less", 5, LOOKBACK_MINUTES, "watts"),
        minutesBefore(now, 6),
      );
    });

    describe("for a condition on power", () => {
      const getPowerViolationAsync = (outputId: number) =>
        getViolationAsync(outputId, "less", 5, LOOKBACK_MINUTES, "watts");

      /** One row a minute, from the oldest to one minute ago. */
      async function insertMinutesAsync(rows: { value: number; watts: number | null }[]) {
        const outputId = await insertOutputAsync();
        await knex("output_data").insert(
          rows.map((row, index) => ({
            ...row,
            output_id: outputId,
            controlMode: "automatic",
            logTime: minutesBefore(now, rows.length - index),
          })),
        );
        return outputId;
      }
      const repeat = <T>(count: number, row: T): T[] => Array.from({ length: count }, () => row);

      it("counts a switch on or off", async () => {
        const off = { value: 0, watts: 0 };
        const on = { value: 100, watts: 0 };
        const switchedOn = await insertMinutesAsync([...repeat(4, off), ...repeat(3, on)]);
        const switchedOff = await insertMinutesAsync([...repeat(4, on), ...repeat(2, off)]);

        assert.deepEqual(await getPowerViolationAsync(switchedOn), minutesBefore(now, 3));
        assert.deepEqual(await getPowerViolationAsync(switchedOff), minutesBefore(now, 2));
      });

      it("counts the minutes from 5 minutes after the last reading", async () => {
        const reading = { value: 100, watts: 0 };
        const gap = { value: 100, watts: null };
        const short = await insertMinutesAsync([reading, ...repeat(4, gap), ...repeat(2, reading)]);
        const long = await insertMinutesAsync([reading, ...repeat(5, gap), ...repeat(2, reading)]);

        assert.isNull(await getPowerViolationAsync(short));
        assert.deepEqual(await getPowerViolationAsync(long), minutesBefore(now, 3));
      });
    });

    it("ignores values logged by other outputs", async () => {
      const outputId = await insertOutputAsync();
      const otherOutputId = await insertOutputAsync();
      await insertOutputReadingsAsync(outputId, [{ minutesAgo: 2, value: 25 }]);
      await insertOutputReadingsAsync(otherOutputId, [{ minutesAgo: 3, value: 10 }]);

      assert.isNull(await getViolationAsync(outputId, "greater", 20));
    });
  });

  describe("condition repositories' getAsync", () => {
    let automationsRepository: AutomationsRepository;

    before(() => {
      automationsRepository = new AutomationsRepository(knex);
    });

    async function addAutomationAsync(): Promise<number> {
      const automationId = await automationsRepository.addAsync("Condition types", "and");
      automationIds.push(automationId);
      return automationId;
    }

    it("returns a sensor condition's comparison value as a number", async () => {
      const automationId = await addAutomationAsync();
      const sensorId = await insertSensorAsync();
      await automationsRepository.conditions.sensor.addAsync(
        automationId,
        "allOf",
        "equal",
        20.5,
        null,
        sensorId,
        ReadingType.temperature,
      );

      const [condition] = await automationsRepository.conditions.sensor.getAsync(automationId);

      assert.strictEqual(condition!.comparisonValue, 20.5);
    });

    it("returns an output condition's comparison value as a number", async () => {
      const automationId = await addAutomationAsync();
      const outputId = await insertOutputAsync();
      await automationsRepository.conditions.output.addAsync(
        automationId,
        "allOf",
        "equal",
        42.25,
        null,
        outputId,
        "watts",
      );

      const [condition] = await automationsRepository.conditions.output.getAsync(automationId);

      assert.strictEqual(condition!.comparisonValue, 42.25);
      assert.equal(condition!.metric, "watts");
    });
  });

  describe("AutomationService evaluating an automation from the database", () => {
    /**
     * Far enough from the wall clock that a lookback query that read the real time finds no readings,
     * and recent enough that a retention job running during the tests keeps them.
     */
    const evaluatedAt = minutesBefore(now, 30 * 24 * 60);

    type AutomationOptions = {
      operator: ConditionOperator;
      comparisonValue: number;
      lookbackMinutes: number | null;
      readings: Reading[];
      currentReading: string;
    };

    /**
     * Builds an automation whose only condition is "temperature <operator> <comparisonValue>" with
     * the given lookback, logs the readings for its sensor, and loads it into a new
     * AutomationService. isTriggeredAtAsync reports whether the service triggers it at a time. The
     * service loads every automation in the database, so only this automation's entry in the
     * triggered event is checked.
     */
    async function createAutomationAsync(options: AutomationOptions) {
      const automationsRepository = new AutomationsRepository(knex);
      const sensorId = await insertSensorAsync();
      const automationId = await automationsRepository.addAsync("Lookback automation", "and");
      automationIds.push(automationId);
      await automationsRepository.conditions.sensor.addAsync(
        automationId,
        "allOf",
        options.operator,
        options.comparisonValue,
        options.lookbackMinutes,
        sensorId,
        ReadingType.temperature,
      );
      await insertSensorReadingsAsync(sensorId, options.readings, evaluatedAt);

      const sensor = {
        lastReading: { [ReadingType.temperature]: options.currentReading },
        lastReadingTime: evaluatedAt,
      };
      const sensorList = {
        sensors: { [sensorId]: sensor },
        isReplacing: () => false,
      } as unknown as SensorList;
      const outputList = { outputs: {}, isReplacing: () => false } as unknown as OutputList;
      const logger = winston.createLogger({ silent: true });
      const eventBus = new MemoryEventBus(logger);
      let triggered: AutomationsEvaluatedPayload | undefined;
      eventBus.subscribe(Events.AUTOMATIONS_EVALUATED_EVENT, (event) => {
        triggered = event.payload;
      });
      const service = await AutomationService.createInstanceAsync(
        automationsRepository,
        eventBus,
        sensorList,
        outputList,
        undefined,
        logger,
      );

      const isTriggeredAtAsync = async (now: Date): Promise<boolean> => {
        await service.evaluateAllAutomationsAsync(now);
        assert.exists(triggered);
        return triggered!.triggered.has(automationId);
      };
      return { sensor, isTriggeredAtAsync };
    }

    async function evaluateAutomationAsync(options: AutomationOptions): Promise<boolean> {
      const { isTriggeredAtAsync } = await createAutomationAsync(options);
      return isTriggeredAtAsync(evaluatedAt);
    }

    it("triggers when every reading in the lookback window satisfies the condition", async () => {
      const triggered = await evaluateAutomationAsync({
        operator: "greater",
        comparisonValue: 20,
        lookbackMinutes: 10,
        readings: [
          { minutesAgo: 15, value: 12 },
          { minutesAgo: 8, value: 23 },
          { minutesAgo: 3, value: 24 },
        ],
        currentReading: "25",
      });

      assert.isTrue(triggered);
    });

    it("does not trigger when a logged reading broke the condition within the lookback window", async () => {
      const triggered = await evaluateAutomationAsync({
        operator: "greater",
        comparisonValue: 20,
        lookbackMinutes: 10,
        readings: [
          { minutesAgo: 8, value: 23 },
          { minutesAgo: 5, value: 18 },
          { minutesAgo: 3, value: 24 },
        ],
        currentReading: "25",
      });

      assert.isFalse(triggered);
    });

    it("matches a decimal comparison value stored in the database exactly", async () => {
      const triggered = await evaluateAutomationAsync({
        operator: "equal",
        comparisonValue: 20.5,
        lookbackMinutes: null,
        readings: [{ minutesAgo: 2, value: 20.5 }],
        currentReading: "20.5",
      });

      assert.isTrue(triggered);
    });

    it("stops triggering when the sensor fails, and waits out the lookback after it recovers", async () => {
      const { sensor, isTriggeredAtAsync } = await createAutomationAsync({
        operator: "less",
        comparisonValue: 18,
        lookbackMinutes: 10,
        readings: [{ minutesAgo: 3, value: 15 }],
        currentReading: "15",
      });
      const minutesLater = (minutes: number) =>
        new Date(evaluatedAt.getTime() + minutes * MINUTE_MS);

      assert.isTrue(await isTriggeredAtAsync(evaluatedAt));
      assert.isTrue(await isTriggeredAtAsync(minutesLater(5)));
      assert.isFalse(await isTriggeredAtAsync(minutesLater(6)));

      sensor.lastReadingTime = minutesLater(7);
      assert.isFalse(await isTriggeredAtAsync(minutesLater(7)));
      sensor.lastReadingTime = minutesLater(16);
      assert.isTrue(await isTriggeredAtAsync(minutesLater(16)));
    });
  });
});
