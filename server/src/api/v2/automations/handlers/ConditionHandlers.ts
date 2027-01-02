import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import { Request, Response } from "express";
import { OutputCondition } from "../../../../automation/conditions/OutputCondition";
import { SensorCondition } from "../../../../automation/conditions/SensorCondition";
import { TimeCondition } from "../../../../automation/conditions/TimeCondition";
import { WeekdayCondition } from "../../../../automation/conditions/WeekdayCondition";
import { AutomationService } from "../../../../automation/AutomationService";
import { ISprootDB } from "../../../../database/ISprootDB";
import { OutputConditionConfiguration } from "../../../../automation/conditions/OutputConditionConfiguration";
import { SensorConditionConfiguration } from "../../../../automation/conditions/SensorConditionConfiguration";
import { TimeConditionConfiguration } from "../../../../automation/conditions/TimeConditionConfiguration";
import { WeekdayConditionConfiguration } from "../../../../automation/conditions/WeekdayConditionConfiguration";
import { OutputList } from "../../../../outputs/list/OutputList";
import { SensorList } from "../../../../sensors/list/SensorList";
import { MonthCondition } from "../../../../automation/conditions/MonthCondition";
import { MonthConditionConfiguration } from "../../../../automation/conditions/MonthConditionConfiguration";
import { DateRangeCondition } from "../../../../automation/conditions/DateRangeCondition";
import { DateRangeConditionConfiguration } from "../../../../automation/conditions/DateRangeConditionConfiguration";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { TimeConditionPhaseAnchorType } from "../../../../automation/conditions/ITimeCondition";
import {
  AutomationConditions,
  DateRangeCondition as ApiDateRangeCondition,
  MonthCondition as ApiMonthCondition,
  OutputCondition as ApiOutputCondition,
  SensorCondition as ApiSensorCondition,
  TimeCondition as ApiTimeCondition,
  WeekdayCondition as ApiWeekdayCondition,
  SensorConditionCreate,
  SensorConditionUpdate,
  OutputConditionCreate,
  OutputConditionUpdate,
  TimeConditionCreate,
  TimeConditionUpdate,
  WeekdayConditionCreate,
  WeekdayConditionUpdate,
  MonthConditionCreate,
  MonthConditionUpdate,
  DateRangeConditionCreate,
  DateRangeConditionUpdate,
} from "@sproot/common/api/v2/Schemas";
import { isDynamicTimePoint } from "@sproot/common/automation/TimeConditionTimePoints";
import { SettingsService } from "../../../../settings/SettingsService";
import { SETTINGS } from "../../../../database/settings/SettingsSchema";
import {
  ConditionGroups,
  groupConditions,
  toDateRangeConditionResponse,
  toMonthConditionResponse,
  toOutputConditionResponse,
  toSensorConditionResponse,
  toTimeConditionResponse,
  toWeekdayConditionResponse,
} from "../toConditionResponse";

const TIME_REGEX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

type TimeConditionConfig = {
  startTime: string | null;
  startOffsetSeconds: number | null;
  endTime: string | null;
  endOffsetSeconds: number | null;
  repeatInterval: number | null;
  repeatDuration: number | null;
  phaseAnchorType: TimeConditionPhaseAnchorType | null;
  phaseAnchorValue: string | null;
};

/** Adds what keeps an output condition from comparing `metric` to `invalidFields`. */
function validateOutputConditionMetric(
  outputList: OutputList,
  condition: Pick<OutputCondition, "metric" | "outputId" | "comparisonValue">,
  invalidFields: string[],
): void {
  if (condition.metric !== "watts") {
    return;
  }
  if (condition.comparisonValue < 0) {
    invalidFields.push("Comparison value must be 0 or more for watts.");
  }
  const output = outputList.outputs[condition.outputId];
  if (output && output.power === null) {
    invalidFields.push("Output has no power meter.");
  }
}

/** Adds the rules across fields that `config` breaks to `invalidFields`. */
function validateTimeConditionConfig(config: TimeConditionConfig, invalidFields: string[]): void {
  if (config.startTime == null && config.endTime != null) {
    invalidFields.push("End time requires a start time.");
  }
  if (config.startOffsetSeconds != null) {
    if (config.startTime == null) {
      invalidFields.push("Start offset requires a start time.");
    } else if (!isDynamicTimePoint(config.startTime)) {
      invalidFields.push("Start offset is only supported for solar/lunar time points.");
    }
  }
  if (config.endOffsetSeconds != null) {
    if (config.endTime == null) {
      invalidFields.push("End offset requires an end time.");
    } else if (!isDynamicTimePoint(config.endTime)) {
      invalidFields.push("End offset is only supported for solar/lunar time points.");
    }
  }

  const hasRepeatInterval = config.repeatInterval != null;
  const hasRepeatDuration = config.repeatDuration != null;
  if (hasRepeatInterval !== hasRepeatDuration) {
    invalidFields.push(
      "Repeat interval and repeat duration must either both be set or both be null.",
    );
  }

  if (!hasRepeatInterval) {
    if (config.phaseAnchorType != null || config.phaseAnchorValue != null) {
      invalidFields.push("Phase anchor requires a repeat pattern.");
    }
    return;
  }

  if (
    config.repeatInterval != null &&
    config.repeatDuration != null &&
    config.repeatDuration >= config.repeatInterval
  ) {
    invalidFields.push("Repeat duration must be less than repeat interval.");
  }
  if (config.startTime != null && config.endTime == null) {
    invalidFields.push("Once schedules do not support repeat patterns.");
  }

  switch (config.phaseAnchorType) {
    case "clock":
      if (config.phaseAnchorValue == null || !isValidTimeExpression(config.phaseAnchorValue)) {
        invalidFields.push(
          "Time-point phase anchors require either an HH:MM value or a supported solar/lunar point.",
        );
      }
      return;
    case "fixed":
      if (
        config.phaseAnchorValue == null ||
        Number.isNaN(new Date(config.phaseAnchorValue).getTime())
      ) {
        invalidFields.push("Fixed phase anchors require a valid absolute timestamp.");
      }
      return;
    case "window":
      if (config.startTime == null || config.endTime == null) {
        invalidFields.push("Window phase anchors require a between window.");
      }
      if (config.phaseAnchorValue != null) {
        invalidFields.push("Window phase anchors do not accept a phase anchor value.");
      }
      return;
    case "epoch":
    case "default":
    case null:
      if (config.phaseAnchorValue != null) {
        invalidFields.push("This phase anchor type does not accept a phase anchor value.");
      }
      return;
  }
}

/** Adds the days of `range` that their month does not have to `invalidFields`. 29 February is valid. */
function validateDateRangeDays(
  range: Pick<DateRangeCondition, "startMonth" | "startDate" | "endMonth" | "endDate">,
  invalidFields: string[],
): void {
  if (range.startDate > daysInMonth(range.startMonth)) {
    invalidFields.push("Invalid start date.");
  }
  if (range.endDate > daysInMonth(range.endMonth)) {
    invalidFields.push("Invalid end date.");
  }
}

function daysInMonth(month: number): number {
  const leapYear = 2024;
  return new Date(leapYear, month, 0).getDate();
}

function isValidTimeExpression(value: string): boolean {
  return TIME_REGEX.test(value) || isDynamicTimePoint(value);
}

async function validateDynamicTimeDependenciesAsync(
  settingsService: SettingsService,
  config: TimeConditionConfig,
  invalidFields: string[],
): Promise<void> {
  const usesDynamicPoint = [config.startTime, config.endTime, config.phaseAnchorValue].some(
    (value): value is string => value != null && isDynamicTimePoint(value),
  );
  if (!usesDynamicPoint) {
    return;
  }

  const settings = await settingsService.getManyAsync([
    SETTINGS.system.latitude,
    SETTINGS.system.longitude,
  ]);

  if (typeof settings[SETTINGS.system.latitude] !== "string") {
    invalidFields.push("Dynamic solar/lunar time points require system.latitude to be configured.");
  }
  if (typeof settings[SETTINGS.system.longitude] !== "string") {
    invalidFields.push(
      "Dynamic solar/lunar time points require system.longitude to be configured.",
    );
  }
}

function normalizeTimeConditionConfig(partial: {
  [K in keyof TimeConditionConfig]?: TimeConditionConfig[K] | undefined;
}): TimeConditionConfig {
  return {
    startTime: partial.startTime ?? null,
    startOffsetSeconds: partial.startOffsetSeconds ?? null,
    endTime: partial.endTime ?? null,
    endOffsetSeconds: partial.endOffsetSeconds ?? null,
    repeatInterval: partial.repeatInterval ?? null,
    repeatDuration: partial.repeatDuration ?? null,
    phaseAnchorType: partial.phaseAnchorType ?? null,
    phaseAnchorValue: partial.phaseAnchorValue ?? null,
  };
}

function getDefinedOrFallback<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

/** The types of condition, as they are in the paths of the API. */
export const CONDITION_TYPES = [
  "sensor",
  "output",
  "time",
  "weekday",
  "month",
  "date-range",
] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

type Condition =
  | ApiSensorCondition
  | ApiOutputCondition
  | ApiTimeCondition
  | ApiWeekdayCondition
  | ApiMonthCondition
  | ApiDateRangeCondition;

async function getConditionsOfTypeAsync(
  sprootDB: ISprootDB,
  automationId: number,
  type: ConditionType,
): Promise<Condition[]> {
  const { conditions } = sprootDB.automations;
  switch (type) {
    case "sensor":
      return (await conditions.sensor.getAsync(automationId)).map(toSensorConditionResponse);
    case "output":
      return (await conditions.output.getAsync(automationId)).map(toOutputConditionResponse);
    case "time":
      return (await conditions.time.getAsync(automationId)).map(toTimeConditionResponse);
    case "weekday":
      return (await conditions.weekday.getAsync(automationId)).map(toWeekdayConditionResponse);
    case "month":
      return (await conditions.month.getAsync(automationId)).map(toMonthConditionResponse);
    case "date-range":
      return (await conditions.dateRange.getAsync(automationId)).map(toDateRangeConditionResponse);
  }
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getAllAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<AutomationConditions> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let getAllConditionsResponse: SuccessResponse<AutomationConditions> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      getAllConditionsResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
      return getAllConditionsResponse;
    }

    const { conditions } = sprootDB.automations;
    getAllConditionsResponse = {
      statusCode: 200,
      content: {
        data: {
          sensor: groupConditions(
            (await conditions.sensor.getAsync(automationId)).map(toSensorConditionResponse),
          ),
          output: groupConditions(
            (await conditions.output.getAsync(automationId)).map(toOutputConditionResponse),
          ),
          time: groupConditions(
            (await conditions.time.getAsync(automationId)).map(toTimeConditionResponse),
          ),
          weekday: groupConditions(
            (await conditions.weekday.getAsync(automationId)).map(toWeekdayConditionResponse),
          ),
          month: groupConditions(
            (await conditions.month.getAsync(automationId)).map(toMonthConditionResponse),
          ),
          dateRange: groupConditions(
            (await conditions.dateRange.getAsync(automationId)).map(toDateRangeConditionResponse),
          ),
        },
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    getAllConditionsResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return getAllConditionsResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getByTypeAsync(
  request: Request,
  response: Response,
  type: ConditionType,
): Promise<SuccessResponse<ConditionGroups<Condition>> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let getConditionResponse: SuccessResponse<ConditionGroups<Condition>> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      getConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
      return getConditionResponse;
    }

    const conditions = await getConditionsOfTypeAsync(sprootDB, automationId, type);
    getConditionResponse = {
      statusCode: 200,
      content: {
        data: groupConditions(conditions),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    getConditionResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return getConditionResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getOneOfByTypeAsync(
  request: Request,
  response: Response,
  type: ConditionType,
): Promise<SuccessResponse<Condition> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let getConditionResponse: SuccessResponse<Condition> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);
  const conditionId = Number(request.params["conditionId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      getConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
      return getConditionResponse;
    }

    const condition = (await getConditionsOfTypeAsync(sprootDB, automationId, type)).find(
      ({ id }) => id === conditionId,
    );

    if (condition == null) {
      getConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Condition with Id ${conditionId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };
    } else {
      getConditionResponse = {
        statusCode: 200,
        content: {
          data: condition,
        },
        ...response.locals["defaultProperties"],
      };
    }
  } catch (error) {
    getConditionResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return getConditionResponse;
}

/**
 * Possible statusCodes: 201, 400, 401, 404, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
  conditionType: ConditionType,
): Promise<SuccessResponse<Condition> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const settingsService = request.app.get(DI_KEYS.SettingsService) as SettingsService;
  let addConditionResponse: SuccessResponse<Condition> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      addConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };

      return addConditionResponse;
    }

    const invalidFields: string[] = [];
    let resultId: number | undefined = undefined;
    let creationResult: Condition | undefined = undefined;

    switch (conditionType) {
      case "sensor": {
        const body: SensorConditionCreate = request.body;
        const sensor = sensorList.sensors[body.sensorId];
        if (sensor == null) {
          invalidFields.push("Sensor does not exist.");
          break;
        }
        resultId = await automationService.addSensorConditionAsync(
          automationId,
          body.groupType,
          body.operator,
          body.comparisonValue,
          body.comparisonLookback ?? null,
          body.sensorId,
          body.readingType,
        );
        creationResult = toSensorConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          sensorId: body.sensorId,
          sensorName: sensor.name,
          readingType: body.readingType,
          operator: body.operator,
          comparisonValue: body.comparisonValue,
          comparisonLookback: body.comparisonLookback ?? null,
        });
        break;
      }
      case "output": {
        const body: OutputConditionCreate = request.body;
        const metric = body.metric ?? "value";
        const output = outputList.outputs[body.outputId];
        if (output == null) {
          invalidFields.push("Output does not exist.");
        }
        validateOutputConditionMetric(outputList, { ...body, metric }, invalidFields);
        if (output == null || invalidFields.length > 0) {
          break;
        }
        resultId = await automationService.addOutputConditionAsync(
          automationId,
          body.groupType,
          body.operator,
          body.comparisonValue,
          body.comparisonLookback ?? null,
          body.outputId,
          metric,
        );
        creationResult = toOutputConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          outputId: body.outputId,
          outputName: output.name,
          metric,
          operator: body.operator,
          comparisonValue: body.comparisonValue,
          comparisonLookback: body.comparisonLookback ?? null,
        });
        break;
      }
      case "time": {
        const body: TimeConditionCreate = request.body;
        const config = normalizeTimeConditionConfig(body);
        validateTimeConditionConfig(config, invalidFields);
        await validateDynamicTimeDependenciesAsync(settingsService, config, invalidFields);
        if (invalidFields.length > 0) {
          break;
        }
        resultId = await automationService.addTimeConditionAsync(
          automationId,
          body.groupType,
          config.startTime,
          config.startOffsetSeconds,
          config.endTime,
          config.endOffsetSeconds,
          config.repeatInterval,
          config.repeatDuration,
          config.phaseAnchorType,
          config.phaseAnchorValue,
        );
        creationResult = toTimeConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          ...config,
        });
        break;
      }
      case "weekday": {
        const body: WeekdayConditionCreate = request.body;
        resultId = await automationService.addWeekdayConditionAsync(
          automationId,
          body.groupType,
          body.weekdays,
        );
        creationResult = toWeekdayConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          weekdays: body.weekdays,
        });
        break;
      }
      case "month": {
        const body: MonthConditionCreate = request.body;
        resultId = await automationService.addMonthConditionAsync(
          automationId,
          body.groupType,
          body.months,
        );
        creationResult = toMonthConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          months: body.months,
        });
        break;
      }
      case "date-range": {
        const body: DateRangeConditionCreate = request.body;
        validateDateRangeDays(body, invalidFields);
        if (invalidFields.length > 0) {
          break;
        }
        resultId = await automationService.addDateRangeConditionAsync(
          automationId,
          body.groupType,
          body.startMonth,
          body.startDate,
          body.endMonth,
          body.endDate,
        );
        creationResult = toDateRangeConditionResponse({
          id: resultId,
          automationId,
          groupType: body.groupType,
          startMonth: body.startMonth,
          startDate: body.startDate,
          endMonth: body.endMonth,
          endDate: body.endDate,
        });
        break;
      }
    }

    if (creationResult == null) {
      addConditionResponse = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: request.originalUrl,
          details: invalidFields,
        },
        ...response.locals["defaultProperties"],
      };
      return addConditionResponse;
    }
    addConditionResponse = {
      statusCode: 201,
      content: {
        data: creationResult,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    addConditionResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return addConditionResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function updateAsync(
  request: Request,
  response: Response,
  conditionType: ConditionType,
): Promise<SuccessResponse<Condition> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  const settingsService = request.app.get(DI_KEYS.SettingsService) as SettingsService;
  let updateConditionResponse: SuccessResponse<Condition> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);
  const conditionId = Number(request.params["conditionId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      updateConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };

      return updateConditionResponse;
    }

    let conditions:
      | SensorConditionConfiguration[]
      | OutputConditionConfiguration[]
      | TimeConditionConfiguration[]
      | WeekdayConditionConfiguration[]
      | MonthConditionConfiguration[]
      | DateRangeConditionConfiguration[] = [];
    switch (conditionType) {
      case "sensor":
        conditions = await sprootDB.automations.conditions.sensor.getAsync(automationId);
        break;
      case "output":
        conditions = await sprootDB.automations.conditions.output.getAsync(automationId);
        break;
      case "time":
        conditions = await sprootDB.automations.conditions.time.getAsync(automationId);
        break;
      case "weekday":
        conditions = await sprootDB.automations.conditions.weekday.getAsync(automationId);
        break;
      case "month":
        conditions = await sprootDB.automations.conditions.month.getAsync(automationId);
        break;
      case "date-range":
        conditions = await sprootDB.automations.conditions.dateRange.getAsync(automationId);
        break;
    }

    const savedCondition = conditions.find((c) => c.id == conditionId);
    if (!savedCondition) {
      updateConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `${conditionType.charAt(0).toUpperCase() + conditionType.slice(1)} condition with Id ${conditionId} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };

      return updateConditionResponse;
    }

    const invalidDetails: string[] = [];
    let updateResult: Condition | undefined = undefined;
    savedCondition.groupType = request.body.groupType ?? savedCondition.groupType;
    switch (conditionType) {
      case "sensor": {
        const body: SensorConditionUpdate = request.body;
        const savedSensorCondition = savedCondition as SensorConditionConfiguration;
        const condition = new SensorCondition(
          savedSensorCondition.id,
          savedSensorCondition.groupType,
          body.sensorId ?? savedSensorCondition.sensorId,
          body.readingType ?? savedSensorCondition.readingType,
          body.operator ?? savedSensorCondition.operator,
          body.comparisonValue ?? savedSensorCondition.comparisonValue,
          getDefinedOrFallback(body.comparisonLookback, savedSensorCondition.comparisonLookback),
        );
        const sensor = sensorList.sensors[condition.sensorId];
        if (sensor == null) {
          invalidDetails.push("Sensor does not exist.");
          break;
        }
        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toSensorConditionResponse({
          ...condition,
          automationId,
          sensorName: sensor.name,
        });
        break;
      }
      case "output": {
        const body: OutputConditionUpdate = request.body;
        const savedOutputCondition = savedCondition as OutputConditionConfiguration;
        const condition = new OutputCondition(
          savedOutputCondition.id,
          savedOutputCondition.groupType,
          body.outputId ?? savedOutputCondition.outputId,
          body.operator ?? savedOutputCondition.operator,
          body.comparisonValue ?? savedOutputCondition.comparisonValue,
          getDefinedOrFallback(body.comparisonLookback, savedOutputCondition.comparisonLookback),
          body.metric ?? savedOutputCondition.metric,
        );
        const output = outputList.outputs[condition.outputId];
        if (output == null) {
          invalidDetails.push("Output does not exist.");
        }
        validateOutputConditionMetric(outputList, condition, invalidDetails);
        if (output == null || invalidDetails.length > 0) {
          break;
        }

        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toOutputConditionResponse({
          ...condition,
          automationId,
          outputName: output.name,
        });
        break;
      }
      case "time": {
        const body: TimeConditionUpdate = request.body;
        const savedTimeCondition = savedCondition as TimeConditionConfiguration;
        const config = normalizeTimeConditionConfig({
          startTime: getDefinedOrFallback(body.startTime, savedTimeCondition.startTime),
          startOffsetSeconds: getDefinedOrFallback(
            body.startOffsetSeconds,
            savedTimeCondition.startOffsetSeconds,
          ),
          endTime: getDefinedOrFallback(body.endTime, savedTimeCondition.endTime),
          endOffsetSeconds: getDefinedOrFallback(
            body.endOffsetSeconds,
            savedTimeCondition.endOffsetSeconds,
          ),
          repeatInterval: getDefinedOrFallback(
            body.repeatInterval,
            savedTimeCondition.repeatInterval,
          ),
          repeatDuration: getDefinedOrFallback(
            body.repeatDuration,
            savedTimeCondition.repeatDuration,
          ),
          phaseAnchorType: getDefinedOrFallback(
            body.phaseAnchorType,
            savedTimeCondition.phaseAnchorType,
          ),
          phaseAnchorValue: getDefinedOrFallback(
            body.phaseAnchorValue,
            savedTimeCondition.phaseAnchorValue,
          ),
        });

        const condition = new TimeCondition(
          savedTimeCondition.id,
          savedTimeCondition.groupType,
          config.startTime,
          config.endTime,
          config.repeatInterval,
          config.repeatDuration,
          config.phaseAnchorType,
          config.phaseAnchorValue,
          automationService.timeExpressionResolver,
          config.startOffsetSeconds,
          config.endOffsetSeconds,
        );
        validateTimeConditionConfig(config, invalidDetails);
        await validateDynamicTimeDependenciesAsync(settingsService, config, invalidDetails);
        if (invalidDetails.length > 0) {
          break;
        }
        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toTimeConditionResponse({
          id: condition.id,
          automationId,
          groupType: condition.groupType,
          ...config,
        });
        break;
      }
      case "weekday": {
        const body: WeekdayConditionUpdate = request.body;
        const savedWeekdayCondition = savedCondition as WeekdayConditionConfiguration;
        const condition = new WeekdayCondition(
          savedWeekdayCondition.id,
          savedWeekdayCondition.groupType,
          body.weekdays ?? savedWeekdayCondition.weekdays,
        );
        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toWeekdayConditionResponse({ ...condition, automationId });
        break;
      }
      case "month": {
        const body: MonthConditionUpdate = request.body;
        const savedMonthCondition = savedCondition as MonthConditionConfiguration;
        const condition = new MonthCondition(
          savedMonthCondition.id,
          savedMonthCondition.groupType,
          body.months ?? savedMonthCondition.months,
        );
        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toMonthConditionResponse({ ...condition, automationId });
        break;
      }
      case "date-range": {
        const body: DateRangeConditionUpdate = request.body;
        const savedDateRangeCondition = savedCondition as DateRangeConditionConfiguration;
        const condition = new DateRangeCondition(
          savedDateRangeCondition.id,
          savedDateRangeCondition.groupType,
          body.startMonth ?? savedDateRangeCondition.startMonth,
          body.startDate ?? savedDateRangeCondition.startDate,
          body.endMonth ?? savedDateRangeCondition.endMonth,
          body.endDate ?? savedDateRangeCondition.endDate,
        );
        validateDateRangeDays(condition, invalidDetails);
        if (invalidDetails.length > 0) {
          break;
        }
        await automationService.updateConditionAsync(automationId, condition);
        updateResult = toDateRangeConditionResponse({ ...condition, automationId });
        break;
      }
    }

    if (!updateResult) {
      updateConditionResponse = {
        statusCode: 400,
        error: {
          name: "Bad Request",
          url: request.originalUrl,
          details: invalidDetails,
        },
        ...response.locals["defaultProperties"],
      };
      return updateConditionResponse;
    }
    updateConditionResponse = {
      statusCode: 200,
      content: {
        data: updateResult,
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    updateConditionResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return updateConditionResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function deleteAsync(
  request: Request,
  response: Response,
  conditionType: ConditionType,
): Promise<SuccessResponse<{ message: string }> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  let deleteConditionResponse: SuccessResponse<{ message: string }> | ErrorResponse;

  const automationId = Number(request.params["automationId"]);
  const conditionId = Number(request.params["conditionId"]);

  try {
    const automation = await sprootDB.automations.getByIdAsync(automationId);
    if (automation.length == 0) {
      deleteConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [`Automation with Id ${automationId} not found.`],
        },
        ...response.locals["defaultProperties"],
      };

      return deleteConditionResponse;
    }

    let conditions:
      | SensorConditionConfiguration[]
      | OutputConditionConfiguration[]
      | TimeConditionConfiguration[]
      | WeekdayConditionConfiguration[]
      | MonthConditionConfiguration[]
      | DateRangeConditionConfiguration[] = [];
    switch (conditionType) {
      case "sensor":
        conditions = await sprootDB.automations.conditions.sensor.getAsync(automationId);
        break;
      case "output":
        conditions = await sprootDB.automations.conditions.output.getAsync(automationId);
        break;
      case "time":
        conditions = await sprootDB.automations.conditions.time.getAsync(automationId);
        break;
      case "weekday":
        conditions = await sprootDB.automations.conditions.weekday.getAsync(automationId);
        break;
      case "month":
        conditions = await sprootDB.automations.conditions.month.getAsync(automationId);
        break;
      case "date-range":
        conditions = await sprootDB.automations.conditions.dateRange.getAsync(automationId);
        break;
    }

    const savedCondition = conditions.find((c) => c.id == conditionId);
    if (!savedCondition) {
      deleteConditionResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `${conditionType.charAt(0).toUpperCase() + conditionType.slice(1)} condition with Id ${conditionId} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };

      return deleteConditionResponse;
    }

    if (conditionType === "sensor") {
      await automationService.deleteSensorConditionAsync(automationId, conditionId);
    }
    if (conditionType === "output") {
      await automationService.deleteOutputConditionAsync(automationId, conditionId);
    }
    if (conditionType === "time") {
      await automationService.deleteTimeConditionAsync(automationId, conditionId);
    }
    if (conditionType === "weekday") {
      await automationService.deleteWeekdayConditionAsync(automationId, conditionId);
    }
    if (conditionType === "month") {
      await automationService.deleteMonthConditionAsync(automationId, conditionId);
    }
    if (conditionType === "date-range") {
      await automationService.deleteDateRangeConditionAsync(automationId, conditionId);
    }

    deleteConditionResponse = {
      statusCode: 200,
      content: {
        data: {
          message: "Condition deleted successfully.",
        },
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    deleteConditionResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return deleteConditionResponse;
}
