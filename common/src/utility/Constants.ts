export const DATABASE_NAME = "sproot";
export const MDNS_SERVICE_TYPE = "sproot-device";

// Cron Job Schedules
export const CRON = {
  EVERY_SECOND: "* * * * * *",
  EVERY_MINUTE: "0 * * * * *",
  EVERY_HOUR: "0 0 * * * *",
  DAILY_AT_MIDNIGHT: "0 0 0 * * *",
};

/** Must match the schedule of the database update job. */
export const OUTPUT_HISTORY_INTERVAL_MINUTES = 1;

// Cache Constants
export const INITIAL_CACHE_LOOKBACK = 30;
export const MAX_CACHE_SIZE = 30;
export const CACHE_BUCKET_MINUTES = 1;

// Static Resources
export const STATIC_RESOURCES_DIRECTORY = "./static";

// Camera Constants
export const IMAGE_DIRECTORY = "./images";
export const TIMELAPSE_RESOURCES = `${STATIC_RESOURCES_DIRECTORY}/timelapse`;
export const CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MIN = 1;
export const CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MAX = 60;
export const CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_DEFAULT = 60;

// Firmware Constants
export const FIRMWARE_DIRECTORY = `${STATIC_RESOURCES_DIRECTORY}/firmware`;
export const ESP32_MANIFEST_PATH = `${FIRMWARE_DIRECTORY}/esp32/manifest.json`;
export const ESP32_BOOTLOADER_PATH = `${FIRMWARE_DIRECTORY}/esp32/bootloader.bin`;
export const ESP32_PARTITIONS_PATH = `${FIRMWARE_DIRECTORY}/esp32/partitions.bin`;
export const ESP32_BOOTAPP0_PATH = `${FIRMWARE_DIRECTORY}/esp32/boot_app0.bin`;
export const ESP32_FIRMWARE_PATH = `${FIRMWARE_DIRECTORY}/esp32/firmware.bin`;

// Backup Constants
export const BACKUP_DIRECTORY = "./backups";

// Authentication
/** Login attempts allowed from one address in each window. */
export const LOGIN_ATTEMPT_LIMIT = 10;
export const LOGIN_ATTEMPT_WINDOW_MS = 300_000;

// Notifications
export const NOTIFICATION_TEST_SEND_LIMIT = 5;
export const NOTIFICATION_TEST_SEND_WINDOW_MS = 60_000;
/** How long after startup notifications wait for sensors to report before treating their data as unavailable. */
export const NOTIFICATION_STARTUP_GRACE_MS = 120_000;

// Color Palette
export const DefaultColors = [
  "#82c91e",
  "#40c057",
  "#12b886",
  "#15aabf",
  "#228be6",
  "#4c6ef5",
  "#7950f2",
  "#be4bdb",
  "#e64980",
  "#fa5252",
  "#fd7e14",
  "#fab005",
  "#868e96",
  "#2e2e2e",
] as const;
