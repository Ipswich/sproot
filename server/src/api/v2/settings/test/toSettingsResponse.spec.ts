import { assert } from "chai";
import { SettingsSchema } from "../../../../database/settings/SettingsSchema";
import { toSettingsResponse } from "../toSettingsResponse";

describe("toSettingsResponse", () => {
  const settings: SettingsSchema = {
    "sensors.data_retention": "2 years",
    "outputs.data_retention": "1 year",
    "system.backup_retention": "30 days",
    "system.log_debug": true,
    "system.latitude": "40.7128",
    "system.longitude": "-74.0060",
    "notifications.stale_after": "10 minutes",
    "notifications.episode_retention": "90 days",
    "notifications.max_delivery_age": "1 hour",
    "notifications.temperature_unit": "fahrenheit",
    "notifications.heartbeat_url": "https://hc-ping.com/•••",
  };

  it("sends every setting, without keys that are not part of the API", () => {
    const stored = { ...settings, "system.internal": "secret" };
    assert.deepEqual(toSettingsResponse(stored), settings);
  });

  it("sends a value for settings that are not stored", () => {
    assert.deepEqual(toSettingsResponse({}), {
      "sensors.data_retention": null,
      "outputs.data_retention": null,
      "system.backup_retention": null,
      "system.log_debug": false,
      "system.latitude": null,
      "system.longitude": null,
      "notifications.stale_after": null,
      "notifications.episode_retention": null,
      "notifications.max_delivery_age": null,
      "notifications.temperature_unit": "celsius",
      "notifications.heartbeat_url": null,
    });
  });
});
