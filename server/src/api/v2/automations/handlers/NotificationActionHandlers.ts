import { ISprootDB } from "../../../../database/ISprootDB";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  ActiveNotifications,
  NotificationAction,
  NotificationMissingPlaceholders,
  NotificationPlaceholder,
  NotificationPreview,
  NotificationPreviewKind,
} from "@sproot/common/api/v2/Schemas";
import { Request, Response } from "express";
import { AutomationService } from "../../../../automation/AutomationService";
import { NotificationActionManager } from "../../../../automation/notifications/NotificationActionManager";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { badRequest, notFound, serviceUnavailable, success } from "../../ResponseHelpers";
import {
  isNotificationSeverity,
  NOTIFICATION_SEVERITY_VALUES,
} from "@sproot/common/notifications/NotificationSeverity";
import type { NotificationActionSettings } from "../../../../database/repositories/automations/actions/INotificationActionsRepository";
import type { NotificationMessageRenderer } from "../../../../automation/notifications/NotificationMessageRenderer";
import type { NotificationEpisodeTracker } from "../../../../automation/notifications/NotificationEpisodeTracker";
import { buildPlaceholderCatalog } from "../../../../automation/notifications/PlaceholderCatalog";
import type { SensorList } from "../../../../sensors/list/SensorList";
import type { OutputList } from "../../../../outputs/list/OutputList";
import { toActiveNotificationsResponse } from "../toActiveNotificationsResponse";
import { toNotificationActionResponse } from "../toNotificationActionResponse";
import { SETTINGS } from "../../../../database/settings/SettingsSchema";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

const SUBJECT_MAX_LENGTH = 128;
const MAX_DELAY_SECONDS = 86_400;
const MIN_RENOTIFY_SECONDS = 60;
const MAX_RENOTIFY_SECONDS = 604_800;
const MAX_DESTINATIONS = 50;

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Validates the notification action fields present in `body`. Subject and content are required
 * unless `partial` is true; every other field is optional.
 */
export function validateNotificationActionSettings(
  body: Record<string, unknown>,
  partial: boolean,
): { settings: Partial<NotificationActionSettings>; errors: string[] } {
  const settings: Partial<NotificationActionSettings> = {};
  const errors: string[] = [];

  for (const key of ["subject", "content"] as const) {
    const value = body[key];
    if (value === undefined && partial) {
      continue;
    }
    const label = key === "subject" ? "Subject" : "Content";
    if (typeof value !== "string" || value.trim() === "") {
      errors.push(`${label} is required.`);
    } else if (key === "subject" && value.length > SUBJECT_MAX_LENGTH) {
      errors.push(`Subject must be at most ${SUBJECT_MAX_LENGTH} characters.`);
    } else {
      settings[key] = value;
    }
  }

  const resolveContent = body["resolveContent"];
  if (resolveContent !== undefined) {
    if (
      resolveContent === null ||
      (typeof resolveContent === "string" && resolveContent.trim() !== "")
    ) {
      settings.resolveContent = resolveContent;
    } else {
      errors.push("Resolve message must be null or text.");
    }
  }

  if (body["severity"] !== undefined) {
    if (isNotificationSeverity(body["severity"])) {
      settings.severity = body["severity"];
    } else {
      errors.push(`Severity must be one of ${NOTIFICATION_SEVERITY_VALUES.join(", ")}.`);
    }
  }

  if (body["notifyOnResolve"] !== undefined) {
    if (typeof body["notifyOnResolve"] === "boolean") {
      settings.notifyOnResolve = body["notifyOnResolve"];
    } else {
      errors.push("Notify on resolve must be true or false.");
    }
  }

  const delayLabels = {
    triggerDelaySeconds: "Trigger delay",
    resolveDelaySeconds: "Resolve delay",
    cooldownSeconds: "Cooldown",
  } as const;
  for (const [key, label] of Object.entries(delayLabels) as [keyof typeof delayLabels, string][]) {
    const value = body[key];
    if (value === undefined) {
      continue;
    }
    if (isIntegerBetween(value, 0, MAX_DELAY_SECONDS)) {
      settings[key] = value;
    } else {
      errors.push(`${label} must be a whole number of seconds from 0 to ${MAX_DELAY_SECONDS}.`);
    }
  }

  const renotify = body["renotifySeconds"];
  if (renotify !== undefined) {
    if (
      renotify === null ||
      isIntegerBetween(renotify, MIN_RENOTIFY_SECONDS, MAX_RENOTIFY_SECONDS)
    ) {
      settings.renotifySeconds = renotify;
    } else {
      errors.push(
        `Reminder interval must be null or a whole number of seconds from ${MIN_RENOTIFY_SECONDS} to ${MAX_RENOTIFY_SECONDS}.`,
      );
    }
  }

  const destinationIds = body["destinationIds"];
  if (destinationIds !== undefined) {
    if (
      Array.isArray(destinationIds) &&
      destinationIds.length <= MAX_DESTINATIONS &&
      destinationIds.every((id) => isIntegerBetween(id, 1, Number.MAX_SAFE_INTEGER))
    ) {
      settings.destinationIds = [...new Set(destinationIds as number[])].sort((a, b) => a - b);
    } else {
      errors.push(`Destinations must be a list of at most ${MAX_DESTINATIONS} destination Ids.`);
    }
  }

  return { settings, errors };
}

/** Returns an error for destination ids that do not exist, or null when they all do. */
async function findUnknownDestinationsAsync(
  sprootDB: ISprootDB,
  destinationIds: number[] | undefined,
): Promise<string | null> {
  if (destinationIds == null || destinationIds.length === 0) {
    return null;
  }
  const known = new Set(
    (await sprootDB.notificationDestinations.getAllAsync()).map((destination) => destination.id),
  );
  const unknown = destinationIds.filter((id) => !known.has(id));
  return unknown.length === 0
    ? null
    : `Unknown notification destination Ids: ${unknown.join(", ")}.`;
}

/**
 * Possible statusCodes: 200, 400, 401, 503
 */
export async function getAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationAction[]> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let automationResponse: SuccessResponse<NotificationAction[]> | ErrorResponse;

  try {
    if (
      request.query["automationId"] != null &&
      !isNaN(parseInt(request.query["automationId"] as string))
    ) {
      const notifications = await sprootDB.automations.actions.notification.getAsync(
        parseInt(request.query["automationId"] as string),
      );
      automationResponse = {
        statusCode: 200,
        content: {
          data: notifications.map(toNotificationActionResponse),
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    const notifications = await sprootDB.automations.actions.notification.getAllAsync();
    automationResponse = {
      statusCode: 200,
      content: {
        data: notifications.map(toNotificationActionResponse),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getByIdAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationAction> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  let automationResponse: SuccessResponse<NotificationAction> | ErrorResponse;

  if (
    (request.params["notificationActionId"] as string) == null ||
    isNaN(parseInt(request.params["notificationActionId"] as string))
  ) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing notification action Id."],
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    const notificationActionId = parseInt((request.params["notificationActionId"] as string) ?? "");
    const notification = (
      await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    if (notification == null) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `Notification action with Id ${request.params["notificationActionId"] as string} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    automationResponse = {
      statusCode: 200,
      content: {
        data: toNotificationActionResponse(notification),
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 201, 400, 401, 404, 503
 */
export async function addAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationAction> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  let automationResponse: SuccessResponse<NotificationAction> | ErrorResponse;

  const body = (request.body ?? {}) as Record<string, unknown>;
  const automationId = parseInt(String(body["automationId"] ?? ""));
  const { settings, errors } = validateNotificationActionSettings(body, false);

  const invalidFields = [];
  if (isNaN(automationId)) {
    invalidFields.push("Invalid or missing automation Id.");
  }
  invalidFields.push(...errors);

  if (invalidFields.length > 0) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: invalidFields,
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    if ((await sprootDB.automations.getByIdAsync(automationId)).length == 0) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: ["Automation not found."],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    const unknownDestinations = await findUnknownDestinationsAsync(
      sprootDB,
      settings.destinationIds,
    );
    if (unknownDestinations != null) {
      return badRequest(request, response, [unknownDestinations]);
    }

    const notificationActionId = await automationService.addNotificationActionAsync(automationId, {
      ...settings,
      subject: settings.subject!,
      content: settings.content!,
    });
    const created = (
      await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    automationResponse = {
      statusCode: 201,
      content: {
        data: toNotificationActionResponse(created!),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function updateAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationAction> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const idParameter = request.params["notificationActionId"] as string;

  if (!/^\d+$/.test(idParameter ?? "")) {
    return badRequest(request, response, ["Invalid or missing notification action Id."]);
  }

  const { settings, errors } = validateNotificationActionSettings(
    (request.body ?? {}) as Record<string, unknown>,
    true,
  );
  if (errors.length > 0) {
    return badRequest(request, response, errors);
  }

  try {
    const notificationActionId = parseInt(idParameter, 10);
    const unknownDestinations = await findUnknownDestinationsAsync(
      sprootDB,
      settings.destinationIds,
    );
    if (unknownDestinations != null) {
      return badRequest(request, response, [unknownDestinations]);
    }
    if (!(await automationService.updateNotificationActionAsync(notificationActionId, settings))) {
      return notFound(request, response, `Notification action with Id ${idParameter} not found.`);
    }
    const updated = (
      await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    return success(response, 200, toNotificationActionResponse(updated!));
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to update notification action", error);
  }
}

/**
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function deleteAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<string> | ErrorResponse> {
  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  let automationResponse: SuccessResponse<string> | ErrorResponse;

  if (
    (request.params["notificationActionId"] as string) == null ||
    isNaN(parseInt(request.params["notificationActionId"] as string))
  ) {
    automationResponse = {
      statusCode: 400,
      error: {
        name: "Bad Request",
        url: request.originalUrl,
        details: ["Invalid or missing notification action Id."],
      },
      ...response.locals["defaultProperties"],
    };
    return automationResponse;
  }

  try {
    const notificationActionId = parseInt((request.params["notificationActionId"] as string) ?? "");
    const notificationAction = (
      await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(
        notificationActionId,
      )
    )[0];
    if (notificationAction == null) {
      automationResponse = {
        statusCode: 404,
        error: {
          name: "Not Found",
          url: request.originalUrl,
          details: [
            `Notification action with Id ${request.params["notificationActionId"] as string} not found.`,
          ],
        },
        ...response.locals["defaultProperties"],
      };
      return automationResponse;
    }

    await automationService.deleteNotificationActionAsync(notificationActionId);
    automationResponse = {
      statusCode: 200,
      content: {
        data: "Notification action deleted successfully.",
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

/**
 * Possible statusCodes: 200, 401, 503
 */
export async function getActiveNotificationsAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<ActiveNotifications> | ErrorResponse> {
  const notificationActionManager = request.app.get(
    DI_KEYS.NotificationActionManager,
  ) as NotificationActionManager;
  let automationResponse: SuccessResponse<ActiveNotifications> | ErrorResponse;

  try {
    const activeNotifications = await notificationActionManager.getActiveNotificationsAsync();
    automationResponse = {
      statusCode: 200,
      content: {
        data: toActiveNotificationsResponse(activeNotifications),
      },
      ...response.locals["defaultProperties"],
    };
  } catch (error) {
    automationResponse = {
      statusCode: 503,
      error: {
        name: "Service Unavailable",
        url: request.originalUrl,
        details: [(error as Error).message],
      },
      ...response.locals["defaultProperties"],
    };
  }
  return automationResponse;
}

const PREVIEW_KINDS = Object.values(NotificationPreviewKind);

/**
 * Renders a subject and content against an automation's latest evaluation and the current
 * readings, without saving anything. With `notificationActionId`, times come from that action's
 * open episode; otherwise the episode starts now. It also lists the placeholders that refer to a
 * sensor, output or condition that no longer exists.
 *
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function renderAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationPreview> | ErrorResponse> {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const { settings, errors } = validateNotificationActionSettings(
    { subject: body["subject"], content: body["content"], resolveContent: body["resolveContent"] },
    false,
  );
  const automationId = body["automationId"];
  if (!Number.isInteger(automationId) || (automationId as number) < 1) {
    errors.push("Invalid or missing automation Id.");
  }
  const kind = body["kind"] ?? "triggered";
  if (!(PREVIEW_KINDS as readonly unknown[]).includes(kind)) {
    errors.push(`kind must be one of ${PREVIEW_KINDS.join(", ")}.`);
  }
  const actionId = body["notificationActionId"];
  if (actionId !== undefined && (!Number.isInteger(actionId) || (actionId as number) < 1)) {
    errors.push("notificationActionId must be a positive integer.");
  }
  if (errors.length > 0) {
    return badRequest(request, response, errors);
  }

  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const automationService = request.app.get(DI_KEYS.AutomationService) as AutomationService;
  const renderer = request.app.get(
    DI_KEYS.NotificationMessageRenderer,
  ) as NotificationMessageRenderer;
  const tracker = request.app.get(DI_KEYS.NotificationEpisodeTracker) as
    NotificationEpisodeTracker | undefined;
  try {
    const [automation] = await sprootDB.automations.getByIdAsync(automationId as number);
    if (automation == null) {
      return notFound(request, response, "Automation not found.");
    }
    if (actionId !== undefined) {
      const [action] =
        await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(
          actionId as number,
        );
      if (action == null) {
        return notFound(request, response, "Notification action not found.");
      }
      if (action.automationId !== automation.id) {
        return badRequest(request, response, [
          `Notification action ${action.id} belongs to a different automation.`,
        ]);
      }
    }
    const now = new Date();
    const evaluation = automationService.getLastEvaluation(automation.id) ?? {
      automationId: automation.id,
      automationName: automation.name,
      operator: automation.operator,
      conditions: { allOf: [], anyOf: [], oneOf: [] },
    };
    const open = actionId == null ? null : (tracker?.openEpisodeFor(actionId as number) ?? null);
    const conditionKeys = await getConditionKeysAsync(sprootDB, automation.id);
    const rendered = await renderer.renderAsync({
      kind: kind as NotificationPreviewKind,
      action: {
        id: (actionId as number | undefined) ?? 0,
        automationId: automation.id,
        subject: settings.subject!,
        content: settings.content!,
        resolveContent: settings.resolveContent ?? null,
        severity: "warning",
        notifyOnResolve: true,
        triggerDelaySeconds: 0,
        resolveDelaySeconds: 0,
        cooldownSeconds: 0,
        renotifySeconds: null,
        destinationIds: [],
      },
      episodeId: open?.id ?? null,
      episode: {
        triggeredAt: open?.triggeredAt ?? now,
        triggerConditions: open?.triggerConditions ?? evaluation.conditions,
        resolvedAt: kind === "resolved" ? now : null,
        resolveConditions: kind === "resolved" ? evaluation.conditions : null,
      },
      automation: { ...evaluation, automationName: automation.name },
      occurredAt: now,
    });
    return success(response, 200, {
      title: rendered.title,
      body: rendered.body,
      missingPlaceholders: renderer.findMissingReferences(
        [settings.subject!, settings.content!, settings.resolveContent ?? ""],
        conditionKeys,
      ),
    });
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to render notification preview", error);
  }
}

const CONDITION_KINDS = ["sensor", "output", "time", "weekday", "month", "dateRange"] as const;

/** An automation's conditions of every kind, as `kind:id`. */
async function getConditionKeysAsync(
  sprootDB: ISprootDB,
  automationId: number,
): Promise<Set<string>> {
  const lists = await Promise.all(
    CONDITION_KINDS.map(async (kind) =>
      (await sprootDB.automations.conditions[kind].getAsync(automationId)).map(
        (condition) => `${kind}:${condition.id}`,
      ),
    ),
  );
  return new Set(lists.flat());
}

/**
 * For each of an automation's notification actions, the placeholders in its templates that refer
 * to a sensor, output or condition that no longer exists.
 *
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getMissingPlaceholdersAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationMissingPlaceholders[]> | ErrorResponse> {
  const automationId = Number(String(request.query["automationId"] ?? ""));
  if (!Number.isInteger(automationId) || automationId < 1) {
    return badRequest(request, response, ["Invalid or missing automation Id."]);
  }

  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const renderer = request.app.get(
    DI_KEYS.NotificationMessageRenderer,
  ) as NotificationMessageRenderer;
  try {
    const [automation] = await sprootDB.automations.getByIdAsync(automationId);
    if (automation == null) {
      return notFound(request, response, "Automation not found.");
    }
    const [actions, conditionKeys] = await Promise.all([
      sprootDB.automations.actions.notification.getAsync(automationId),
      getConditionKeysAsync(sprootDB, automationId),
    ]);
    return success(
      response,
      200,
      actions.map((action) => ({
        notificationActionId: action.id,
        missingPlaceholders: renderer.findMissingReferences(
          [action.subject, action.content, action.resolveContent ?? ""],
          conditionKeys,
        ),
      })),
    );
  } catch (error) {
    return serviceUnavailable(
      request,
      response,
      "Failed to check notification placeholders",
      error,
    );
  }
}

/**
 * Lists the placeholders a template for one automation can use: the general ones, its sensor and
 * output conditions, and every sensor reading and output.
 *
 * Possible statusCodes: 200, 400, 401, 404, 503
 */
export async function getPlaceholdersAsync(
  request: Request,
  response: Response,
): Promise<SuccessResponse<NotificationPlaceholder[]> | ErrorResponse> {
  const automationId = Number(String(request.query["automationId"] ?? ""));
  if (!Number.isInteger(automationId) || automationId < 1) {
    return badRequest(request, response, ["Invalid or missing automation Id."]);
  }

  const sprootDB = request.app.get(DI_KEYS.SprootDB) as ISprootDB;
  const sensorList = request.app.get(DI_KEYS.SensorList) as SensorList;
  const outputList = request.app.get(DI_KEYS.OutputList) as OutputList;
  try {
    const [automation] = await sprootDB.automations.getByIdAsync(automationId);
    if (automation == null) {
      return notFound(request, response, "Automation not found.");
    }
    const [sensorConditions, outputConditions, temperatureUnit] = await Promise.all([
      sprootDB.automations.conditions.sensor.getAsync(automationId),
      sprootDB.automations.conditions.output.getAsync(automationId),
      sprootDB.settings.getAsync(SETTINGS.notifications.temperature_unit),
    ]);
    const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
    const data = buildPlaceholderCatalog({
      sensors: Object.values(sensorList.sensors)
        .map((sensor) => ({
          id: sensor.id,
          name: sensor.name,
          readingTypes: Object.keys(sensor.units) as ReadingType[],
        }))
        .sort(byName),
      outputs: Object.values(outputList.outputs)
        .map((output) => ({
          id: output.id,
          name: output.name,
          isPwm: output.isPwm,
          hasMeter: output.power !== null,
        }))
        .sort(byName),
      sensorConditions,
      outputConditions,
      temperatureUnit: temperatureUnit === "fahrenheit" ? "fahrenheit" : "celsius",
    });
    return success(response, 200, data);
  } catch (error) {
    return serviceUnavailable(request, response, "Failed to list notification placeholders", error);
  }
}
