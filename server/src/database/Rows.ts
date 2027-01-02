import type {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "../automation/conditions/ConditionTypes";
import type { AutomationOperator } from "../automation/IAutomation";
import type { IConditionEvaluations } from "../automation/IAutomationEventPayload";
import type { TimeConditionPhaseAnchorType } from "../automation/conditions/ITimeCondition";
import type { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import type { OutputCurve } from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
import type { OutputVariation } from "@sproot/common/automation/OutputVariation";
import type { UserRole } from "@sproot/common/authentication/UserRole";
import type { NotificationDeliveryKind } from "../notifications/NotificationDelivery";
import type { NotificationDeliveryStatus } from "@sproot/common/notifications/NotificationDelivery";
import type { NotificationEpisodeEndReason } from "../notifications/NotificationEpisode";
import type { NotificationSeverity } from "../notifications/NotificationSeverity";
import type { ControlMode } from "../outputs/base/IOutputBase";
import type { Models as OutputModels } from "@sproot/common/outputs/Models";
import type { Models as SensorModels } from "@sproot/common/sensors/Models";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";

/*
 * One type for each table, with exactly its columns. Repositories convert rows to and from the
 * types that the rest of the server uses, so nothing outside this folder imports them.
 */

export type SensorRow = {
  id: number;
  name: string;
  model: keyof typeof SensorModels;
  subcontroller_id: number | null;
  address: string;
  deviceZoneId: number | null;
  color: string;
  pin: string | null;
  lowCalibrationPoint: number | null;
  highCalibrationPoint: number | null;
};

export type SensorDataRow = {
  id: number;
  sensor_id: number;
  metric: ReadingType;
  data: number;
  units: string;
  logTime: Date;
};

export type OutputRow = {
  id: number;
  model: keyof typeof OutputModels;
  subcontroller_id: number | null;
  address: string;
  name: string;
  color: string;
  pin: string;
  deviceZoneId: number | null;
  parentOutputId: number | null;
  isPwm: boolean;
  isInvertedPwm: boolean;
  automationTimeout: number;
  lastControlMode: ControlMode;
  lastValue: number;
  lastStateUpdate: Date;
  failsafeValue: number | null;
};

export type OutputDataRow = {
  id: number;
  output_id: number;
  value: number;
  controlMode: ControlMode;
  logTime: Date;
  watts: number | null;
  volts: number | null;
  amps: number | null;
};

export type HistoryPurgeQueueRow = {
  historyTable: "output_data" | "sensor_data";
  deviceId: number;
  queuedAt: Date;
  purgedBefore: Date | null;
};

export type SubcontrollerRow = {
  id: number;
  name: string;
  type: string;
  hostName: string;
  /** Encrypted, as are the other key and the passwords. */
  deviceKey: string | null;
  pendingDeviceKey: string | null;
  hotspotPassword: string | null;
  pendingHotspotPassword: string | null;
};

export type DeviceZoneRow = {
  id: number;
  name: string;
};

export type CameraSettingsRow = {
  id: number;
  enabled: boolean;
  name: string;
  captureUrl: string;
  streamUrl: string;
  healthUrl: string;
  latestImageRefreshIntervalSeconds: number;
  imageRetentionDays: number;
  imageRetentionSize: number;
  timelapseEnabled: boolean;
  timelapseInterval: number | null;
  timelapseStartTime: string | null;
  timelapseStartOffsetSeconds: number | null;
  timelapseEndTime: string | null;
  timelapseEndOffsetSeconds: number | null;
};

export type AutomationRow = {
  id: number;
  name: string;
  operator: AutomationOperator;
  enabled: boolean;
};

export type AutomationTagRow = {
  tag: string;
};

export type AutomationTagLookupRow = {
  automation_id: number;
  tag: string;
};

export type OutputActionRow = {
  id: number;
  automation_id: number;
  output_id: number;
  value: number | null;
  precedence: OutputActionPrecedence;
  curve: OutputCurve | null;
  range: OutputRange | null;
  variation: OutputVariation | null;
};

export type NotificationActionRow = {
  id: number;
  automation_id: number;
  subject: string;
  content: string;
  resolve_content: string | null;
  severity: NotificationSeverity;
  notify_on_resolve: boolean;
  trigger_delay_seconds: number;
  resolve_delay_seconds: number;
  cooldown_seconds: number;
  renotify_seconds: number | null;
  data_unavailable_notified_at: Date | null;
};

export type NotificationActionDestinationRow = {
  notification_action_id: number;
  notification_destination_id: number;
};

export type SensorConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  sensor_id: number;
  readingType: ReadingType;
};

export type OutputConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  operator: ConditionOperator;
  comparisonValue: number;
  comparisonLookback: number | null;
  output_id: number;
  metric: OutputConditionMetric;
};

export type TimeConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  startTime: string | null;
  startOffsetSeconds: number | null;
  endTime: string | null;
  endOffsetSeconds: number | null;
  repeatInterval: number | null;
  repeatDuration: number | null;
  phaseAnchorType: TimeConditionPhaseAnchorType | null;
  phaseAnchorValue: string | null;
};

export type WeekdayConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  weekdays: number;
};

export type MonthConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  months: number;
};

export type DateRangeConditionRow = {
  id: number;
  automation_id: number;
  groupType: ConditionGroupType;
  startMonth: number;
  startDate: number;
  endMonth: number;
  endDate: number;
};

export type NotificationDestinationRow = {
  id: number;
  name: string;
  /** Encrypted. */
  apprise_url: string;
  scheme: string;
  min_severity: NotificationSeverity;
  max_per_hour: number;
  max_body_length: number | null;
  enabled: boolean;
};

export type NotificationEpisodeRow = {
  id: number;
  notification_action_id: number;
  triggered_at: Date;
  trigger_conditions: IConditionEvaluations;
  notified_at: Date | null;
  last_notified_at: Date | null;
  resolved_at: Date | null;
  resolve_conditions: IConditionEvaluations | null;
  end_reason: NotificationEpisodeEndReason | null;
  unknown_since: Date | null;
};

export type NotificationDeliveryRow = {
  id: number;
  notification_destination_id: number;
  notification_action_id: number | null;
  notification_episode_id: number | null;
  kind: NotificationDeliveryKind;
  title: string;
  body: string;
  severity: NotificationSeverity;
  status: NotificationDeliveryStatus;
  attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  created_at: Date;
  sent_at: Date | null;
};

export type JournalRow = {
  id: number;
  title: string;
  description: string | null;
  archived: boolean;
  icon: string | null;
  color: string | null;
  createdAt: Date;
  editedAt: Date;
  archivedAt: Date | null;
};

export type JournalTagRow = {
  id: number;
  name: string;
  color: string | null;
};

export type JournalTagLookupRow = {
  id: number;
  journal_id: number;
  tag_id: number;
};

export type JournalEntryRow = {
  id: number;
  journal_id: number;
  title: string | null;
  content: string;
  createdAt: Date;
  editedAt: Date;
};

export type JournalEntryTagRow = {
  id: number;
  name: string;
  color: string | null;
};

export type JournalEntryTagLookupRow = {
  id: number;
  journal_entry_id: number;
  tag_id: number;
};

export type UserRow = {
  id: number;
  username: string;
  hash: string;
  email: string | null;
  role: UserRole;
  created_at: Date;
};

export type UserSessionRow = {
  token_hash: string;
  user_id: number;
  created_at: Date;
  expires_at: Date;
};

export type SettingRow = {
  key: string;
  value: unknown;
  updated_at: Date;
};

/** The row type of each table. */
export type TableRows = {
  automation_tag_lookup: AutomationTagLookupRow;
  automation_tags: AutomationTagRow;
  automations: AutomationRow;
  camera_settings: CameraSettingsRow;
  date_range_conditions: DateRangeConditionRow;
  device_zones: DeviceZoneRow;
  history_purge_queue: HistoryPurgeQueueRow;
  journal_entries: JournalEntryRow;
  journal_entry_tag_lookup: JournalEntryTagLookupRow;
  journal_entry_tags: JournalEntryTagRow;
  journal_tag_lookup: JournalTagLookupRow;
  journal_tags: JournalTagRow;
  journals: JournalRow;
  month_conditions: MonthConditionRow;
  notification_action_destinations: NotificationActionDestinationRow;
  notification_actions: NotificationActionRow;
  notification_deliveries: NotificationDeliveryRow;
  notification_destinations: NotificationDestinationRow;
  notification_episodes: NotificationEpisodeRow;
  output_actions: OutputActionRow;
  output_conditions: OutputConditionRow;
  output_data: OutputDataRow;
  outputs: OutputRow;
  sensor_conditions: SensorConditionRow;
  sensor_data: SensorDataRow;
  sensors: SensorRow;
  settings: SettingRow;
  subcontrollers: SubcontrollerRow;
  time_conditions: TimeConditionRow;
  user_sessions: UserSessionRow;
  users: UserRow;
  weekday_conditions: WeekdayConditionRow;
};

/** JSON columns can be written as JSON text, and a column that is undefined is left out. */
type WrittenValue<V> =
  | V
  | undefined
  | (NonNullable<V> extends Date ? never : NonNullable<V> extends object ? string : never);

/** The values that an insert or update can give for a table's columns. */
export type WrittenRow<Row> = { [Column in keyof Row]?: WrittenValue<Row[Column]> };
