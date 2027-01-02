import type { ISensorsRepository } from "./ISensorsRepository";
import { toDeviceZoneNotFoundError } from "../device-zones/toDeviceZoneNotFoundError";
import { toSubcontrollerNotFoundError } from "../subcontrollers/toSubcontrollerNotFoundError";
import { SDBReading } from "@sproot/common/database/SDBReading";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Knex } from "knex";
import {
  BUCKET_MINUTES_TO_SENSOR_TABLE,
  DEFAULT_AGGREGATES,
  SENSOR_AGGREGATE_TABLES,
  SensorDataQueryRequest,
  SensorDataQueryResponse,
} from "@sproot/common/api/v2/QueryTypes";
import {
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

export class SensorsRepository extends HistoryRepository implements ISensorsRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<SDBSensor[]> {
    const sensors = await this.connection("sensors").select(
      "*",
      "subcontroller_id as subcontrollerId",
    );
    return this.normalizeSensors(sensors);
  }

  async getByIdAsync(id: number): Promise<SDBSensor[]> {
    const sensors = await this.connection("sensors")
      .select("*", "subcontroller_id as subcontrollerId")
      .where("id", id);
    return this.normalizeSensors(sensors);
  }

  async getDS18B20AddressesAsync(): Promise<SDBSensor[]> {
    const sensors = await this.connection("sensors as s")
      .leftJoin("subcontrollers as ed", "s.subcontroller_id", "ed.id")
      .select("s.*", "subcontroller_id as subcontrollerId", "ed.hostName")
      .whereIn("s.model", ["DS18B20", "ESP32_DS18B20"]);
    return this.normalizeSensors(sensors);
  }

  async addAsync(sensor: Omit<SDBSensor, "id">): Promise<number> {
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

  async updateAsync(sensor: SDBSensor): Promise<void> {
    try {
      await this.connection("sensors")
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
    return this.connection("sensors").where("id", sensorId).update({
      lowCalibrationPoint,
      highCalibrationPoint,
    });
  }

  async deleteAsync(id: number): Promise<void> {
    return this.connection("sensors").where("id", id).delete();
  }

  /** Saves the sensor's last readings, except those a failed read has cleared. */
  async addSensorReadingAsync(sensor: ISensorBase): Promise<void> {
    const promises = [];
    for (const readingType in sensor.lastReading) {
      const data = sensor.lastReading[readingType as ReadingType];
      if (data === undefined) {
        continue;
      }
      promises.push(
        this.connection("sensor_data").insert({
          sensor_id: sensor.id,
          metric: readingType,
          data,
          units: sensor.units[readingType as ReadingType],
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
    toIsoString: boolean = false,
  ): Promise<SDBReading[]> {
    const readings = await this.connection("sensors as s")
      .join("sensor_data as d", "s.id", "d.sensor_id")
      .select("metric", "data", "units", "logTime")
      .where("d.logTime", ">", getLookbackDate(since, minutes))
      .andWhere("d.sensor_id", sensor.id)
      .orderBy("d.logTime", "asc");

    return this.normalizeLogTimes(readings, toIsoString);
  }

  async getBucketedSensorReadingsAsync(
    sensor: ISensorBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
    toIsoString: boolean = false,
  ): Promise<SDBReading[]> {
    const bucketInterval = normalizeBucketMinutes(bucketMinutes);
    const aggregateViewName = BUCKET_MINUTES_TO_SENSOR_TABLE[bucketInterval] ?? null;
    if (!aggregateViewName) {
      return this.getSensorReadingsAsync(sensor, since, minutes, toIsoString);
    }

    const lookbackDate = getLookbackDate(since, minutes);
    const tailStart = getRecentTailStart(since, minutes, bucketInterval);
    const [aggregateResult, tailResult] = await Promise.all([
      this.connection.raw(
        `
          SELECT
            a.bucket AS "logTime",
            a.metric,
            COALESCE(raw.data::text, a.average_data::text) AS data,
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
            d.data::text AS data,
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

    return this.normalizeLogTimes(
      this.mergeHistory(
        this.getRawRows<SDBReading>(aggregateResult),
        this.getRawRows<SDBReading>(tailResult),
      ),
      toIsoString,
    );
  }

  async getDataAsync(request: SensorDataQueryRequest): Promise<SensorDataQueryResponse> {
    const downsample = request.downsample ?? "5m";
    const tableName = Object.hasOwn(SENSOR_AGGREGATE_TABLES, downsample)
      ? SENSOR_AGGREGATE_TABLES[downsample]
      : undefined;
    if (tableName) {
      return this.#queryAggregateAsync(request, tableName);
    }
    return this.#queryRawAsync(request, downsample);
  }

  async #queryAggregateAsync(
    request: SensorDataQueryRequest,
    aggregateTableName: string,
  ): Promise<SensorDataQueryResponse> {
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

  async #queryRawAsync(
    request: SensorDataQueryRequest,
    interval: string,
  ): Promise<SensorDataQueryResponse> {
    const limit = getPageLimit(request);
    const filter = this.buildHistoryFilter(request, "sensor_id", "logTime", request.readingTypes);
    const query = buildSensorRawQuery(this.connection, interval, filter, limit, request.percentile);

    const rows = await this.runDownsampledQueryAsync(query, interval);
    assertSingleReadingType(rows);
    return buildHistoryPage(
      rows,
      limit,
      SENSOR_HISTORY_COLUMNS,
      request.aggregates ?? DEFAULT_AGGREGATES,
    );
  }

  private normalizeSensors(sensors: SDBSensor[]): SDBSensor[] {
    return sensors.map((sensor) => ({
      ...sensor,
      lowCalibrationPoint: this.normalizeNullableNumber(sensor.lowCalibrationPoint),
      highCalibrationPoint: this.normalizeNullableNumber(sensor.highCalibrationPoint),
    }));
  }

  private normalizeNullableNumber(value: unknown): number | null {
    if (value == null) {
      return null;
    }

    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value === "bigint") {
      return Number(value);
    }

    const normalizedValue = Number(value);
    return Number.isFinite(normalizedValue) ? normalizedValue : null;
  }
}

/** A response holds one reading type, so rows of several cannot be returned or paged through. */
function assertSingleReadingType(rows: Array<Record<string, unknown>>): void {
  if (rows.some((row) => row["metric"] !== rows[0]!["metric"])) {
    throw new MultipleReadingTypesError("readingTypes must select a single reading type");
  }
}
