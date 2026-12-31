import { ApplicationSettings } from "@sproot/common/api/v2/Schemas";
import { SettingsSchema } from "../../../database/settings/SettingsSchema";

type StoredSettings = { [Key in keyof SettingsSchema]?: SettingsSchema[Key] | undefined };

/** `settings` must already have its secrets masked. A setting that is not stored is sent as null, false or celsius. */
export function toSettingsResponse(settings: StoredSettings): ApplicationSettings {
  return {
    "sensors.data_retention": settings["sensors.data_retention"] ?? null,
    "outputs.data_retention": settings["outputs.data_retention"] ?? null,
    "system.backup_retention": settings["system.backup_retention"] ?? null,
    "system.log_debug": settings["system.log_debug"] ?? false,
    "system.latitude": settings["system.latitude"] ?? null,
    "system.longitude": settings["system.longitude"] ?? null,
    "notifications.stale_after": settings["notifications.stale_after"] ?? null,
    "notifications.episode_retention": settings["notifications.episode_retention"] ?? null,
    "notifications.max_delivery_age": settings["notifications.max_delivery_age"] ?? null,
    "notifications.temperature_unit": settings["notifications.temperature_unit"] ?? "celsius",
    "notifications.heartbeat_url": settings["notifications.heartbeat_url"] ?? null,
  };
}
