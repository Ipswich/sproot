import {
  AutomationOperator,
  IAutomation,
} from "@sproot/automation/IAutomation";
import { SDBSensorCondition } from "@sproot/database/SDBSensorCondition";
import { SDBOutputCondition } from "@sproot/database/SDBOutputCondition";
import { SDBTimeCondition } from "@sproot/database/SDBTimeCondition";
import { SDBWeekdayCondition } from "@sproot/database/SDBWeekdayCondition";
import { SDBOutputAction } from "@sproot/database/SDBOutputAction";
import { ReadingType } from "@sproot/sensors/ReadingType";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import {
  ConditionGroupType,
  ConditionOperator,
} from "@sproot/automation/ConditionTypes";
import { SDBMonthCondition } from "@sproot/database/SDBMonthCondition";
import { SDBDateRangeCondition } from "@sproot/database/SDBDateRangeCondition";
import { SDBNotificationAction } from "@sproot/database/SDBNotificationAction";
import type { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import { SERVER_URL, readDataAsync, requestAsync } from "./api";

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
  return requestAsync("POST", "/automations", "Error adding automation", {
    name,
    operator,
  });
}

export async function updateAutomationAsync(
  id: number,
  name?: string,
  operator?: AutomationOperator,
  enabled?: boolean,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/automations/${id}`,
    "Error updating automation",
    { name, operator, enabled },
  );
}

export async function deleteAutomationAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${id}`,
    "Error deleting automation",
  );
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
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/sensor`,
    "Error adding sensor condition",
    {
      groupType,
      operator,
      comparisonValue,
      comparisonLookback,
      sensorId,
      readingType,
    },
  );
}

export async function deleteSensorConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/sensor/${id}`,
    "Error deleting sensor condition",
  );
}

export async function addOutputConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  operator: ConditionOperator,
  comparisonValue: number,
  comparisonLookback: number | null,
  outputId: string,
): Promise<void> {
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/output`,
    "Error adding output condition",
    {
      groupType,
      operator,
      comparisonValue,
      comparisonLookback,
      outputId,
    },
  );
}

export async function deleteOutputConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/output/${id}`,
    "Error deleting output condition",
  );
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
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/time`,
    "Error adding time condition",
    { groupType, ...timeCondition },
  );
}

export async function deleteTimeConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/time/${id}`,
    "Error deleting time condition",
  );
}

export async function addWeekdayConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  weekdays: number,
): Promise<void> {
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/weekday`,
    "Error adding weekday condition",
    { groupType, weekdays },
  );
}

export async function deleteWeekdayConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/weekday/${id}`,
    "Error deleting weekday condition",
  );
}

export async function addMonthConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  months: number,
): Promise<void> {
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/month`,
    "Error adding month condition",
    { groupType, months },
  );
}

export async function deleteMonthConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/month/${id}`,
    "Error deleting month condition",
  );
}

export async function addDateRangeConditionAsync(
  automationId: number,
  groupType: ConditionGroupType,
  startMonth: number,
  startDate: number,
  endMonth: number,
  endDate: number,
): Promise<void> {
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/date-range`,
    "Error adding date range condition",
    {
      groupType,
      startMonth,
      startDate,
      endMonth,
      endDate,
    },
  );
}

export async function deleteDateRangeConditionAsync(
  automationId: number,
  id: number,
): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${automationId}/conditions/date-range/${id}`,
    "Error deleting date range condition",
  );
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
): Promise<void> {
  return requestAsync("POST", "/output-actions", "Error adding output action", {
    automationId,
    outputId,
    value,
    precedence,
  });
}

export async function deleteOutputActionAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/output-actions/${id}`,
    "Error deleting output action",
  );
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
