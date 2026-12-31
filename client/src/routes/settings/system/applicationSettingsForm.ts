import type {
  ApplicationSettings,
  ApplicationSettingsUpdate,
} from "@sproot/common/api/v2/Schemas";

export const RETENTION_UNITS = ["days", "weeks", "months", "years"] as const;
export type RetentionUnit = (typeof RETENTION_UNITS)[number];

export interface Retention {
  isForever: boolean;
  /** Empty while nothing is filled in. */
  amount: number | "";
  unit: RetentionUnit;
}

export interface SettingsFormValues {
  sensors: Retention;
  outputs: Retention;
  backups: Retention;
  logDebug: boolean;
  latitude: string;
  longitude: string;
}

export type SettingsFormErrors = Partial<
  Record<keyof SettingsFormValues, string>
>;

/** Reads a retention such as "2 weeks". Anything else means that data is kept forever. */
export function parseRetention(value: string | null | undefined): Retention {
  const [, amount, unitName] =
    /^(\d+)\s*(day|week|month|year)s?$/i.exec(value?.trim() ?? "") ?? [];
  const unit = RETENTION_UNITS.find(
    (candidate) => candidate === `${unitName?.toLowerCase()}s`,
  );

  return unit
    ? { isForever: false, amount: Number(amount) || 30, unit }
    : { isForever: true, amount: 30, unit: "days" };
}

const serializeRetention = ({ isForever, amount, unit }: Retention) =>
  isForever ? null : `${amount} ${unit}`;

export function toFormValues(
  settings: Partial<ApplicationSettings>,
): SettingsFormValues {
  return {
    sensors: parseRetention(settings["sensors.data_retention"]),
    outputs: parseRetention(settings["outputs.data_retention"]),
    backups: parseRetention(settings["system.backup_retention"]),
    logDebug: settings["system.log_debug"] === true,
    latitude: settings["system.latitude"] ?? "",
    longitude: settings["system.longitude"] ?? "",
  };
}

function toSettings(values: SettingsFormValues) {
  return {
    "sensors.data_retention": serializeRetention(values.sensors),
    "outputs.data_retention": serializeRetention(values.outputs),
    "system.backup_retention": serializeRetention(values.backups),
    "system.log_debug": values.logDebug,
    "system.latitude": values.latitude.trim() || null,
    "system.longitude": values.longitude.trim() || null,
  } satisfies ApplicationSettingsUpdate;
}

/** The settings that differ between the two. */
export function getChangedSettings(
  values: SettingsFormValues,
  saved: SettingsFormValues,
): ApplicationSettingsUpdate {
  const savedSettings = toSettings(saved);
  return Object.fromEntries(
    Object.entries(toSettings(values)).filter(
      ([key, value]) =>
        savedSettings[key as keyof typeof savedSettings] !== value,
    ),
  );
}

export function validateSettings(
  values: SettingsFormValues,
): SettingsFormErrors {
  const errors: SettingsFormErrors = {};

  for (const field of ["sensors", "outputs", "backups"] as const) {
    const { isForever, amount } = values[field];
    if (!isForever && Number(amount) < 1) {
      errors[field] = "Enter a retention period greater than zero.";
    }
  }
  for (const [field, limit] of [
    ["latitude", 90],
    ["longitude", 180],
  ] as const) {
    if (!(Math.abs(Number(values[field])) <= limit)) {
      errors[field] = `Enter a ${field} between -${limit} and ${limit}.`;
    }
  }
  return errors;
}
