import { ISprootDB } from "../../../../database/ISprootDB";
import { SuccessResponse, ErrorResponse } from "@sproot/common/api/v2/Responses";
import {
  AutomationActionsQuery,
  NotificationPlaceholdersQuery,
  ActiveNotifications,
  NotificationAction,
  NotificationActionCreate,
  NotificationActionUpdate,
  NotificationMissingPlaceholders,
  NotificationPlaceholder,
  NotificationPreview,
  NotificationPreviewInput,
} from "@sproot/common/api/v2/Schemas";
import { Request, Response } from "express";
import { AutomationService } from "../../../../automation/AutomationService";
import { NotificationActionManager } from "../../../../automation/notifications/NotificationActionManager";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { readQuery } from "../../shared/readQuery";
import { badRequest, notFound, serviceUnavailable, success } from "../../ResponseHelpers";
import type { NotificationActionConfiguration } from "../../../../database/repositories/automations/actions/INotificationActionsRepository";
import type { NotificationMessageRenderer } from "../../../../automation/notifications/NotificationMessageRenderer";
import type { NotificationEpisodeTracker } from "../../../../automation/notifications/NotificationEpisodeTracker";
import { buildPlaceholderCatalog } from "../../../../automation/notifications/PlaceholderCatalog";
import type { SensorList } from "../../../../sensors/list/SensorList";
import type { OutputList } from "../../../../outputs/list/OutputList";
import { toActiveNotificationsResponse } from "../toActiveNotificationsResponse";
import { toNotificationActionResponse } from "../toNotificationActionResponse";
import { SETTINGS } from "../../../../database/settings/SettingsSchema";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

const SETTING_KEYS = [
  "subject",
  "content",
  "resolveContent",
  "severity",
  "notifyOnResolve",
  "triggerDelaySeconds",
  "resolveDelaySeconds",
  "cooldownSeconds",
  "renotifySeconds",
  "destinationIds",
] as const satisfies (keyof NotificationActionConfiguration)[];

/** The configuration that `body` has, without its other fields. Each destination is kept once. */
function configurationOf(body: NotificationActionUpdate): Partial<NotificationActionConfiguration> {
  const configuration: Partial<NotificationActionConfiguration> = Object.fromEntries(
    SETTING_KEYS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
  );
  if (configuration.destinationIds !== undefined) {
    configuration.destinationIds = [...new Set(configuration.destinationIds)].sort((a, b) => a - b);
  }
  return configuration;
}

/** What is wrong with templates that have no text. The API spec allows one of only spaces. */
function blankTemplateErrors({
  subject,
  content,
  resolveContent,
}: Pick<NotificationActionUpdate, "subject" | "content" | "resolveContent">): string[] {
  return [
    subject?.trim() === "" ? "Subject is required." : null,
    content?.trim() === "" ? "Content is required." : null,
    resolveContent?.trim() === "" ? "Resolve message must be null or text." : null,
  ].filter((error) => error !== null);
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
    const { automationId } = readQuery<AutomationActionsQuery>(request);
    if (automationId !== undefined) {
      const notifications = await sprootDB.automations.actions.notification.getAsync(automationId);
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

  try {
    const notificationActionId = Number(request.params["notificationActionId"]);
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
            `Notification action with Id ${request.params["notificationActionId"]} not found.`,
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

  const body: NotificationActionCreate = request.body;
  const { automationId, subject, content } = body;
  const errors = blankTemplateErrors(body);
  if (errors.length > 0) {
    return badRequest(request, response, errors);
  }
  const configuration = configurationOf(body);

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
      configuration.destinationIds,
    );
    if (unknownDestinations != null) {
      return badRequest(request, response, [unknownDestinations]);
    }

    const notificationActionId = await automationService.addNotificationActionAsync(automationId, {
      ...configuration,
      subject,
      content,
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
  const notificationActionId = Number(request.params["notificationActionId"]);
  const body: NotificationActionUpdate = request.body;
  const errors = blankTemplateErrors(body);
  if (errors.length > 0) {
    return badRequest(request, response, errors);
  }
  const configuration = configurationOf(body);

  try {
    const unknownDestinations = await findUnknownDestinationsAsync(
      sprootDB,
      configuration.destinationIds,
    );
    if (unknownDestinations != null) {
      return badRequest(request, response, [unknownDestinations]);
    }
    if (
      !(await automationService.updateNotificationActionAsync(notificationActionId, configuration))
    ) {
      return notFound(
        request,
        response,
        `Notification action with Id ${notificationActionId} not found.`,
      );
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

  try {
    const notificationActionId = Number(request.params["notificationActionId"]);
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
            `Notification action with Id ${request.params["notificationActionId"]} not found.`,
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
  const body: NotificationPreviewInput = request.body;
  const {
    automationId,
    notificationActionId: actionId,
    subject,
    content,
    kind = "triggered",
  } = body;
  const resolveContent = body.resolveContent ?? null;
  const errors = blankTemplateErrors(body);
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
    const [automation] = await sprootDB.automations.getByIdAsync(automationId);
    if (automation == null) {
      return notFound(request, response, "Automation not found.");
    }
    if (actionId !== undefined) {
      const [action] =
        await sprootDB.automations.actions.notification.getNotificationActionByIdAsync(actionId);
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
    const open = actionId == null ? null : (tracker?.openEpisodeFor(actionId) ?? null);
    const conditionKeys = await getConditionKeysAsync(sprootDB, automation.id);
    const rendered = await renderer.renderAsync({
      kind,
      action: {
        id: actionId ?? 0,
        automationId: automation.id,
        subject,
        content,
        resolveContent,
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
        [subject, content, resolveContent ?? ""],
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
  const { automationId } = readQuery<NotificationPlaceholdersQuery>(request);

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
  const { automationId } = readQuery<NotificationPlaceholdersQuery>(request);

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
