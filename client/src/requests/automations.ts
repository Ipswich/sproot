import type {
  Automation,
  AutomationActionsQuery,
  AutomationConditions,
  AutomationCreate,
  AutomationOperator,
  AutomationUpdate,
  ConditionGroupType,
  ConditionOperator,
  DateRangeConditionCreate,
  MonthConditionCreate,
  NotificationAction,
  OutputAction,
  OutputActionCreate,
  OutputActionPrecedence,
  OutputActionUpdate,
  OutputConditionCreate,
  OutputConditionMetric,
  OutputCurve,
  OutputRange,
  OutputVariation,
  ReadingType,
  SensorConditionCreate,
  TimeConditionCreate,
  WeekdayConditionCreate,
} from "@sproot/common/api/v2/Schemas";
import { queryBuilder, requestAsync } from "./api";

export async function getAutomationsAsync(): Promise<Automation[]> {
  return requestAsync("GET", "/automations", "Error fetching automations");
}

export async function addAutomationAsync(
  name: string,
  operator: AutomationOperator,
): Promise<Automation> {
  return requestAsync("POST", "/automations", "Error adding automation", {
    name,
    operator,
  } satisfies AutomationCreate);
}

export async function updateAutomationAsync(
  id: number,
  changes: AutomationUpdate,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/automations/${id}`,
    "Error updating automation",
    changes,
  );
}

export async function deleteAutomationAsync(id: number): Promise<void> {
  return requestAsync(
    "DELETE",
    `/automations/${id}`,
    "Error deleting automation",
  );
}

export async function getConditionsAsync(
  automationId: number,
): Promise<AutomationConditions> {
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
  sensorId: number,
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
    } satisfies SensorConditionCreate,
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
  outputId: number,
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
    } satisfies OutputConditionCreate,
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
  timeCondition: Omit<TimeConditionCreate, "groupType">,
): Promise<void> {
  return requestAsync(
    "POST",
    `/automations/${automationId}/conditions/time`,
    "Error adding time condition",
    { groupType, ...timeCondition } satisfies TimeConditionCreate,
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
    { groupType, weekdays } satisfies WeekdayConditionCreate,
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
    { groupType, months } satisfies MonthConditionCreate,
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
    } satisfies DateRangeConditionCreate,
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
): Promise<OutputAction[]> {
  return requestAsync(
    "GET",
    `/output-actions?${queryBuilder<AutomationActionsQuery>({ automationId })}`,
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
  } satisfies OutputActionCreate);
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
    { ...level, precedence } satisfies OutputActionUpdate,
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
): Promise<NotificationAction[]> {
  return requestAsync(
    "GET",
    `/notification-actions?${queryBuilder<AutomationActionsQuery>({ automationId })}`,
    "Error fetching notification actions",
  );
}
