import {
  AutomationOperator,
  IAutomation,
} from "@sproot/common/automation/IAutomation";
import { SDBSensorCondition } from "@sproot/common/database/SDBSensorCondition";
import { SDBOutputCondition } from "@sproot/common/database/SDBOutputCondition";
import { SDBTimeCondition } from "@sproot/common/database/SDBTimeCondition";
import { SDBWeekdayCondition } from "@sproot/common/database/SDBWeekdayCondition";
import { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import {
  ConditionGroupType,
  ConditionOperator,
  OutputConditionMetric,
} from "@sproot/common/automation/ConditionTypes";
import { SDBMonthCondition } from "@sproot/common/database/SDBMonthCondition";
import { SDBDateRangeCondition } from "@sproot/common/database/SDBDateRangeCondition";
import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import type { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";
import type { OutputCurve } from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
import type { OutputVariation } from "@sproot/common/automation/OutputVariation";
import { requestAsync } from "./api";

export async function getAutomationsAsync(): Promise<IAutomation[]> {
  return requestAsync("GET", "/automations", "Error fetching automations");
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
  return requestAsync(
    "GET",
    `/automations/${automationId}/conditions`,
    "Error fetching conditions",
  );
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
  metric: OutputConditionMetric,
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
      metric,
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
  return requestAsync(
    "GET",
    `/output-actions?automationId=${automationId}`,
    "Error fetching output actions",
  );
}

/** What an output action sets its output to. A null range means no limits, and a null variation no random changes. */
export type OutputLevel = ({ value: number } | { curve: OutputCurve }) & {
  range: OutputRange | null;
  variation: OutputVariation | null;
};

export async function addOutputActionAsync(
  automationId: number,
  outputId: number,
  level: OutputLevel,
  precedence: OutputActionPrecedence,
): Promise<void> {
  return requestAsync("POST", "/output-actions", "Error adding output action", {
    automationId,
    outputId,
    ...level,
    precedence,
  });
}

export async function updateOutputActionAsync(
  id: number,
  level: OutputLevel,
  precedence: OutputActionPrecedence,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/output-actions/${id}`,
    "Error updating output action",
    { ...level, precedence },
  );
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
  return requestAsync(
    "GET",
    `/notification-actions?automationId=${automationId}`,
    "Error fetching notification actions",
  );
}
