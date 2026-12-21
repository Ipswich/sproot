import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { ISensorBase } from "@sproot/sensors/ISensorBase";
import {
  AutomationOperator,
  IAutomation,
} from "@sproot/automation/IAutomation";
import { IActiveNotificationsResponse } from "@sproot/automation/IActiveNotificationResponse";
import { SDBSubcontroller } from "@sproot/database/SDBSubcontroller";
import type {
  FirmwareManifest,
  FirmwareUpdateStatus,
} from "@sproot/common/esp32/FirmwareUpdate";
import { SDBSensorCondition } from "@sproot/database/SDBSensorCondition";
import { SDBOutputCondition } from "@sproot/database/SDBOutputCondition";
import { SDBTimeCondition } from "@sproot/database/SDBTimeCondition";
import { SDBWeekdayCondition } from "@sproot/database/SDBWeekdayCondition";
import { SDBOutputAction } from "@sproot/database/SDBOutputAction";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { SDBDeviceZone } from "@sproot/database/SDBDeviceZone";
import { AvailableDevice } from "@sproot/outputs/AvailableDevice";
import { ReadingType } from "@sproot/sensors/ReadingType";
import { SystemStatus } from "@sproot/system/SystemStatus";
import type {
  IESP32Adoption,
  IESP32AdoptionRequest,
  ISubcontrollerConnectionStatus,
  ISubcontrollerHotspotPassword,
} from "@sproot/common/system/ISubcontroller";
import {
  SuccessResponse,
  ErrorResponse,
} from "@sproot/common/api/v2/Responses";
import {
  ConditionGroupType,
  ConditionOperator,
} from "@sproot/automation/ConditionTypes";
import { SDBMonthCondition } from "@sproot/database/SDBMonthCondition";
import { SDBDateRangeCondition } from "@sproot/database/SDBDateRangeCondition";
import { SDBNotificationAction } from "@sproot/database/SDBNotificationAction";
import type {
  INotificationDeliveryStatus,
  INotificationDestination,
} from "@sproot/common/notifications/INotificationDestination";
import type {
  INotificationDelivery,
  NotificationDeliveryStatus,
} from "@sproot/common/notifications/NotificationDelivery";
import type { INotificationPlaceholder } from "@sproot/common/notifications/NotificationPlaceholder";
import type { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { SDBJournal } from "@sproot/database/SDBJournal";
import { SDBJournalTag } from "@sproot/database/SDBJournalTag";
import { SDBJournalEntryTag } from "@sproot/database/SDBJournalEntryTag";
import { SDBJournalEntry } from "@sproot/database/SDBJournalEntry";
import type { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import type {
  SensorDataQueryRequest,
  OutputDataQueryRequest,
  SensorDataQueryResponse,
  OutputDataQueryResponse,
} from "./queryTypes";

const SERVER_URL =
  import.meta.env["VITE_API_SERVER_URL"] || window.location.origin;

/** Reads a success response body and returns its `content.data`, typed by the caller's return type. */
async function readDataAsync<T>(response: Response): Promise<T> {
  const body = (await response.json()) as SuccessResponse<T>;
  return body.content?.data as T;
}

export type SystemLogEvent = {
  timestamp: string;
  level: string;
  message: string;
  metadata?: Record<string, unknown>;
};

export type ApplicationSettings = Partial<{
  "sensors.data_retention": string | null;
  "outputs.data_retention": string | null;
  "system.backup_retention": string | null;
  "system.log_debug": boolean;
  "system.latitude": string | null;
  "system.longitude": string | null;
  "notifications.stale_after": string | null;
  "notifications.episode_retention": string | null;
  "notifications.max_delivery_age": string | null;
  "notifications.temperature_unit": "celsius" | "fahrenheit";
  "notifications.heartbeat_url": string | null;
}>;

export type CameraHealthTestResult = {
  ok: boolean;
  statusCode: number;
  statusText: string;
  contentType: string | null;
  bodyPreview: string;
};

function getErrorMessage(
  response: ErrorResponse,
  fallbackMessage: string,
): string {
  const details = response.error?.details?.filter(Boolean);

  if (details && details.length > 0) {
    return details.join(", ");
  }

  return response.error?.name || fallbackMessage;
}

export function getSystemLogStreamUrl(): string {
  return `${SERVER_URL}/api/v2/system/logs/stream`;
}

function buildCameraTestUrl(
  path: "latest-image" | "stream" | "health",
  queryKey: "captureUrl" | "streamUrl" | "healthUrl",
  url: string,
): string {
  const params = new URLSearchParams({
    [queryKey]: url.trim(),
  });

  return `${SERVER_URL}/api/v2/camera/test/${path}?${params.toString()}`;
}

export async function getReadingTypesAsync(): Promise<
  Record<ReadingType, string>
> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/reading-types`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching reading types: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSensorsAsync(): Promise<Record<string, ISensorBase>> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching sensors: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSupportedSensorModelsAsync(): Promise<
  Record<string, string>
> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/sensors/supported-models`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching supported sensor models: ${response}`);
  }
  return readDataAsync(response);
}

export async function addSensorAsync(sensor: ISensorBase): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sensor),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding sensor: ${response}`);
  }
}

export async function updateSensorAsync(sensor: ISensorBase): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/${sensor.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sensor),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating sensor: ${response}`);
  }
}

export async function deleteSensorAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting sensor: ${response}`);
  }
}

export async function getOutputsAsync(): Promise<Record<string, IOutputBase>> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching outputs: ${response}`);
  }
  return readDataAsync(response);
}

export async function getDeviceZonesAsync(): Promise<SDBDeviceZone[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });

  if (!response.ok) {
    console.error(`Error fetching device zones: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function addDeviceZoneAsync(name: string): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding device zone: ${response}`);
  }
}

export async function updateDeviceZoneAsync(
  group: SDBDeviceZone,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/device-zones/${group.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: group.name }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating device zone: ${response}`);
  }
}

export async function deleteDeviceZoneAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/device-zones/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting device zone: ${response}`);
  }
}

export async function getAutomationsAsync(): Promise<IAutomation[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/automations`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching automations: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function addAutomationAsync(
  name: string,
  operator: AutomationOperator,
): Promise<IAutomation> {
  const response = await fetch(`${SERVER_URL}/api/v2/automations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    mode: "cors",
    body: JSON.stringify({ name, operator }),
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding automation: ${response}`);
  }
  return (await response.json()).content.data;
}

export async function updateAutomationAsync(
  id: number,
  name?: string,
  operator?: AutomationOperator,
  enabled?: boolean,
): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/automations/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    mode: "cors",
    body: JSON.stringify({ name, operator, enabled }),
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating automation: ${response}`);
  }
}

export async function deleteAutomationAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/automations/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting automation: ${response}`);
  }
}

export async function getConditionsAsync(automationId: number): Promise<{
  sensor: {
    allOf: SDBSensorCondition[];
    anyOf: SDBSensorCondition[];
    oneOf: SDBSensorCondition[];
  };
  output: {
    allOf: SDBOutputCondition[];
    anyOf: SDBOutputCondition[];
    oneOf: SDBOutputCondition[];
  };
  time: {
    allOf: SDBTimeCondition[];
    anyOf: SDBTimeCondition[];
    oneOf: SDBTimeCondition[];
  };
  weekday: {
    allOf: SDBWeekdayCondition[];
    anyOf: SDBWeekdayCondition[];
    oneOf: SDBWeekdayCondition[];
  };
  month: {
    allOf: SDBMonthCondition[];
    anyOf: SDBMonthCondition[];
    oneOf: SDBMonthCondition[];
  };
  dateRange: {
    allOf: SDBDateRangeCondition[];
    anyOf: SDBDateRangeCondition[];
    oneOf: SDBDateRangeCondition[];
  };
}> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching sensor conditions: ${response}`);
  }
  return readDataAsync(response);
}

export async function addSensorConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  operator: ConditionOperator,
  comparisonValue: number,
  comparisonLookback: number | null,
  sensorId: string,
  readingType: ReadingType,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/sensor`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupType,
        operator,
        comparisonValue,
        comparisonLookback,
        sensorId,
        readingType,
      }),
      mode: "cors",
      // credentials: "include",
    },
  );
  return readDataAsync(response);
}

export async function deleteSensorConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/sensor/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting sensor condition: ${response}`);
  }
}

export async function addOutputConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  operator: ConditionOperator,
  comparisonValue: number,
  comparisonLookback: number | null,
  outputId: string,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/output`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupType,
        operator,
        comparisonValue,
        comparisonLookback,
        outputId,
      }),
      mode: "cors",
      // credentials: "include",
    },
  );
  return readDataAsync(response);
}

export async function deleteOutputConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/output/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting output condition: ${response}`);
  }
}

export async function addTimeConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  timeCondition: {
    startTime: string | null;
    startOffsetSeconds: number | null;
    endTime: string | null;
    endOffsetSeconds: number | null;
    repeatInterval: number | null;
    repeatDuration: number | null;
    phaseAnchorType: "default" | "epoch" | "window" | "clock" | "fixed" | null;
    phaseAnchorValue: string | null;
  },
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/time`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupType, ...timeCondition }),
      mode: "cors",
      // credentials: "include",
    },
  );
  const deserializedResponse = (await response.json()) as
    SuccessResponse | ErrorResponse;

  if (!response.ok) {
    throw new Error(
      getErrorMessage(
        deserializedResponse as ErrorResponse,
        "Error adding time condition",
      ),
    );
  }

  return (deserializedResponse as SuccessResponse<void>).content?.data;
}

export async function deleteTimeConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/time/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting time condition: ${response}`);
  }
}

export async function addWeekdayConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  weekdays: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/weekday`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupType, weekdays }),
      mode: "cors",
      // credentials: "include",
    },
  );
  return readDataAsync(response);
}

export async function deleteWeekdayConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/weekday/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting weekday condition: ${response}`);
  }
}

export async function addMonthConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  months: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/month`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupType, months }),
      mode: "cors",
      // credentials: "include",
    },
  );
  return readDataAsync(response);
}

export async function deleteMonthConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/month/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting month condition: ${response}`);
  }
}

export async function addDateRangeConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  startMonth: number,
  startDate: number,
  endMonth: number,
  endDate: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/date-range`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupType,
        startMonth,
        startDate,
        endMonth,
        endDate,
      }),
      mode: "cors",
      // credentials: "include",
    },
  );
  return readDataAsync(response);
}

export async function deleteDateRangeConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/automations/${automationId}/conditions/date-range/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting month condition: ${response}`);
  }
}

export async function getOutputActionsByAutomationIdAsync(
  automationId: number,
): Promise<SDBOutputAction[]> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/output-actions?automationId=${automationId}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching output actions: ${response}`);
  }
  return readDataAsync(response);
}

export async function addOutputActionAsync(
  automationId: number,
  outputId: number,
  value: number,
  precedence: OutputActionPrecedence,
) {
  const response = await fetch(`${SERVER_URL}/api/v2/output-actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ automationId, outputId, value, precedence }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding output action: ${response}`);
  }
}

export async function deleteOutputActionAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/output-actions/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting output action: ${response}`);
  }
}

export async function getNotificationActionsByAutomationIdAsync(
  automationId: number,
): Promise<SDBNotificationAction[]> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/notification-actions?automationId=${automationId}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching notification actions: ${response}`);
    return [];
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBNotificationAction[];
}

export type NotificationActionSettings = Omit<
  SDBNotificationAction,
  "id" | "automationId"
>;

/** Sends a JSON request and returns `content.data`, or throws with the server's error details. */
async function sendJsonAsync<T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  fallbackMessage: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${SERVER_URL}${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    mode: "cors",
  });
  const json = (await response.json().catch(() => ({}))) as
    SuccessResponse<T> | ErrorResponse;
  if (!response.ok) {
    throw new Error(getErrorMessage(json as ErrorResponse, fallbackMessage));
  }
  return (json as SuccessResponse<T>).content?.data as T;
}

export async function addNotificationActionAsync(
  automationId: number,
  settings: Partial<NotificationActionSettings> &
    Pick<NotificationActionSettings, "subject" | "content">,
): Promise<SDBNotificationAction> {
  return sendJsonAsync(
    "/api/v2/notification-actions",
    "POST",
    "Failed to add the notification action.",
    { automationId, ...settings },
  );
}

export async function updateNotificationActionAsync(
  id: number,
  changes: Partial<NotificationActionSettings>,
): Promise<SDBNotificationAction> {
  return sendJsonAsync(
    `/api/v2/notification-actions/${id}`,
    "PATCH",
    "Failed to update the notification action.",
    changes,
  );
}

export type NotificationPreviewKind =
  "triggered" | "renotify" | "resolved" | "data_unavailable" | "data_restored";

export async function renderNotificationPreviewAsync(request: {
  automationId: number;
  notificationActionId?: number;
  subject: string;
  content: string;
  resolveContent: string | null;
  kind: NotificationPreviewKind;
}): Promise<{ title: string; body: string; missingPlaceholders: string[] }> {
  return sendJsonAsync(
    "/api/v2/notification-actions/render",
    "POST",
    "Failed to render the preview.",
    request,
  );
}

export async function getNotificationPlaceholdersAsync(
  automationId: number,
): Promise<INotificationPlaceholder[]> {
  return sendJsonAsync(
    `/api/v2/notification-actions/placeholders?automationId=${automationId}`,
    "GET",
    "Failed to load placeholders.",
  );
}

/** The placeholders in each of an automation's notification actions that refer to deleted items. */
export async function getMissingNotificationPlaceholdersAsync(
  automationId: number,
): Promise<{ notificationActionId: number; missingPlaceholders: string[] }[]> {
  return sendJsonAsync(
    `/api/v2/notification-actions/missing-placeholders?automationId=${automationId}`,
    "GET",
    "Failed to check placeholders.",
  );
}

export type NewNotificationDestination = {
  name: string;
  appriseUrl: string;
  minSeverity: NotificationSeverity;
  maxPerHour: number;
  maxBodyLength: number | null;
  enabled: boolean;
};

export async function getNotificationDestinationsAsync(): Promise<
  INotificationDestination[]
> {
  return sendJsonAsync(
    "/api/v2/notification-destinations",
    "GET",
    "Failed to load notification destinations.",
  );
}

export async function addNotificationDestinationAsync(
  destination: NewNotificationDestination,
): Promise<INotificationDestination> {
  return sendJsonAsync(
    "/api/v2/notification-destinations",
    "POST",
    "Failed to add the destination.",
    destination,
  );
}

export async function updateNotificationDestinationAsync(
  id: number,
  changes: Partial<NewNotificationDestination>,
): Promise<INotificationDestination> {
  return sendJsonAsync(
    `/api/v2/notification-destinations/${id}`,
    "PATCH",
    "Failed to update the destination.",
    changes,
  );
}

export async function deleteNotificationDestinationAsync(
  id: number,
): Promise<void> {
  await sendJsonAsync(
    `/api/v2/notification-destinations/${id}`,
    "DELETE",
    "Failed to delete the destination.",
  );
}

export async function testNotificationDestinationAsync(
  id: number,
): Promise<void> {
  await sendJsonAsync(
    `/api/v2/notification-destinations/${id}/test`,
    "POST",
    "The test notification could not be sent.",
  );
}

export async function getNotificationStatusAsync(): Promise<INotificationDeliveryStatus> {
  return sendJsonAsync(
    "/api/v2/notification-status",
    "GET",
    "Failed to load the notification status.",
  );
}

export async function getNotificationDeliveriesAsync(query: {
  notificationDestinationId?: number;
  status?: NotificationDeliveryStatus;
  limit?: number;
}): Promise<INotificationDelivery[]> {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      parameters.set(key, String(value));
    }
  }
  return sendJsonAsync(
    `/api/v2/notification-deliveries?${parameters}`,
    "GET",
    "Failed to load the delivery history.",
  );
}

export async function deleteNotificationActionAsync(id: number): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/notification-actions/${id}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error deleting notification action: ${response}`);
  }
}

export async function getActiveNotificationsAsync(): Promise<IActiveNotificationsResponse> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/notification-actions/active`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    throw new Error(`Error fetching active notifications: ${response.status}`);
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as IActiveNotificationsResponse;
}

export async function getSupportedOutputModelsAsync(): Promise<
  Record<string, string>
> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/supported-models`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching supported output models: ${response}`);
  }
  return readDataAsync(response);
}

export async function addOutputAsync(
  output: IOutputBase,
): Promise<IOutputBase | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(output),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding output: ${response}`);
    return;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as IOutputBase | undefined;
}

export async function updateOutputAsync(
  output: IOutputBase,
): Promise<IOutputBase | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs/${output.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(output),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating output: ${response}`);
    return;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as IOutputBase | undefined;
}

export async function deleteOutputAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting output: ${response}`);
  }
}

export async function setOutputControlModeAsync(
  id: number,
  controlMode: string = "manual",
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/${id}/control-mode`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ controlMode }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error setting control mode: ${response}`);
  }
}

export async function setOutputManualStateAsync(
  id: number,
  value: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/${id}/manual-state`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error setting manual state: ${response}`);
  }
}

export async function getJournalsAsync(): Promise<
  {
    journal: SDBJournal;
    tags: SDBJournalTag[];
  }[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journals: ${response}`);
    return [];
  }
  const journals = await readDataAsync<
    { journal: SDBJournal; tags: SDBJournalTag[] }[] | undefined
  >(response);
  return journals ?? [];
}

export async function getJournalTagsAsync(): Promise<SDBJournalTag[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journal tags: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function addJournalTagAsync(
  name: string,
  color: string | null = null,
): Promise<SDBJournalTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalTag;
}

export async function updateJournalTagAsync(
  tag: SDBJournalTag,
): Promise<SDBJournalTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals/${tag.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: tag.name, color: tag.color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalTag;
}

export async function getJournalEntryTagsAsync(): Promise<
  SDBJournalEntryTag[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching journal entry tags: ${response}`);
    return [];
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag[];
}

export async function addJournalEntryTagAsync(
  name: string,
  color: string | null = null,
): Promise<SDBJournalEntryTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal entry tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag;
}

export async function updateJournalEntryTagAsync(
  tag: SDBJournalEntryTag,
): Promise<SDBJournalEntryTag | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries/${tag.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: tag.name, color: tag.color }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal entry tag: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntryTag;
}

export async function deleteJournalEntryTagAsync(id: number) {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/entries/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal entry tag: ${response}`);
  }
}

export async function deleteJournalTagAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/tags/journals/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal tag: ${response}`);
  }
}

export async function addJournalAsync(
  journal: Partial<SDBJournal>,
): Promise<SDBJournal | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(journal || {}),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding journal: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournal;
}

export async function updateJournalAsync(
  journal: SDBJournal,
): Promise<SDBJournal | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals/${journal.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...journal, id: undefined }),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating journal: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournal;
}

export async function deleteJournalAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/journals/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting journal: ${response}`);
  }
}

export async function addTagToJournalEntryAsync(
  entryId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${entryId}/tags`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tagId: String(tagId) }),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error adding tag to journal: ${response}`);
  }
}

export async function addTagToJournalAsync(
  journalId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/tags`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tagId: String(tagId) }),
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error adding tag to journal: ${response}`);
  }
}

export async function removeTagFromJournalAsync(
  journalId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/tags/${tagId}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error removing tag from journal: ${response}`);
  }
}

export async function addJournalEntryAsync(
  journalId: number,
  entry: Partial<SDBJournalEntry>,
): Promise<unknown | undefined> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/entries`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry }),
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error adding journal entry: ${response}`);
    return undefined;
  }
  return readDataAsync(response);
}

export async function getJournalEntryAsync(
  entryId: number,
  withContent = true,
): Promise<
  { entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] } | undefined
> {
  const queryString = queryBuilder({ withContent });
  const response = await fetch(
    `${SERVER_URL}/api/v2/entries/${entryId}?${queryString}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching journal entry: ${response}`);
    return undefined;
  }
  const entries = await readDataAsync<
    | { entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] }[]
    | undefined
  >(response);
  return entries?.[0];
}

export async function getJournalEntriesAsync(
  journalId: number,
  withContent = false,
): Promise<{ entry: Partial<SDBJournalEntry>; tags: SDBJournalEntryTag[] }[]> {
  const queryString = queryBuilder({ withContent });
  const response = await fetch(
    `${SERVER_URL}/api/v2/journals/${journalId}/entries?${queryString}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching journal entries: ${response}`);
    return [];
  }
  return readDataAsync(response);
}

export async function updateJournalEntryAsync(
  entry: Partial<SDBJournalEntry>,
): Promise<SDBJournalEntry | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${entry.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...entry, id: undefined }),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error updating journal entry: ${response}`);
    return undefined;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as SDBJournalEntry;
}

export async function deleteJournalEntryAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/entries/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error deleting journal entry: ${response}`);
  }
}

export async function removeTagFromJournalEntryAsync(
  entryId: number,
  tagId: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/entries/${entryId}/tags/${tagId}`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error removing tag from journal entry: ${response}`);
  }
}

export async function powerOffAsync(): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/power-off`, {
    method: "POST",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error powering off: ${response}`);
  }
}

export async function pingAsync(): Promise<boolean> {
  try {
    const response = await fetch(`${SERVER_URL}/api/v2/ping`, {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function getAvailableDevicesAsync(
  model: string,
  address?: string,
  filterUsed = true,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const queryString = queryBuilder({ address, filterUsed, subcontrollerId });
  try {
    const response = await fetch(
      `${SERVER_URL}/api/v2/outputs/available-devices/${model}/?${queryString}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
        // credentials: "include",
      },
    );
    return await readDataAsync<AvailableDevice[]>(response);
  } catch (e) {
    console.error(`Error fetching children for ${model}: ${e}`);
    return [];
  }
}

export async function getAvailableSensorDevicesAsync(
  model: string,
  address?: string,
  filterUsed = true,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const queryString = queryBuilder({ address, filterUsed, subcontrollerId });
  try {
    const response = await fetch(
      `${SERVER_URL}/api/v2/sensors/available-devices/${model}/?${queryString}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
      },
    );
    return await readDataAsync<AvailableDevice[]>(response);
  } catch (e) {
    console.error(`Error fetching sensor devices for ${model}: ${e}`);
    return [];
  }
}

export type NewCameraSettings = Omit<SDBCameraSettings, "id">;

export async function getLatestImageAsync(
  cameraId: number,
  captureNew: boolean = false,
) {
  try {
    const params = new URLSearchParams();
    if (captureNew) {
      params.set("captureNew", "true");
    }

    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    const response = await fetch(
      `${SERVER_URL}/api/v2/camera/${cameraId}/latest-image${suffix}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
        // credentials: "include",
      },
    );
    if (response.ok) {
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    }
    return (await response.json()) as ErrorResponse;
  } catch (e) {
    console.error(`Error fetching latest image: ${e}`);
    return;
  }
}

export async function testCameraLatestImageAsync(
  captureUrl: string,
): Promise<string> {
  const response = await fetch(
    buildCameraTestUrl("latest-image", "captureUrl", captureUrl),
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );

  if (!response.ok) {
    const errorResponse = (await response.json()) as ErrorResponse;
    throw new Error(
      getErrorMessage(errorResponse, "Failed to fetch test camera image."),
    );
  }

  return URL.createObjectURL(await response.blob());
}

export function getCameraStreamTestUrl(streamUrl: string): string {
  return buildCameraTestUrl("stream", "streamUrl", streamUrl);
}

export async function testCameraHealthAsync(
  healthUrl: string,
): Promise<CameraHealthTestResult> {
  const response = await fetch(
    buildCameraTestUrl("health", "healthUrl", healthUrl),
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );

  const json = (await response.json()) as SuccessResponse | ErrorResponse;
  if (!response.ok) {
    throw new Error(
      getErrorMessage(json as ErrorResponse, "Failed to check camera health."),
    );
  }

  return (json as SuccessResponse).content?.data as CameraHealthTestResult;
}

const DOWNLOAD_FRAME_LIFETIME_MS = 10 * 60 * 1000;

/**
 * Starts a timelapse download in a hidden frame. A download never loads a document into the
 * frame, so a load event means the server answered with an error, which is passed to `onError`.
 */
export function downloadTimelapse(
  cameraId: number,
  kind: "archive" | "video",
  range: { from?: string; to?: string },
  onError: (message: string) => void,
) {
  const query = new URLSearchParams(range).toString();
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/${kind}${query ? `?${query}` : ""}`;

  const removalTimer = setTimeout(
    () => iframe.remove(),
    DOWNLOAD_FRAME_LIFETIME_MS,
  );
  iframe.onload = () => {
    const fallback = `Failed to download the timelapse ${kind}.`;
    let message = fallback;
    try {
      const text = iframe.contentDocument?.body.textContent ?? "";
      message = getErrorMessage(JSON.parse(text) as ErrorResponse, fallback);
    } catch {
      // The gateway answers with an HTML page when the server is unreachable.
    }
    clearTimeout(removalTimer);
    iframe.remove();
    onError(message);
  };
  document.body.appendChild(iframe);
}

export async function getTimelapseDaysAsync(
  cameraId: number,
): Promise<TimelapseDay[]> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/days`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    throw new Error("Failed to load the timelapse days.");
  }
  return readDataAsync(response);
}

export async function getLivestreamAsync(cameraId: number) {
  return `${SERVER_URL}/api/v2/camera/${cameraId}/stream`;
}

export async function getCameraSettingsListAsync(): Promise<
  SDBCameraSettings[]
> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function getCameraSettingsAsync(
  cameraId: number,
): Promise<SDBCameraSettings> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/settings`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function createCameraSettingsAsync(
  settings: NewCameraSettings,
): Promise<SDBCameraSettings> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error creating camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function updateCameraSettingsAsync(
  cameraId: number,
  settings: NewCameraSettings,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/settings`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating camera settings: ${response}`);
  }
}

export async function deleteCameraSettingsAsync(
  cameraId: number,
): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/camera/${cameraId}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
  });
  if (!response.ok) {
    console.error(`Error deleting camera settings: ${response}`);
  }
}

export async function clearAllImagesAsync(cameraId: number): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/camera/${cameraId}/timelapse/images`,
    {
      method: "DELETE",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error clearing all images: ${response}`);
  }
}

export async function getSystemStatusAsync(): Promise<SystemStatus> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/status`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching camera settings: ${response}`);
  }
  return readDataAsync(response);
}

export async function getApplicationSettingsAsync(): Promise<ApplicationSettings> {
  const response = await fetch(`${SERVER_URL}/api/v2/settings`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });

  const json = (await response.json()) as SuccessResponse | ErrorResponse;

  if (!response.ok) {
    console.error(`Error fetching application settings: ${response}`);
    throw new Error(
      getErrorMessage(
        json as ErrorResponse,
        "Failed to load application settings.",
      ),
    );
  }

  return (json as SuccessResponse).content?.data ?? {};
}

export async function patchApplicationSettingsAsync(
  settings: ApplicationSettings,
): Promise<ApplicationSettings> {
  const response = await fetch(`${SERVER_URL}/api/v2/settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
    mode: "cors",
    // credentials: "include",
  });

  const json = (await response.json()) as SuccessResponse | ErrorResponse;

  if (!response.ok) {
    console.error(`Error updating application settings: ${response}`);
    throw new Error(
      getErrorMessage(
        json as ErrorResponse,
        "Failed to update application settings.",
      ),
    );
  }

  return (json as SuccessResponse).content?.data ?? settings;
}

export async function getSubcontrollerAsync(): Promise<{
  recognized: SDBSubcontroller[];
  unrecognized: {
    name: string;
    hostName: string;
    address: string | string[];
  }[];
}> {
  const response = await fetch(`${SERVER_URL}/api/v2/subcontrollers`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching subcontrollers: ${response}`);
  }
  return readDataAsync(response);
}

export async function getBackupsListAsync(): Promise<string[]> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching backups list: ${response}`);
  }
  return readDataAsync(response);
}

export async function downloadBackupAsync(
  fileName: string,
): Promise<{ success: boolean }> {
  const downloadUrl = `${SERVER_URL}/api/v2/system/backups/download/${fileName}`;
  try {
    // Open in a hidden iframe to prevent opening a new tab
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    document.body.appendChild(iframe);

    // Set the source to the download URL
    iframe.src = downloadUrl;

    // Clean up after a short delay to ensure download starts
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 5000);

    return { success: true };
  } catch (e) {
    console.error(`Error downloading timelapse archive:`, e);
    throw e;
  }
}

export async function uploadAndRestoreBackupAsync(
  file: File,
): Promise<SuccessResponse | ErrorResponse> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups/restore`, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": "application/octet-stream",
    },
    mode: "cors",
    // credentials: "include",
  });
  const json = await response.json();
  if (!response.ok) {
    console.error(`Error uploading and restoring backup: ${response}`);
    return json as ErrorResponse;
  }
  return json as SuccessResponse;
}

export async function createBackupAsync(): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/system/backups/create`, {
    method: "POST",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error creating backup: ${response}`);
  }
  const result = (await response.json()) as SuccessResponse<void>;
  return result.content?.data;
}

export async function getBackupCreationStatusAsync(): Promise<{
  isGeneratingBackup: boolean;
}> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/system/backups/create/status`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching backup creation status: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSubcontrollerConnectionStatusAsync(
  id: number,
): Promise<ISubcontrollerConnectionStatus> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${id}/connection-status`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching subcontrollers: ${response}`);
  }
  return readDataAsync(response);
}

/** Thrown by requests whose callers show the server's error details to the user. */
export class ApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
  }
}

async function readDataOrThrowAsync<T>(
  response: Response,
  fallbackMessage: string,
): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError(
      `${fallbackMessage} (HTTP ${response.status})`,
      response.status,
    );
  }
  if (!response.ok) {
    throw new ApiError(
      getErrorMessage(body as ErrorResponse, fallbackMessage),
      response.status,
    );
  }
  return (body as SuccessResponse<T>).content?.data as T;
}

/** Creates or updates the subcontroller for a device read over USB, and returns the settings to provision it with. */
export async function adoptESP32Async(
  device: IESP32AdoptionRequest,
): Promise<IESP32Adoption> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/esp32/adopt`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(device),
      mode: "cors",
    },
  );
  return readDataOrThrowAsync(response, "Sproot could not adopt the device.");
}

/** Tells Sproot the device accepted the hotspot password from adoption, so it becomes the one Sproot shows. */
export async function confirmESP32ProvisionedAsync(
  id: number,
  apPassword: string,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${id}/esp32/provisioned`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apPassword }),
      mode: "cors",
    },
  );
  await readDataOrThrowAsync(
    response,
    "Sproot could not record the new hotspot password.",
  );
}

export async function getSubcontrollerHotspotPasswordAsync(
  id: number,
): Promise<ISubcontrollerHotspotPassword> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${id}/hotspot-password`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
    },
  );
  return readDataOrThrowAsync(response, "Could not read the hotspot password.");
}

export async function addSubcontrollerAsync(device: {
  name: string;
  hostName: string;
}): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/subcontrollers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(device),
    mode: "cors",
    // credentials: "include",
  });

  if (!response.ok) {
    console.error(`Error adding subcontroller ${device.hostName}: ${response}`);
  }
}

export async function updateSubcontrollerAsync(device: {
  id: number;
  name: string;
}): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/${device.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(device),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error updating subcontroller: ${response}`);
  }
}

export async function getFirmwareManifestAsync(): Promise<FirmwareManifest> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/manifest`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(
      `Error fetching subcontroller firmware manifest: ${response}`,
    );
  }
  return readDataAsync(response);
}

/** Starts a firmware update over the network. Throws an ApiError with the server's explanation when it can't. */
export async function triggerSubcontrollerFirmwareUpdateAsync(
  id: number,
): Promise<FirmwareUpdateStatus> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`,
    {
      method: "POST",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    const body = (await response
      .json()
      .catch(() => null)) as ErrorResponse | null;
    throw new ApiError(
      body?.error?.details?.[0] ??
        `The update could not start (HTTP ${response.status}).`,
      response.status,
    );
  }
  const data = await readDataAsync<{
    message: string;
    update: FirmwareUpdateStatus;
  }>(response);
  return data.update;
}

export async function getSubcontrollerFirmwareUpdateStatusAsync(
  id: number,
): Promise<FirmwareUpdateStatus> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/ota-update/${id}`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching the firmware update status: ${response}`);
  }
  return readDataAsync(response);
}

export async function deleteSubcontrollerAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/subcontrollers/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting subcontroller: ${response}`);
  }
}

export async function getSubcontrollerManifestAsync(model: string) {
  let response: Response;
  try {
    switch (model.toLowerCase()) {
      case "esp32":
        response = await fetch(
          `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/manifest`,
          {
            method: "GET",
            headers: {},
            mode: "cors",
            // credentials: "include",
          },
        );
        break;
      default:
        throw new Error(`Unsupported subcontroller model: ${model}`);
    }

    if (!response.ok) {
      throw new Error(
        `Error fetching esp32 manifest: ${response.status} ${response.statusText}`,
      );
    }
  } catch (e) {
    console.error(`Error fetching esp32 manifest:`, e);
    throw e;
  }

  return (await response.json()).content.data as Record<
    "version" | "sha256" | "path",
    string
  >;
}

export async function getSubcontrollerBinaryAsync(model: string) {
  let response: Response;
  try {
    switch (model.toLowerCase()) {
      case "esp32":
        response = await fetch(
          `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/binary`,
          {
            method: "GET",
            headers: {},
            mode: "cors",
            // credentials: "include",
          },
        );
        break;
      default:
        throw new Error(`Unsupported subcontroller model: ${model}`);
    }

    if (!response.ok) {
      throw new Error(
        `Error fetching esp32 binary: ${response.status} ${response.statusText}`,
      );
    }
  } catch (e) {
    console.error(`Error fetching esp32 binary:`, e);
    throw e;
  }

  return new Uint8Array(await response.arrayBuffer());
}

export async function getSubControllerBootloaderAsync(model: string) {
  let response: Response;
  try {
    switch (model.toLowerCase()) {
      case "esp32":
        response = await fetch(
          `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/bootloader`,
          {
            method: "GET",
            headers: {},
            mode: "cors",
            // credentials: "include",
          },
        );
        break;
      default:
        throw new Error(`Unsupported subcontroller model: ${model}`);
    }

    if (!response.ok) {
      throw new Error(
        `Error fetching esp32 bootloader: ${response.status} ${response.statusText}`,
      );
    }
  } catch (e) {
    console.error(`Error fetching esp32 bootloader:`, e);
    throw e;
  }

  return new Uint8Array(await response.arrayBuffer());
}

export async function getSubControllerPartitionsAsync(model: string) {
  let response: Response;
  try {
    switch (model.toLowerCase()) {
      case "esp32":
        response = await fetch(
          `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/partitions`,
          {
            method: "GET",
            headers: {},
            mode: "cors",
            // credentials: "include",
          },
        );
        break;
      default:
        throw new Error(`Unsupported subcontroller model: ${model}`);
    }

    if (!response.ok) {
      throw new Error(
        `Error fetching esp32 partitions: ${response.status} ${response.statusText}`,
      );
    }
  } catch (e) {
    console.error(`Error fetching esp32 partitions:`, e);
    throw e;
  }

  return new Uint8Array(await response.arrayBuffer());
}

export async function getSubControllerApplicationAsync(model: string) {
  let response: Response;
  try {
    switch (model.toLowerCase()) {
      case "esp32":
        response = await fetch(
          `${SERVER_URL}/api/v2/subcontrollers/firmware/esp32/application`,
          {
            method: "GET",
            headers: {},
            mode: "cors",
            // credentials: "include",
          },
        );
        break;
      default:
        throw new Error(`Unsupported subcontroller model: ${model}`);
    }

    if (!response.ok) {
      throw new Error(
        `Error fetching esp32 application: ${response.status} ${response.statusText}`,
      );
    }
  } catch (e) {
    console.error(`Error fetching esp32 application:`, e);
    throw e;
  }

  return new Uint8Array(await response.arrayBuffer());
}

// ---------------------------------------------------------------------------
// Historical data query functions
// ---------------------------------------------------------------------------

export async function fetchSensorDataAsync(
  request: SensorDataQueryRequest,
): Promise<SensorDataQueryResponse> {
  const url = new URL(`/api/v2/sensors/${request.id}/data`, SERVER_URL);
  url.searchParams.set("timeRange.start", request.timeRange.start);
  url.searchParams.set("timeRange.end", request.timeRange.end);
  if (request.downsample)
    url.searchParams.set("downsample", request.downsample);
  if (request.cursor) url.searchParams.set("cursor", request.cursor);
  if (request.limit) url.searchParams.set("limit", String(request.limit));
  if (request.readingTypes) {
    for (const rt of request.readingTypes) {
      url.searchParams.append("readingTypes", rt);
    }
  }
  if (request.aggregates) {
    for (const agg of request.aggregates) {
      url.searchParams.append("aggregates", agg);
    }
  }
  if (request.percentile !== undefined) {
    url.searchParams.set("percentile", String(request.percentile));
  }
  const response = await fetch(url.toString(), {
    method: "GET",
    mode: "cors",
  });
  if (!response.ok) {
    throw new Error(
      `Error fetching sensor data: ${response.status} ${response.statusText}`,
    );
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content as SensorDataQueryResponse;
}

export async function fetchOutputDataAsync(
  request: OutputDataQueryRequest,
): Promise<OutputDataQueryResponse> {
  const url = new URL(`/api/v2/outputs/${request.id}/data`, SERVER_URL);
  url.searchParams.set("timeRange.start", request.timeRange.start);
  url.searchParams.set("timeRange.end", request.timeRange.end);
  if (request.downsample)
    url.searchParams.set("downsample", request.downsample);
  if (request.cursor) url.searchParams.set("cursor", request.cursor);
  if (request.limit) url.searchParams.set("limit", String(request.limit));
  if (request.aggregates) {
    for (const agg of request.aggregates) {
      url.searchParams.append("aggregates", agg);
    }
  }
  if (request.percentile !== undefined) {
    url.searchParams.set("percentile", String(request.percentile));
  }
  const response = await fetch(url.toString(), {
    method: "GET",
    mode: "cors",
  });
  if (!response.ok) {
    throw new Error(
      `Error fetching output data: ${response.status} ${response.statusText}`,
    );
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content as OutputDataQueryResponse;
}

function queryBuilder(
  params: Record<string, string | number | boolean | undefined>,
): string {
  return Object.entries(params)
    .filter(([_, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}
