// ============================================================
// Data Query API Types — shared between server and client
// ============================================================

// Aggregate functions supported in query responses
export const VALID_AGGREGATES = [
  "min",
  "max",
  "avg",
  "count",
  "sum",
  "stddev",
  "percentile",
  "first",
  "last",
] as const;
export type Aggregate = (typeof VALID_AGGREGATES)[number];

// Downsample intervals — supports any PostgreSQL INTERVAL string.
// Known intervals (5m, 1h, 1d) map to continuous aggregate tables for best performance.
// Other intervals (1m, 15 minutes, 4 hours, etc.) compute on-the-fly from raw data.
export type Downsample = string; // accepts any PostgreSQL INTERVAL string

export const DOWNSAMPLE_TO_BUCKET_MINUTES: Record<string, number> = {
  "5m": 5,
  "1h": 60,
  "1d": 1440,
};

export const DEFAULT_LIMIT = 500;
export const MAX_LIMIT = 10000;
export const MAX_ARRAY_SIZE = 1000;
export const DEFAULT_AGGREGATES: Aggregate[] = ["avg", "min", "max"];

export const VALID_OUTPUT_METRICS = ["value", "watts", "volts", "amps", "energy"] as const;
export type OutputMetric = (typeof VALID_OUTPUT_METRICS)[number];
export type OutputPowerMetric = Exclude<OutputMetric, "value">;

export const OUTPUT_METRIC_UNITS: Record<OutputMetric, string> = {
  value: "%",
  watts: "W",
  volts: "V",
  amps: "A",
  energy: "kWh",
};

const OUTPUT_METRIC_AGGREGATES: Record<OutputMetric, readonly Aggregate[]> = {
  value: VALID_AGGREGATES,
  watts: ["min", "max", "avg", "count"],
  volts: ["min", "max", "avg", "count"],
  amps: ["min", "max", "avg", "count"],
  energy: ["sum"],
};

export function getDefaultOutputAggregates(metric: OutputMetric = "value"): Aggregate[] {
  return metric === "energy" ? ["sum"] : [...DEFAULT_AGGREGATES];
}

// ---------------------------------------------------------------------------
// Table name mappings for TimescaleDB continuous aggregates
// ---------------------------------------------------------------------------

export const SENSOR_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "sensor_data_5m",
  "1h": "sensor_data_1h",
  "1d": "sensor_data_1d",
};

export const OUTPUT_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "output_data_5m",
  "1h": "output_data_1h",
  "1d": "output_data_1d",
};

export const OUTPUT_POWER_AGGREGATE_TABLES: Record<string, string> = {
  "5m": "output_power_5m",
  "1h": "output_power_1h",
  "1d": "output_power_1d",
};

export const BUCKET_MINUTES_TO_SENSOR_TABLE: Record<number, string> = {
  5: "sensor_data_5m",
  60: "sensor_data_1h",
  1440: "sensor_data_1d",
};

export const BUCKET_MINUTES_TO_OUTPUT_TABLE: Record<number, string> = {
  5: "output_data_5m",
  60: "output_data_1h",
  1440: "output_data_1d",
};

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

export interface DataQueryRequestBase {
  timeRange: {
    start: string; // ISO 8601
    end: string; // ISO 8601
  };
  downsample?: Downsample;
  cursor?: string; // base64-encoded ISO 8601 timestamp
  limit?: number;
}

export interface SensorDataQueryRequest extends DataQueryRequestBase {
  id: number;
  readingTypes?: string[];
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

export interface OutputDataQueryRequest extends DataQueryRequestBase {
  id: number;
  metric?: OutputMetric;
  aggregates?: Aggregate[];
  percentile?: number; // 0-1, default 0.5
}

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export interface DataQueryResponseBase {
  data: unknown;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}

export interface DataQueryXAxis {
  field: string;
  values: string[];
}

export interface DeviceDataQueryRow {
  id: number;
  name: string;
  units: string;
  statistics: Record<string, (number | null)[]>;
}

export interface SensorDataQueryResponse {
  xAxis: DataQueryXAxis;
  data: DeviceDataQueryRow | null;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}

export interface OutputDataQueryResponse {
  xAxis: DataQueryXAxis;
  data: DeviceDataQueryRow | null;
  nextCursor?: string; // base64-encoded ISO 8601 timestamp for next page
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface ValidationResult {
  valid: true;
  data: unknown;
}

export interface ValidationFailure {
  valid: false;
  errors: string[];
}

export type ValidationResultType = ValidationResult | ValidationFailure;

// ---------------------------------------------------------------------------
// Cursor types
// ---------------------------------------------------------------------------

export interface CursorPayload {
  timestamp: string; // ISO 8601
}

// ---------------------------------------------------------------------------
// Validation functions
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeNumericValue(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  const trimmed = value.trim();
  if (trimmed === "") {
    return Number.NaN;
  }

  const parsed = Number(trimmed);
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

function normalizeStringList(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value;
  }

  if (typeof value === "string") {
    return [value];
  }

  return value;
}

function normalizeTimeRange(req: Record<string, unknown>): Record<string, unknown> {
  const next = { ...req };
  const existingTimeRange = isRecord(next["timeRange"])
    ? { ...(next["timeRange"] as Record<string, unknown>) }
    : {};

  const start = next["timeRange.start"];
  if (typeof start === "string") {
    existingTimeRange["start"] = start;
    delete next["timeRange.start"];
  }

  const end = next["timeRange.end"];
  if (typeof end === "string") {
    existingTimeRange["end"] = end;
    delete next["timeRange.end"];
  }

  const bracketStart = next["timeRange[start]"];
  if (typeof bracketStart === "string") {
    existingTimeRange["start"] = bracketStart;
    delete next["timeRange[start]"];
  }

  const bracketEnd = next["timeRange[end]"];
  if (typeof bracketEnd === "string") {
    existingTimeRange["end"] = bracketEnd;
    delete next["timeRange[end]"];
  }

  if (Object.keys(existingTimeRange).length > 0) {
    next["timeRange"] = existingTimeRange;
  }

  return next;
}

function normalizeRequestShape(params: unknown, query: unknown): Record<string, unknown> {
  let req: Record<string, unknown> = {};
  if (params && typeof params === "object") {
    req = { ...req, ...(params as Record<string, unknown>) };
  }
  if (query && typeof query === "object") {
    req = { ...req, ...(query as Record<string, unknown>) };
  }

  req = normalizeTimeRange(req);

  if ("id" in req) {
    req["id"] = normalizeNumericValue(req["id"]);
  }
  if ("limit" in req) {
    req["limit"] = normalizeNumericValue(req["limit"]);
  }
  if ("percentile" in req) {
    req["percentile"] = normalizeNumericValue(req["percentile"]);
  }
  if ("readingTypes" in req) {
    req["readingTypes"] = normalizeStringList(req["readingTypes"]);
  }
  if ("aggregates" in req) {
    req["aggregates"] = normalizeStringList(req["aggregates"]);
  }

  return req;
}

function validateTimeRange(
  timeRange: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (!timeRange || typeof timeRange !== "object") {
    return { valid: false, errors: ["timeRange is required"] };
  }

  const tr = timeRange as Record<string, unknown>;
  if (!tr["start"] || typeof tr["start"] !== "string") {
    return { valid: false, errors: ["timeRange.start is required and must be a string"] };
  }
  if (!tr["end"] || typeof tr["end"] !== "string") {
    return { valid: false, errors: ["timeRange.end is required and must be a string"] };
  }

  const startDate = new Date(tr["start"]);
  const endDate = new Date(tr["end"]);

  if (isNaN(startDate.getTime())) {
    return { valid: false, errors: ["timeRange.start is not a valid ISO 8601 date"] };
  }
  if (isNaN(endDate.getTime())) {
    return { valid: false, errors: ["timeRange.end is not a valid ISO 8601 date"] };
  }

  if (endDate <= startDate) {
    return { valid: false, errors: ["timeRange.end must be after timeRange.start"] };
  }

  return { valid: true };
}

function validateDownsample(
  downsample: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (downsample === undefined) {
    return { valid: true };
  }
  if (typeof downsample !== "string") {
    return { valid: false, errors: ["downsample must be a string"] };
  }
  // Accept any non-empty string: the server checks the interval against PostgreSQL
  if (downsample.trim() === "") {
    return { valid: false, errors: ["downsample must not be empty"] };
  }
  return { valid: true };
}

function validateLimit(limit: unknown): { valid: true } | { valid: false; errors: string[] } {
  if (limit === undefined) {
    return { valid: true };
  }
  if (typeof limit !== "number" || !Number.isInteger(limit)) {
    return { valid: false, errors: ["limit must be an integer"] };
  }
  if (limit < 1) {
    return { valid: false, errors: ["limit must be at least 1"] };
  }
  if (limit > MAX_LIMIT) {
    return { valid: false, errors: [`limit must not exceed ${MAX_LIMIT}`] };
  }
  return { valid: true };
}

function validateCursor(cursor: unknown): { valid: true } | { valid: false; errors: string[] } {
  if (cursor === undefined) {
    return { valid: true };
  }
  if (typeof cursor !== "string") {
    return { valid: false, errors: ["cursor must be a string"] };
  }
  try {
    const decoded = Buffer.from(cursor, "base64").toString();
    const date = new Date(decoded);
    if (isNaN(date.getTime())) {
      return { valid: false, errors: ["cursor contains an invalid timestamp"] };
    }
  } catch {
    return { valid: false, errors: ["cursor must be a valid base64-encoded string"] };
  }
  return { valid: true };
}

function validateId(id: unknown): { valid: true } | { valid: false; errors: string[] } {
  if (typeof id !== "number" || !Number.isFinite(id) || id <= 0) {
    return { valid: false, errors: ["id must be a positive integer"] };
  }
  if (!Number.isInteger(id)) {
    return { valid: false, errors: ["id must be an integer"] };
  }
  return { valid: true };
}

function validateAggregates(
  aggregates: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (aggregates === undefined) {
    return { valid: true };
  }
  if (!Array.isArray(aggregates)) {
    return { valid: false, errors: ["aggregates must be an array"] };
  }
  for (const agg of aggregates) {
    if (typeof agg !== "string" || !VALID_AGGREGATES.includes(agg as Aggregate)) {
      return {
        valid: false,
        errors: [
          `aggregates must contain only valid aggregate names: ${VALID_AGGREGATES.join(", ")}`,
        ],
      };
    }
  }
  return { valid: true };
}

function validateMetric(
  metric: unknown,
  aggregates: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (metric === undefined) {
    return { valid: true };
  }
  if (!VALID_OUTPUT_METRICS.includes(metric as OutputMetric)) {
    return { valid: false, errors: [`metric must be one of: ${VALID_OUTPUT_METRICS.join(", ")}`] };
  }
  const allowed = OUTPUT_METRIC_AGGREGATES[metric as OutputMetric];
  if (
    Array.isArray(aggregates) &&
    aggregates.some(
      (aggregate) => VALID_AGGREGATES.includes(aggregate) && !allowed.includes(aggregate),
    )
  ) {
    return {
      valid: false,
      errors: [`aggregates for ${String(metric)} must be among: ${allowed.join(", ")}`],
    };
  }
  return { valid: true };
}

function validateReadingTypes(
  readingTypes: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (readingTypes === undefined) {
    return { valid: true };
  }
  if (!Array.isArray(readingTypes)) {
    return { valid: false, errors: ["readingTypes must be an array"] };
  }
  for (const rt of readingTypes) {
    if (typeof rt !== "string") {
      return { valid: false, errors: ["readingTypes must contain only strings"] };
    }
  }
  return { valid: true };
}

function validateArraySize(
  value: unknown,
  fieldName: string,
  maxSize: number,
): { valid: true } | { valid: false; errors: string[] } {
  if (value === undefined) {
    return { valid: true };
  }
  if (!Array.isArray(value)) {
    return { valid: true }; // Defensive: non-arrays are handled by the preceding type validator
  }
  if (value.length > maxSize) {
    return { valid: false, errors: [`${fieldName} must not exceed ${maxSize} items`] };
  }
  return { valid: true };
}

function validatePercentile(
  percentile: unknown,
): { valid: true } | { valid: false; errors: string[] } {
  if (percentile === undefined) {
    return { valid: true };
  }
  if (typeof percentile !== "number" || Number.isNaN(percentile)) {
    return { valid: false, errors: ["percentile must be a number"] };
  }
  if (percentile < 0 || percentile > 1) {
    return { valid: false, errors: ["percentile must be between 0 and 1"] };
  }
  return { valid: true };
}

type ValidationField =
  | { name: "timeRange"; required: true }
  | { name: "downsample"; required: false }
  | { name: "cursor"; required: false }
  | { name: "limit"; required: false }
  | { name: "id"; required: true }
  | { name: "readingTypes"; required: false; arraySizeValidator?: true }
  | { name: "aggregates"; required: false }
  | { name: "percentile"; required: false }
  | { name: "metric"; required: false };

function runValidationChecks(req: Record<string, unknown>, fields: ValidationField[]): string[] {
  const errors: string[] = [];

  for (const field of fields) {
    switch (field.name) {
      case "timeRange": {
        const result = validateTimeRange(req["timeRange"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "downsample": {
        const result = validateDownsample(req["downsample"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "cursor": {
        const result = validateCursor(req["cursor"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "limit": {
        const result = validateLimit(req["limit"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "id": {
        const idResult = validateId(req["id"]);
        if (!idResult.valid) errors.push(...idResult.errors);
        break;
      }
      case "readingTypes": {
        const rtResult = validateReadingTypes(req["readingTypes"]);
        if (!rtResult.valid) errors.push(...rtResult.errors);
        if (field.arraySizeValidator) {
          const sizeResult = validateArraySize(req["readingTypes"], "readingTypes", MAX_ARRAY_SIZE);
          if (!sizeResult.valid) errors.push(...sizeResult.errors);
        }
        break;
      }
      case "aggregates": {
        const result = validateAggregates(req["aggregates"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "percentile": {
        const result = validatePercentile(req["percentile"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
      case "metric": {
        const result = validateMetric(req["metric"], req["aggregates"]);
        if (!result.valid) errors.push(...result.errors);
        break;
      }
    }
  }

  return errors;
}

function buildValidationData(
  req: Record<string, unknown>,
  fields: ValidationField[],
): {
  timeRange: { start: string; end: string };
  downsample: Downsample | undefined;
  cursor: string | undefined;
  limit: number;
  id: number;
  aggregates: Aggregate[];
  percentile: number;
  readingTypes?: string[];
  metric?: OutputMetric;
} {
  const data: {
    timeRange: { start: string; end: string };
    downsample: Downsample | undefined;
    cursor: string | undefined;
    limit: number;
    id: number;
    aggregates: Aggregate[];
    percentile: number;
    readingTypes?: string[];
    metric?: OutputMetric;
  } = {
    timeRange: req["timeRange"] as { start: string; end: string },
    downsample: req["downsample"] as Downsample | undefined,
    cursor: req["cursor"] as string | undefined,
    limit: (req["limit"] as number) ?? DEFAULT_LIMIT,
    id: req["id"] as number,
    aggregates:
      (req["aggregates"] as Aggregate[] | undefined) ??
      getDefaultOutputAggregates(req["metric"] as OutputMetric | undefined),
    percentile: (req["percentile"] as number) ?? 0.5,
  };

  if (fields.some((f) => f.name === "readingTypes")) {
    const rt = req["readingTypes"] as string[] | undefined;
    if (rt !== undefined) {
      data.readingTypes = rt;
    }
  }
  if (req["metric"] !== undefined) {
    data.metric = req["metric"] as OutputMetric;
  }

  return data;
}

type ValidatorConfig = {
  allowedFields: string[];
  validationFields: ValidationField[];
  castType: "sensor" | "output";
};

const SENSOR_VALIDATOR_CONFIG: ValidatorConfig = {
  allowedFields: [
    "timeRange",
    "downsample",
    "cursor",
    "limit",
    "id",
    "readingTypes",
    "aggregates",
    "percentile",
  ],
  validationFields: [
    { name: "timeRange", required: true },
    { name: "downsample", required: false },
    { name: "cursor", required: false },
    { name: "limit", required: false },
    { name: "id", required: true },
    { name: "readingTypes", required: false, arraySizeValidator: true },
    { name: "aggregates", required: false },
    { name: "percentile", required: false },
  ],
  castType: "sensor",
};

const OUTPUT_VALIDATOR_CONFIG: ValidatorConfig = {
  allowedFields: [
    "timeRange",
    "downsample",
    "cursor",
    "limit",
    "id",
    "aggregates",
    "percentile",
    "metric",
  ],
  validationFields: [
    { name: "timeRange", required: true },
    { name: "downsample", required: false },
    { name: "cursor", required: false },
    { name: "limit", required: false },
    { name: "id", required: true },
    { name: "aggregates", required: false },
    { name: "percentile", required: false },
    { name: "metric", required: false },
  ],
  castType: "output",
};

function createDataQueryValidator(config: ValidatorConfig) {
  return function validateDataQueryRequest(params: unknown, query: unknown): ValidationResultType {
    const errors: string[] = [];

    const req = normalizeRequestShape(params, query);

    const validationErrors = runValidationChecks(req, config.validationFields);
    errors.push(...validationErrors);

    const allowedFields = new Set(config.allowedFields);
    const unknownFields = Object.keys(req).filter((k) => !allowedFields.has(k));
    if (unknownFields.length > 0) {
      errors.push(`Unknown fields: ${unknownFields.join(", ")}`);
    }

    if (errors.length > 0) {
      return { valid: false, errors };
    }

    return {
      valid: true,
      data: buildValidationData(req, config.validationFields) as
        SensorDataQueryRequest | OutputDataQueryRequest,
    };
  };
}

export const validateSensorDataQueryRequest = createDataQueryValidator(SENSOR_VALIDATOR_CONFIG);
export const validateOutputDataQueryRequest = createDataQueryValidator(OUTPUT_VALIDATOR_CONFIG);
