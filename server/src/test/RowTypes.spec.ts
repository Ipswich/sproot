import { assert } from "chai";
import { Knex } from "knex";
import type { TableRows } from "../database/Rows";
import { DI_KEYS } from "../utils/DependencyInjectionConstants";
import { app } from "./setup";

type ValueKind<V> = unknown extends V
  ? "json"
  : [V] extends [Date]
    ? "date"
    : [V] extends [number]
      ? "number"
      : [V] extends [boolean]
        ? "boolean"
        : [V] extends [string]
          ? "text"
          : "json";

type ColumnKind<V> = unknown extends V
  ? "json"
  : null extends V
    ? `nullable ${ValueKind<NonNullable<V>>}`
    : ValueKind<V>;

/** Does not compile when it differs from the row types, so comparing it with the database checks them too. */
const TABLES: {
  [Name in keyof TableRows]: {
    [Column in keyof TableRows[Name]]-?: ColumnKind<TableRows[Name][Column]>;
  };
} = {
  automation_tag_lookup: {
    automation_id: "number",
    tag: "text",
  },
  automation_tags: {
    tag: "text",
  },
  automations: {
    id: "number",
    name: "text",
    operator: "text",
    enabled: "boolean",
  },
  camera_settings: {
    id: "number",
    enabled: "boolean",
    name: "text",
    captureUrl: "text",
    streamUrl: "text",
    healthUrl: "text",
    latestImageRefreshIntervalSeconds: "number",
    imageRetentionDays: "number",
    imageRetentionSize: "number",
    timelapseEnabled: "boolean",
    timelapseInterval: "nullable number",
    timelapseStartTime: "nullable text",
    timelapseStartOffsetSeconds: "nullable number",
    timelapseEndTime: "nullable text",
    timelapseEndOffsetSeconds: "nullable number",
  },
  date_range_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    startMonth: "number",
    startDate: "number",
    endMonth: "number",
    endDate: "number",
  },
  device_zones: {
    id: "number",
    name: "text",
  },
  history_purge_queue: {
    historyTable: "text",
    deviceId: "number",
    queuedAt: "date",
    purgedBefore: "nullable date",
  },
  journal_entries: {
    id: "number",
    journal_id: "number",
    title: "nullable text",
    content: "text",
    createdAt: "date",
    editedAt: "date",
  },
  journal_entry_tag_lookup: {
    id: "number",
    journal_entry_id: "number",
    tag_id: "number",
  },
  journal_entry_tags: {
    id: "number",
    name: "text",
    color: "nullable text",
  },
  journal_tag_lookup: {
    id: "number",
    journal_id: "number",
    tag_id: "number",
  },
  journal_tags: {
    id: "number",
    name: "text",
    color: "nullable text",
  },
  journals: {
    id: "number",
    title: "text",
    description: "nullable text",
    archived: "boolean",
    icon: "nullable text",
    color: "nullable text",
    createdAt: "date",
    editedAt: "date",
    archivedAt: "nullable date",
  },
  month_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    months: "number",
  },
  notification_action_destinations: {
    notification_action_id: "number",
    notification_destination_id: "number",
  },
  notification_actions: {
    id: "number",
    automation_id: "number",
    subject: "text",
    content: "text",
    resolve_content: "nullable text",
    severity: "text",
    notify_on_resolve: "boolean",
    trigger_delay_seconds: "number",
    resolve_delay_seconds: "number",
    cooldown_seconds: "number",
    renotify_seconds: "nullable number",
    data_unavailable_notified_at: "nullable date",
  },
  notification_deliveries: {
    id: "number",
    notification_destination_id: "number",
    notification_action_id: "nullable number",
    notification_episode_id: "nullable number",
    kind: "text",
    title: "text",
    body: "text",
    severity: "text",
    status: "text",
    attempts: "number",
    next_attempt_at: "date",
    last_error: "nullable text",
    created_at: "date",
    sent_at: "nullable date",
  },
  notification_destinations: {
    id: "number",
    name: "text",
    apprise_url: "text",
    scheme: "text",
    min_severity: "text",
    max_per_hour: "number",
    max_body_length: "nullable number",
    enabled: "boolean",
  },
  notification_episodes: {
    id: "number",
    notification_action_id: "number",
    triggered_at: "date",
    trigger_conditions: "json",
    notified_at: "nullable date",
    last_notified_at: "nullable date",
    resolved_at: "nullable date",
    resolve_conditions: "nullable json",
    end_reason: "nullable text",
    unknown_since: "nullable date",
  },
  output_actions: {
    id: "number",
    automation_id: "number",
    output_id: "number",
    value: "nullable number",
    precedence: "text",
    curve: "nullable json",
    range: "nullable json",
    variation: "nullable json",
  },
  output_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    operator: "text",
    comparisonValue: "number",
    comparisonLookback: "nullable number",
    output_id: "number",
    metric: "text",
  },
  output_data: {
    id: "number",
    output_id: "number",
    value: "number",
    controlMode: "text",
    logTime: "date",
    watts: "nullable number",
    volts: "nullable number",
    amps: "nullable number",
  },
  outputs: {
    id: "number",
    model: "text",
    subcontroller_id: "nullable number",
    address: "text",
    name: "text",
    color: "text",
    pin: "text",
    deviceZoneId: "nullable number",
    parentOutputId: "nullable number",
    isPwm: "boolean",
    isInvertedPwm: "boolean",
    automationTimeout: "number",
    lastControlMode: "text",
    lastValue: "number",
    lastStateUpdate: "date",
    failsafeValue: "nullable number",
  },
  sensor_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    operator: "text",
    comparisonValue: "number",
    comparisonLookback: "nullable number",
    sensor_id: "number",
    readingType: "text",
  },
  sensor_data: {
    id: "number",
    sensor_id: "number",
    metric: "text",
    data: "number",
    units: "text",
    logTime: "date",
  },
  sensors: {
    id: "number",
    name: "text",
    model: "text",
    subcontroller_id: "nullable number",
    address: "text",
    deviceZoneId: "nullable number",
    color: "text",
    pin: "nullable text",
    lowCalibrationPoint: "nullable number",
    highCalibrationPoint: "nullable number",
  },
  settings: {
    key: "text",
    value: "json",
    updated_at: "date",
  },
  subcontrollers: {
    id: "number",
    name: "text",
    type: "text",
    hostName: "text",
    deviceKey: "nullable text",
    pendingDeviceKey: "nullable text",
    hotspotPassword: "nullable text",
    pendingHotspotPassword: "nullable text",
  },
  time_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    startTime: "nullable text",
    startOffsetSeconds: "nullable number",
    endTime: "nullable text",
    endOffsetSeconds: "nullable number",
    repeatInterval: "nullable number",
    repeatDuration: "nullable number",
    phaseAnchorType: "nullable text",
    phaseAnchorValue: "nullable text",
  },
  user_sessions: {
    token_hash: "text",
    user_id: "number",
    created_at: "date",
    expires_at: "date",
  },
  users: {
    id: "number",
    username: "text",
    hash: "text",
    email: "nullable text",
    role: "text",
    created_at: "date",
  },
  weekday_conditions: {
    id: "number",
    automation_id: "number",
    groupType: "text",
    weekdays: "number",
  },
};

/** What the driver, with the parsers in `knexfile.ts`, turns each column type into. */
const KINDS: Record<string, string> = {
  bool: "boolean",
  float8: "number",
  int2: "number",
  int4: "number",
  jsonb: "json",
  numeric: "number",
  text: "text",
  timestamptz: "date",
  varchar: "text",
};

describe("Row types", () => {
  it("have exactly the columns of their tables", async () => {
    const knex = app.get(DI_KEYS.KnexConnection) as Knex;
    const { rows } = await knex.raw<{
      rows: { table: string; column: string; type: string; nullable: string }[];
    }>(`
      SELECT table_name AS "table", column_name AS "column", udt_name AS type, is_nullable AS nullable
      FROM information_schema.columns
      JOIN information_schema.tables USING (table_schema, table_name)
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name NOT LIKE 'knex_migrations%'
    `);

    const actual: Record<string, Record<string, string>> = {};
    for (const { table, column, type, nullable } of rows) {
      const kind = KINDS[type] ?? type;
      (actual[table] ??= {})[column] = nullable === "YES" ? `nullable ${kind}` : kind;
    }
    assert.deepEqual(actual, TABLES);
  });
});
