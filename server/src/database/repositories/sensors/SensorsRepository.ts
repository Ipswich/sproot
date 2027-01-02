import type { ISensorsRepository } from "./ISensorsRepository";
import { toDeviceZoneNotFoundError } from "../device-zones/toDeviceZoneNotFoundError";
import { toSubcontrollerNotFoundError } from "../subcontrollers/toSubcontrollerNotFoundError";
import { Reading } from "../../../sensors/Reading";
import { SensorConfiguration } from "../../../sensors/SensorConfiguration";
import { ISensorBase } from "../../../sensors/base/ISensorBase";
import { isPrecomputedInterval } from "@sproot/common/history/PrecomputedInterval";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Knex } from "knex";
import {
  BUCKET_MINUTES_TO_SENSOR_TABLE,
  DEFAULT_AGGREGATES,
  SensorDataQueryRequest,
  HistoryPage,
  SENSOR_AGGREGATE_TABLES,
} from "../../../history/QueryTypes";
import {
  buildDailyQuery,
  buildHistoryPage,
  buildSensorRawQuery,
  getLookbackDate,
  getPageLimit,
  getRecentTailStart,
  normalizeBucketMinutes,
  SENSOR_HISTORY_COLUMNS,
} from "../../historyQueries";
import { HistoryRepository, MultipleReadingTypesError } from "../utils/HistoryRepository";
import { settleAllAsync } from "../../../utils/settleAll";
import type { SensorDataRow, SensorRow } from "../../Rows";

function toSensorConfiguration(row: SensorRow): SensorConfiguration {
  return {
    id: row.id,
    name: row.name,
    model: row.model,
    subcontrollerId: row.subcontroller_id,
    address: row.address,
    color: row.color,
    pin: row.pin,
    deviceZoneId: row.deviceZoneId,
    lowCalibrationPoint: row.lowCalibrationPoint,
    highCalibrationPoint: row.highCalibrationPoint,
  };
}

export class SensorsRepository extends HistoryRepository implements ISensorsRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<SensorConfiguration[]> {
    return (await this.table("sensors").select("*")).map(toSensorConfiguration);
  }

  async getByIdAsync(id: number): Promise<SensorConfiguration[]> {
    const rows = await this.table("sensors").select("*").where("id", id);
    return rows.map(toSensorConfiguration);
  }

  async addAsync(sensor: Omit<SensorConfiguration, "id">): Promise<number> {
    try {
      return await this.insertAndGetIdAsync("sensors", {
        name: sensor.name,
        model: sensor.model,
        subcontroller_id: sensor.subcontrollerId ?? null,
        address: sensor.address,
        color: sensor.color,
        pin: sensor.pin,
        deviceZoneId: sensor.deviceZoneId ?? null,
        lowCalibrationPoint: sensor.lowCalibrationPoint,
        highCalibrationPoint: sensor.highCalibrationPoint,
      });
    } catch (error) {
      throw toSubcontrollerNotFoundError(
        toDeviceZoneNotFoundError(error, sensor.deviceZoneId),
        sensor.subcontrollerId,
      );
    }
  }

  async updateAsync(sensor: SensorConfiguration): Promise<void> {
    try {
      await this.table("sensors")
        .where("id", sensor.id)
        .update({
          name: sensor.name,
          model: sensor.model,
          subcontroller_id: sensor.subcontrollerId ?? null,
          address: sensor.address,
          color: sensor.color,
          pin: sensor.pin,
          deviceZoneId: sensor.deviceZoneId ?? null,
          lowCalibrationPoint: sensor.lowCalibrationPoint,
          highCalibrationPoint: sensor.highCalibrationPoint,
        });
    } catch (error) {
      throw toSubcontrollerNotFoundError(
        toDeviceZoneNotFoundError(error, sensor.deviceZoneId),
        sensor.subcontrollerId,
      );
    }
  }

  async updateSensorCalibrationAsync(
    sensorId: number,
    lowCalibrationPoint: number | null,
    highCalibrationPoint: number | null,
  ): Promise<void> {
    return this.table("sensors").where("id", sensorId).update({
      lowCalibrationPoint,
      highCalibrationPoint,
    });
  }

  async deleteAsync(id: number): Promise<void> {
    return this.table("sensors").where("id", id).delete();
  }

  /** Saves the sensor's last readings, except those a failed read has cleared. */
  async addSensorReadingAsync(sensor: ISensorBase): Promise<void> {
    const promises = [];
    for (const readingType of Object.keys(sensor.lastReading) as ReadingType[]) {
      const data = sensor.lastReading[readingType];
      if (data === undefined) {
        continue;
      }
      promises.push(
        this.table("sensor_data").insert({
          sensor_id: sensor.id,
          metric: readingType,
          data,
          units: sensor.units[readingType],
          logTime: this.getCurrentTimestampValue(),
        }),
      );
    }
    await settleAllAsync(promises, `Could not save the readings of sensor ${sensor.id}`);
  }

  async getSensorReadingsAsync(
    sensor: ISensorBase | { id: number },
    since: Date,
    minutes: number,
  ): Promise<Reading[]> {
    return this.connection("sensors as s")
      .join("sensor_data as d", "s.id", "d.sensor_id")
      .select<Pick<SensorDataRow, "metric" | "data" | "units" | "logTime">[]>(
        "metric",
        "data",
        "units",
        "logTime",
      )
      .where("d.logTime", ">", getLookbackDate(since, minutes))
      .andWhere("d.sensor_id", sensor.id)
      .orderBy("d.logTime", "asc");
  }

  async getBucketedSensorReadingsAsync(
    sensor: ISensorBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
  ): Promise<Reading[]> {
    const bucketInterval = normalizeBucketMinutes(bucketMinutes);
    const aggregateViewName = BUCKET_MINUTES_TO_SENSOR_TABLE[bucketInterval] ?? null;
    if (!aggregateViewName) {
      return this.getSensorReadingsAsync(sensor, since, minutes);
    }

    const lookbackDate = getLookbackDate(since, minutes);
    const tailStart = getRecentTailStart(since, minutes, bucketInterval);
    const [aggregateResult, tailResult] = await Promise.all([
      this.connection.raw(
        `
          SELECT
            a.bucket AS "logTime",
            a.metric,
            COALESCE(raw.data, a.average_data) AS data,
            COALESCE(raw.units, a.units) AS units
          FROM ${aggregateViewName} a
          LEFT JOIN sensor_data raw
            ON raw.sensor_id = a.sensor_id
            AND raw.metric = a.metric
            AND raw."logTime" = a.last_log_time
          WHERE a.sensor_id = ?
            AND a.bucket > ?
          ORDER BY a.bucket ASC, a.metric ASC
        `,
        [sensor.id, lookbackDate],
      ),
      this.connection.raw(
        `
          SELECT DISTINCT ON (
            time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime"),
            d.metric
          )
            time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime") AS "logTime",
            d.metric,
            d.data,
            d.units
          FROM sensor_data d
          WHERE d.sensor_id = ?
            AND d."logTime" > ?
          ORDER BY
            time_bucket(INTERVAL '${bucketInterval} minutes', d."logTime") ASC,
            d.metric ASC,
            d."logTime" DESC
        `,
        [sensor.id, tailStart],
      ),
    ]);

    return this.mergeHistory(
      this.getRawRows<Reading>(aggregateResult),
      this.getRawRows<Reading>(tailResult),
    );
  }

  async getDataAsync(request: SensorDataQueryRequest): Promise<HistoryPage> {
    const downsample = request.downsample ?? "5m";
    if (!isPrecomputedInterval(downsample)) {
      return this.#queryRawAsync(request, downsample);
    }
    return downsample === "1d"
      ? this.#queryDaysAsync(request)
      : this.#queryAggregateAsync(request, SENSOR_AGGREGATE_TABLES[downsample]);
  }

  async #queryDaysAsync(request: SensorDataQueryRequest): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const aggregates = request.aggregates ?? DEFAULT_AGGREGATES;
    const filterDevice: Knex.QueryCallback = (query) => {
      query.where("sensor_id", request.id);
      if (request.readingTypes?.length) {
        query.whereIn("metric", request.readingTypes);
      }
    };
    const days = await this.getRequestedDaysAsync(request, {
      history: "sensor_data",
      filterHistory: filterDevice,
      summaries: SENSOR_AGGREGATE_TABLES,
      filterSummaries: filterDevice,
    });
    const rows: Array<Record<string, unknown>> = days
      ? await buildDailyQuery(
          this.connection,
          SENSOR_AGGREGATE_TABLES,
          days,
          SENSOR_HISTORY_COLUMNS,
          {
            filter: this.buildDaysFilter(request, "sensor_id", days, request.readingTypes),
            limit,
            percentile: aggregates.includes("percentile") ? (request.percentile ?? 0.5) : null,
          },
        )
      : [];
    assertSingleReadingType(rows);
    return buildHistoryPage(rows, limit, SENSOR_HISTORY_COLUMNS, aggregates);
  }

  async #queryAggregateAsync(
    request: SensorDataQueryRequest,
    aggregateTableName: string,
  ): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const filter = this.buildHistoryFilter(request, "sensor_id", "bucket", request.readingTypes);

    const query = this.connection(aggregateTableName)
      .select(
        "bucket",
        "sensor_id",
        "metric",
        "units",
        "sample_count",
        "average_data",
        "minimum_data",
        "maximum_data",
        "stddev_data",
        "first_data",
        "last_data",
        this.connection.raw("approx_percentile(?, percentile_sketch) AS percentile_data", [
          request.percentile ?? 0.5,
        ]),
      )
      .where(filter)
      .orderBy("bucket", "DESC")
      .limit(limit + 1);

    const rows = (await query) as Array<Record<string, unknown>>;
    assertSingleReadingType(rows);
    return buildHistoryPage(
      rows,
      limit,
      SENSOR_HISTORY_COLUMNS,
      request.aggregates ?? DEFAULT_AGGREGATES,
    );
  }

  async #queryRawAsync(request: SensorDataQueryRequest, interval: string): Promise<HistoryPage> {
    const limit = getPageLimit(request);
    const filter = this.buildHistoryFilter(request, "sensor_id", "logTime", request.readingTypes);
    const query = buildSensorRawQuery(
      this.connection,
      this.getRawBucket(request, interval),
      filter,
      limit,
      request.percentile,
    );

    const rows = await this.runDownsampledQueryAsync(query, interval);
    assertSingleReadingType(rows);
    return buildHistoryPage(
      rows,
      limit,
      SENSOR_HISTORY_COLUMNS,
      request.aggregates ?? DEFAULT_AGGREGATES,
    );
  }
}

/** A response holds one reading type, so rows of several cannot be returned or paged through. */
function assertSingleReadingType(rows: Array<Record<string, unknown>>): void {
  if (rows.some((row) => row["metric"] !== rows[0]!["metric"])) {
    throw new MultipleReadingTypesError("readingTypes must select a single reading type");
  }
}
