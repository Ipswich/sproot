/** A row of the settings table, inserted when its key is missing. */
export interface SettingDefault {
  key: string;
  value: string | boolean | null;
}

export const DEFAULTS: SettingDefault[] = [
  {
    key: "sensors.data_retention",
    value: "2 years",
  },
  {
    key: "outputs.data_retention",
    value: "2 years",
  },
  {
    key: "system.backup_retention",
    value: "30 days",
  },
  {
    key: "system.log_debug",
    value: false,
  },
  {
    key: "system.latitude",
    value: null,
  },
  {
    key: "system.longitude",
    value: null,
  },
  {
    key: "notifications.stale_after",
    value: "10 minutes",
  },
  {
    key: "notifications.episode_retention",
    value: "90 days",
  },
  {
    key: "notifications.max_delivery_age",
    value: "1 hour",
  },
  {
    key: "notifications.temperature_unit",
    value: "celsius",
  },
  {
    key: "notifications.heartbeat_url",
    value: null,
  },
];
