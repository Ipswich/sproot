import {
  BUCKET_MINUTES_TO_OUTPUT_TABLE,
  DEFAULT_AGGREGATES,
  getDefaultOutputAggregates,
  OUTPUT_AGGREGATE_TABLES,
  OUTPUT_POWER_AGGREGATE_TABLES,
  OutputDataQueryRequest,
  HistoryPage,
} from "../../../history/QueryTypes";
import { type DayBuckets, startOnTheHour } from "../../../history/dayBuckets";
import { isPrecomputedInterval } from "@sproot/common/history/PrecomputedInterval";
import { OUTPUT_METRIC_UNITS, OutputPowerMetric } from "@sproot/common/outputs/OutputMetric";
import type { IOutputsRepository } from "./IOutputsRepository";
import { toDeviceZoneNotFoundError } from "../device-zones/toDeviceZoneNotFoundError";
import { toSubcontrollerNotFoundError } from "../subcontrollers/toSubcontrollerNotFoundError";
import { OutputConfiguration } from "../../../outputs/OutputConfiguration";
import { OutputModeState } from "../../../outputs/OutputModeState";
import { ControlMode, IOutputBase, OutputPowerValues } from "../../../outputs/base/IOutputBase";
import { Knex } from "knex";
import { OUTPUT_HISTORY_INTERVAL_MINUTES } from "../../../utils/Constants";
import {
  buildDailyQuery,
  buildHistoryPage,
  buildOutputRawQuery,
  dayBucket,
  getLookbackDate,
  getPageLimit,
  getRecentTailStart,
  normalizeBucketMinutes,
  OUTPUT_HISTORY_COLUMNS,
} from "../../historyQueries";
import { HistoryRepository } from "../utils/HistoryRepository";
import type { OutputDataRow, OutputRow } from "../../Rows";

function toOutputConfiguration(row: OutputRow): OutputConfiguration {
  return {
    id: row.id,
    model: row.model,
    subcontrollerId: row.subcontroller_id,
    address: row.address,
    name: row.name,
    pin: row.pin,
    deviceZoneId: row.deviceZoneId,
    parentOutputId: row.parentOutputId,
    isPwm: row.isPwm,
    isInvertedPwm: row.isInvertedPwm,
    color: row.color,
    automationTimeout: row.automationTimeout,
    failsafeValue: row.failsafeValue,
  };
}

export class OutputsRepository extends HistoryRepository implements IOutputsRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<OutputConfiguration[]> {
    return (await this.table("outputs").select("*")).map(toOutputConfiguration);
  }

  async getByIdAsync(id: number): Promise<OutputConfiguration[]> {
    const rows = await this.table("outputs").select("*").where("id", id);
    return rows.map(toOutputConfiguration);
  }

  async addAsync(output: Omit<OutputConfiguration, "id">): Promise<number> {
    try {
      return await this.insertAndGetIdAsync("outputs", {
        name: output.name,
        model: output.model,
        subcontroller_id: output.subcontrollerId ?? null,
        address: output.address,
        color: output.color,
        pin: output.pin,
        deviceZoneId: output.deviceZoneId ?? null,
        isPwm: output.isPwm,
        isInvertedPwm: output.isInvertedPwm,
        automationTimeout: output.automationTimeout,
        failsafeValue: output.failsafeValue,
      });
    } catch (error) {
      throw toSubcontrollerNotFoundError(
        toDeviceZoneNotFoundError(error, output.deviceZoneId),
        output.subcontrollerId,
      );
    }
  }

  async updateAsync(output: OutputConfiguration): Promise<void> {
    if (output.parentOutputId === output.id) {
      throw new Error("Output cannot be its own parent");
    }

    try {
      await this.table("outputs")
        .where("id", output.id)
        .update({
          name: output.name,
          model: output.model,
          subcontroller_id: output.subcontrollerId ?? null,
          address: output.address,
          color: output.color,
          pin: output.pin,
          deviceZoneId: output.deviceZoneId ?? null,
          parentOutputId: output.parentOutputId ?? null,
          isPwm: output.isPwm,
          isInvertedPwm: output.isInvertedPwm,
          automationTimeout: output.automationTimeout,
          failsafeValue: output.failsafeValue,
        });
    } catch (error) {
      throw toSubcontrollerNotFoundError(
        toDeviceZoneNotFoundError(error, output.deviceZoneId),
        output.subcontrollerId,
      );
    }
  }

  async deleteAsync(id: number): Promise<void> {
    return this.table("outputs").where("id", id).delete();
  }

  async addOutputStateAsync(
    output: {
      id: number;
      value: number;
      controlMode: ControlMode;
    } & Partial<OutputPowerValues>,
  ): Promise<void> {
    return this.table("output_data").insert({
      output_id: output.id,
      value: output.value,
      controlMode: output.controlMode,
      logTime: this.getCurrentTimestampValue(),
      watts: output.watts ?? null,
      volts: output.volts ?? null,
      amps: output.amps ?? null,
    });
  }

  async updateLastOutputStateAsync(output: {
    id: number;
    value: number;
    controlMode: ControlMode;
  }): Promise<void> {
    return this.table("outputs").where("id", output.id).update({
      lastValue: output.value,
      lastControlMode: output.controlMode,
      lastStateUpdate: this.getCurrentTimestampValue(),
    });
  }

  async getLastOutputStateAsync(outputId: number): Promise<OutputModeState[]> {
    const rows = await this.table("outputs")
      .where("id", outputId)
      .select("lastControlMode", "lastValue", "lastStateUpdate");
    return rows.map((row) => ({
      controlMode: row.lastControlMode,
      value: row.lastValue,
      logTime: row.lastStateUpdate,
    }));
  }

  async getOutputStatesAsync(
    output: IOutputBase | { id: number },
    since: Date,
    minutes: number,
  ): Promise<OutputModeState[]> {
    return this.connection("outputs as o")
      .join("output_data as d", "o.id", "d.output_id")
      .select<Pick<OutputDataRow, "value" | "controlMode" | "logTime">[]>(
        "d.value",
        "d.controlMode",
        "d.logTime",
      )
      .where("d.logTime", ">", getLookbackDate(since, minutes))
      .andWhere("d.output_id", output.id)
      .orderBy("d.logTime", "asc");
  }

  async getBucketedOutputStatesAsync(
    output: IOutputBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
  ): Promise<OutputModeState[]> {
    const bucketInterval = normalizeBucketMinutes(bucketMinutes);
    const aggregateViewName = BUCKET_MINUTES_TO_OUTPUT_TABLE[bucketInterval] ?? null;
    if (!aggregateViewName) {
      return this.getOutputStatesAsync(output, since, minutes);
    }

    const lookbackDate = getLookbackDate(since, minutes);
    const tailStart = getRecentTailStart(since, minutes, bucketInterval);
    const [aggregateResult, tailResult] = await Promise.all([
      this.connection.raw(
        `
          SELECT
            a.bucket AS "logTime",
            raw.value,
            raw."controlMode"
          FROM ${aggregateViewName} a
          LEFT JOIN output_data raw
            ON raw.output_id = a.output_id
            AND raw."logTime" = a.last_log_time
          WHERE a.output_id = ?
            AND a.bucket > ?
          ORDER BY a.bucket ASC
        `,
        [output.id, lookbackDate],
      ),
      this.connection.raw(
        `
          SELECT DISTINCT ON (time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime"))
            time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime") AS "logTime",
            d.value,
            d."controlMode"
          FROM output_data d
          WHERE d.output_id = ?
            AND d."logTime" > ?
          ORDER BY
            time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime") ASC,
            d."logTime" DESC
        `,
        [output.id, tailStart],
      ),
    ]);

    return this.mergeHistory(
      this.getRawRows<OutputModeState>(aggregateResult),
      this.getRawRows<OutputModeState>(tailResult),
    );
  }

  /** The daily summary outlives the 5 minute one, but does not include the current day. */
  async hasPowerHistoryAsync(outputId: number): Promise<boolean> {
    const [recent, daily] = await Promise.all([
      this.connection("output_power_5m").where("output_id", outputId).first("output_id"),
      this.connection("output_power_1d").where("output_id", outputId).first("output_id"),
    ]);
    return recent !== undefined || daily !== undefined;
  }

  async getDataAsync(request: OutputDataQueryRequest): Promise<HistoryPage> {
    if (request.metric !== undefined && request.metric !== "value") {
      return this.#queryPowerAsync(request, request.metric);
    }
    const downsample = request.downsample ?? "5m";
    if (!isPrecomputedInterval(downsample)) {
      return this.#queryRawAsync(request, downsample);
    }
    return downsample === "1d"
      ? this.#queryDaysAsync(request)
      : this.#queryAggregateAsync(request, OUTPUT_AGGREGATE_TABLES[downsample]);
  }

  async #queryDaysAsync(request: OutputDataQueryRequest): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const aggregates = request.aggregates ?? DEFAULT_AGGREGATES;
    const filterDevice: Knex.QueryCallback = (query) => query.where("output_id", request.id);
    const days = await this.getRequestedDaysAsync(request, {
      history: "output_data",
      filterHistory: filterDevice,
      summaries: OUTPUT_AGGREGATE_TABLES,
      filterSummaries: filterDevice,
    });
    const rows: Array<Record<string, unknown>> = days
      ? await this.#joinOutputs(
          buildDailyQuery(this.connection, OUTPUT_AGGREGATE_TABLES, days, OUTPUT_HISTORY_COLUMNS, {
            filter: this.buildDaysFilter(request, "output_id", days),
            limit,
            percentile: aggregates.includes("percentile") ? (request.percentile ?? 0.5) : null,
          }),
        )
      : [];
    return buildHistoryPage(
      rows.map((row) => ({ ...row, output_units: "%" })),
      limit,
      OUTPUT_HISTORY_COLUMNS,
      aggregates,
    );
  }

  async #queryAggregateAsync(
    request: OutputDataQueryRequest,
    aggregateTableName: string,
  ): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const filter = this.buildHistoryFilter(request, "output_id", "bucket");

    const query = this.connection(aggregateTableName)
      .join("outputs", `${aggregateTableName}.output_id`, "outputs.id")
      .select(
        "bucket",
        "output_id",
        this.connection.raw('"outputs"."name" as output_name'),
        this.connection.raw("'%' as output_units"),
        "sample_count",
        "average_value",
        "minimum_value",
        "maximum_value",
        "stddev_value",
        "first_value",
        "last_value",
        this.connection.raw("approx_percentile(?, percentile_sketch) AS percentile_value", [
          request.percentile ?? 0.5,
        ]),
      )
      .where(filter)
      .orderBy("bucket", "DESC")
      .limit(limit + 1);

    const rows = (await query) as Array<Record<string, unknown>>;
    return buildHistoryPage(
      rows,
      limit,
      OUTPUT_HISTORY_COLUMNS,
      request.aggregates ?? DEFAULT_AGGREGATES,
    );
  }

  async #queryRawAsync(request: OutputDataQueryRequest, interval: string): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const filter = this.buildHistoryFilter(request, "output_id", "logTime");
    const query = buildOutputRawQuery(
      this.connection,
      this.getRawBucket(request, interval),
      filter,
      limit,
      request.percentile,
    );

    const rows = await this.runDownsampledQueryAsync(query, interval);
    return buildHistoryPage(
      rows,
      limit,
      OUTPUT_HISTORY_COLUMNS,
      request.aggregates ?? DEFAULT_AGGREGATES,
    );
  }

  /** Adds the name of each row's output, newest row first. */
  #joinOutputs(rows: Knex.QueryBuilder): Knex.QueryBuilder {
    return this.connection
      .from(rows.as("history"))
      .join("outputs", "history.output_id", "outputs.id")
      .select("history.*", "outputs.name as output_name")
      .orderBy("history.bucket", "desc");
  }

  /** `days` are the ones to return for an interval of "1d". Returns null when there are none. */
  #buildPowerQuery(
    request: OutputDataQueryRequest,
    interval: string,
    column: PowerColumn,
    days: DayBuckets | null,
  ): Knex.QueryBuilder | null {
    if (!isPrecomputedInterval(interval)) {
      return this.#buildRawPowerQuery(request, interval, column);
    }
    return interval === "1d"
      ? days && this.#buildDailyPowerQuery(request, column, days)
      : this.#buildPowerSummaryQuery(request, OUTPUT_POWER_AGGREGATE_TABLES[interval], column);
  }

  #buildPowerSummaryQuery(
    request: OutputDataQueryRequest,
    viewName: string,
    column: PowerColumn,
  ): Knex.QueryBuilder {
    return this.connection(viewName)
      .select(
        "bucket",
        "output_id",
        `${column}_count as sample_count`,
        `${column}_average as average_value`,
        `${column}_minimum as minimum_value`,
        `${column}_maximum as maximum_value`,
        "watts_sum",
      )
      .where(this.buildHistoryFilter(request, "output_id", "bucket"))
      .where(`${column}_count`, ">", 0);
  }

  #getPowerDaysAsync(
    request: OutputDataQueryRequest,
    column: PowerColumn,
  ): Promise<DayBuckets | null> {
    return this.getRequestedDaysAsync(request, {
      history: "output_data",
      filterHistory: (query) => query.where("output_id", request.id).whereNotNull(column),
      summaries: OUTPUT_POWER_AGGREGATE_TABLES,
      filterSummaries: (query) =>
        query.where("output_id", request.id).where(`${column}_count`, ">", 0),
    });
  }

  #buildDailyPowerQuery(
    request: OutputDataQueryRequest,
    column: PowerColumn,
    days: DayBuckets,
  ): Knex.QueryBuilder {
    const raw = (sql: string) => this.connection.raw(sql);
    return this.connection(OUTPUT_POWER_AGGREGATE_TABLES[startOnTheHour(days) ? "1h" : "5m"])
      .select(
        this.connection.raw("? AS bucket", [dayBucket(this.connection, "bucket", days)]),
        "output_id",
        raw(`SUM(${column}_count) AS sample_count`),
        raw(`SUM(${column}_average * ${column}_count) / SUM(${column}_count) AS average_value`),
        raw(`MIN(${column}_minimum) AS minimum_value`),
        raw(`MAX(${column}_maximum) AS maximum_value`),
        raw("SUM(watts_sum) AS watts_sum"),
      )
      .where(this.buildDaysFilter(request, "output_id", days))
      .where(`${column}_count`, ">", 0)
      .groupByRaw("1, 2");
  }

  #buildRawPowerQuery(
    request: OutputDataQueryRequest,
    interval: string,
    column: PowerColumn,
  ): Knex.QueryBuilder {
    return this.table("output_data")
      .select(
        this.connection.raw("? AS bucket", [this.getRawBucket(request, interval)]),
        "output_id",
      )
      .count(`${column} as sample_count`)
      .avg(`${column} as average_value`)
      .min(`${column} as minimum_value`)
      .max(`${column} as maximum_value`)
      .sum("watts as watts_sum")
      .where(this.buildHistoryFilter(request, "output_id", "logTime"))
      .whereNotNull(column)
      .groupBy("bucket", "output_id");
  }

  async #queryPowerAsync(
    request: OutputDataQueryRequest,
    metric: OutputPowerMetric,
  ): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const interval = request.downsample ?? "5m";
    const column = metric === "energy" ? "watts" : metric;
    const days = interval === "1d" ? await this.#getPowerDaysAsync(request, column) : null;
    const buckets = this.#buildPowerQuery(request, interval, column, days);
    const query = buckets && this.#joinOutputs(buckets).limit(limit + 1);
    const rows: Array<Record<string, unknown>> = !query
      ? []
      : isPrecomputedInterval(interval)
        ? await query
        : await this.runDownsampledQueryAsync(query, interval);

    return buildHistoryPage(
      rows.map((row) => ({
        ...row,
        output_units: OUTPUT_METRIC_UNITS[metric],
        ...(metric === "energy" ? { sum_value: wattsToKilowattHours(row["watts_sum"]) } : {}),
      })),
      limit,
      OUTPUT_HISTORY_COLUMNS,
      request.aggregates ?? getDefaultOutputAggregates(metric),
    );
  }
}

type PowerColumn = Exclude<OutputPowerMetric, "energy">;

function wattsToKilowattHours(sumOfWatts: unknown): number {
  return (Number(sumOfWatts) * OUTPUT_HISTORY_INTERVAL_MINUTES) / 60 / 1000;
}
