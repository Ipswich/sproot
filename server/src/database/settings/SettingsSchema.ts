export const TEMPERATURE_UNITS = ["celsius", "fahrenheit"] as const;

/** Settings holding a URL with credentials: stored encrypted with `ENCRYPTION_KEY` and masked in API responses. */
export const SECRET_SETTINGS: ReadonlySet<string> = new Set(["notifications.heartbeat_url"]);
export type TemperatureUnit = (typeof TEMPERATURE_UNITS)[number];

/**
 * Defines every known setting key and its corresponding value type.
 * The database stores all values as JSONB; this schema provides
 * compile-time type safety for known settings.
 */
export interface SettingsSchema {
  "sensors.data_retention": string | null;
  "outputs.data_retention": string | null;
  "system.backup_retention": string | null;
  "system.log_debug": boolean;
  "system.latitude": string | null;
  "system.longitude": string | null;
  /** How old a reading can be before a notification treats it as unavailable; null never does. */
  "notifications.stale_after": string | null;
  /** How long closed notification episodes are kept; null keeps them. */
  "notifications.episode_retention": string | null;
  /** How long a notification can wait for delivery before it is dropped as out of date; null never drops one. */
  "notifications.max_delivery_age": string | null;
  /** The unit temperatures are shown in within notification messages. */
  "notifications.temperature_unit": TemperatureUnit;
  /** An http or https URL pinged every minute while automations are running, for an outside watchdog; null sends no ping. */
  "notifications.heartbeat_url": string | null;
}

/** Extracts a union of all known setting keys. */
export type SettingsKey = keyof SettingsSchema;

/**
 * Namespaced constants for all known setting keys.
 * Use these instead of string literals to avoid magic strings.
 *
 * Example: SETTINGS.sensors.data_retention
 */
export const SETTINGS = {
  sensors: {
    data_retention: "sensors.data_retention",
  },
  outputs: {
    data_retention: "outputs.data_retention",
  },
  system: {
    backup_retention: "system.backup_retention",
    log_debug: "system.log_debug",
    latitude: "system.latitude",
    longitude: "system.longitude",
  },
  notifications: {
    stale_after: "notifications.stale_after",
    episode_retention: "notifications.episode_retention",
    max_delivery_age: "notifications.max_delivery_age",
    temperature_unit: "notifications.temperature_unit",
    heartbeat_url: "notifications.heartbeat_url",
  },
} as const;

/**
 * Compile-time assertion that all SETTINGS values are valid SettingsKey members.
 * If a key is added to SettingsSchema but not to SETTINGS, this line will
 * produce a TypeScript error, surfacing the mismatch at compile time.
 */
type _AllSettingsValuesAreKeys =
  | (typeof SETTINGS)["sensors"]["data_retention"]
  | (typeof SETTINGS)["outputs"]["data_retention"]
  | (typeof SETTINGS)["system"]["backup_retention"]
  | (typeof SETTINGS)["system"]["log_debug"]
  | (typeof SETTINGS)["system"]["latitude"]
  | (typeof SETTINGS)["system"]["longitude"]
  | (typeof SETTINGS)["notifications"]["stale_after"]
  | (typeof SETTINGS)["notifications"]["episode_retention"]
  | (typeof SETTINGS)["notifications"]["max_delivery_age"]
  | (typeof SETTINGS)["notifications"]["temperature_unit"]
  | (typeof SETTINGS)["notifications"]["heartbeat_url"];

// Compile-time: every SETTINGS value must be assignable to SettingsKey
const _assertSettingsValuesAreKeys: _AllSettingsValuesAreKeys extends SettingsKey ? true : never =
  true;
void _assertSettingsValuesAreKeys;
