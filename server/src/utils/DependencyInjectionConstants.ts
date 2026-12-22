export const DI_KEYS = {
  // Services
  SprootDB: "sprootDB",
  EventBus: "eventBus",
  SensorList: "sensorList",
  OutputList: "outputList",
  CameraManager: "cameraManager",
  AutomationService: "automationService",
  JournalService: "journalService",
  SystemStatusMonitor: "systemStatusMonitor",
  EntityMonitor: "entityMonitor",
  MdnsService: "mdnsService",
  ESP32Connections: "esp32Connections",
  NotificationActionManager: "notificationActionManager",
  LogHistoryService: "logHistoryService",
  SettingsService: "settingsService",
  RetentionService: "retentionService",
  DebugLoggingService: "debugLoggingService",
  AppriseClient: "appriseClient",
  NotificationTestSendLimiter: "notificationTestSendLimiter",

  // Infrastructure
  KnexConnection: "knexConnection",
  Logger: "logger",
  Telemetry: "telemetry",
  Profiling: "profiling",

  // Cron Jobs
  AutomationsCronJob: "automationsCronJob",
  DatabaseUpdateCronJob: "updateDatabaseCronJob",
  BackupCronJob: "backupCronJob",
  HistoryPurgeCronJob: "historyPurgeCronJob",
  CameraMaintenanceCronJob: "cameraMaintenanceCronJob",
  NotificationHistoryPurgeCronJob: "notificationHistoryPurgeCronJob",
  NotificationDeliveryCronJob: "notificationDeliveryCronJob",
  NotificationMessageRenderer: "notificationMessageRenderer",
  NotificationHeartbeatCronJob: "notificationHeartbeatCronJob",
  NotificationEpisodeTracker: "notificationEpisodeTracker",
} as const;
