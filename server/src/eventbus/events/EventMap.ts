import { Events } from "./Events";
import {
  NotificationActionDeletedPayload,
  NotificationActionAddedPayload,
  NotificationActionUpdatedPayload,
} from "./actions/NotificationActionEvents";
import { OutputActionDeletedPayload, OutputActionAddedPayload } from "./actions/OutputActionEvents";
import { AutomationsEvaluatedPayload } from "./automations/AutomationsEvaluatedEvent";
import { CameraSettingsModifiedPayload } from "./camera/CameraSettingsModifiedEvent";
import { OutputModifiedPayload } from "./outputs/OutputModifiedEvent";
import { SensorModifiedPayload } from "./sensors/SensorModifiedEvent";
import { LogEventPayload } from "./logging/LogEvent";
import { SettingUpdatedPayload } from "./settings/SettingUpdatedPayload";
import { SETTINGS } from "../../database/settings/SettingsSchema";

export interface EventMap {
  [Events.AUTOMATIONS_EVALUATED_EVENT]: AutomationsEvaluatedPayload;
  [Events.OUTPUT_ACTION_ADDED_EVENT]: OutputActionAddedPayload;
  [Events.OUTPUT_ACTION_DELETED_EVENT]: OutputActionDeletedPayload;
  [Events.NOTIFICATION_ACTION_ADDED_EVENT]: NotificationActionAddedPayload;
  [Events.NOTIFICATION_ACTION_DELETED_EVENT]: NotificationActionDeletedPayload;
  [Events.NOTIFICATION_ACTION_UPDATED_EVENT]: NotificationActionUpdatedPayload;
  [Events.SENSOR_MODIFIED_EVENT]: SensorModifiedPayload;
  [Events.OUTPUT_MODIFIED_EVENT]: OutputModifiedPayload;
  [Events.CAMERA_SETTINGS_MODIFIED_EVENT]: CameraSettingsModifiedPayload;
  [Events.LOG_EVENT]: LogEventPayload;
  [Events.BACKUP_RETENTION_UPDATED]: SettingUpdatedPayload<typeof SETTINGS.system.backup_retention>;
  [Events.SYSTEM_LOG_DEBUG_UPDATED]: SettingUpdatedPayload<typeof SETTINGS.system.log_debug>;
  [Events.SYSTEM_LATITUDE_UPDATED]: SettingUpdatedPayload<typeof SETTINGS.system.latitude>;
  [Events.SYSTEM_LONGITUDE_UPDATED]: SettingUpdatedPayload<typeof SETTINGS.system.longitude>;
  [Events.NOTIFICATIONS_STALE_AFTER_UPDATED]: SettingUpdatedPayload<
    typeof SETTINGS.notifications.stale_after
  >;
}
