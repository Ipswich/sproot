import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import type { SensorList } from "../../sensors/list/SensorList";
import type { WattsReading } from "../../outputs/base/PowerReadings";
import type { OutputList } from "../../outputs/list/OutputList";
import { MISSING_READING_MILLISECONDS } from "@sproot/common/sensors/MissingReading";
import type { TemperatureUnit } from "../../database/settings/SettingsSchema";
import { NotificationMessage } from "./NotificationSink";
import {
  findMissingReferences,
  hasPlaceholders,
  renderTemplate,
  TemplateContext,
  TemplateLookup,
} from "./TemplateRenderer";

export interface RenderedNotification {
  title: string;
  body: string;
  /** The Apprise message type. Destinations are chosen by the action's severity instead. */
  severity: NotificationSeverity;
}

const TITLE_PREFIX: Record<NotificationMessage["kind"], string> = {
  triggered: "",
  renotify: "Still active: ",
  resolved: "Resolved: ",
  data_unavailable: "Data unavailable: ",
  data_restored: "Data restored: ",
};

export const DEFAULT_RESOLVE_CONTENT =
  "Resolved at {{resolve.time}}, after {{duration}}.\n{{conditions}}";
const DATA_UNAVAILABLE_CONTENT =
  "Sproot has no current data for {{automation.name}}, so it cannot tell whether this notification's conditions are met.\n{{conditions}}";
const DATA_RESTORED_CONTENT = "Data for {{automation.name}} is available again.\n{{conditions}}";

/** Reads current sensor readings and output values from the running lists. */
export function createTemplateLookup(
  sensorList: SensorList,
  outputList: OutputList,
): TemplateLookup {
  return {
    sensor(id) {
      const sensor = sensorList.sensors[id];
      return sensor == null ? undefined : { name: sensor.name, readings: sensor.lastReading };
    },
    output(id) {
      const output = outputList.outputs[id];
      return output == null
        ? undefined
        : {
            name: output.name,
            isPwm: output.isPwm,
            value: output.value,
            watts: recentWatts(output.latestWatts),
          };
    },
  };
}

function recentWatts(reading: WattsReading | null): number | null {
  return reading && Date.now() - reading.readAt.getTime() <= MISSING_READING_MILLISECONDS
    ? reading.watts
    : null;
}

/**
 * The body template for a message. A trigger or reminder uses the action's content, followed by
 * the condition summaries when the content has no placeholders of its own.
 */
function bodyTemplate(message: NotificationMessage): string {
  const { action } = message;
  switch (message.kind) {
    case "triggered":
    case "renotify":
      return hasPlaceholders(action.content) ? action.content : `${action.content}\n{{conditions}}`;
    case "resolved":
      return action.resolveContent ?? DEFAULT_RESOLVE_CONTENT;
    case "data_unavailable":
      return DATA_UNAVAILABLE_CONTENT;
    case "data_restored":
      return DATA_RESTORED_CONTENT;
  }
}

/** Builds a message's title and body from its action's templates and the current readings. */
export class NotificationMessageRenderer {
  readonly #lookup: TemplateLookup;
  readonly #getTemperatureUnitAsync: () => Promise<TemperatureUnit>;
  readonly #timeZone: string | undefined;

  constructor(
    lookup: TemplateLookup,
    getTemperatureUnitAsync: () => Promise<TemperatureUnit>,
    timeZone?: string,
  ) {
    this.#lookup = lookup;
    this.#getTemperatureUnitAsync = getTemperatureUnitAsync;
    this.#timeZone = timeZone;
  }

  /**
   * The placeholders in `templates` that refer to a missing sensor, output or condition, given the
   * automation's conditions as `kind:id`.
   */
  findMissingReferences(templates: readonly string[], conditions: ReadonlySet<string>): string[] {
    return findMissingReferences(templates, { lookup: this.#lookup, conditions });
  }

  async renderAsync(message: NotificationMessage): Promise<RenderedNotification> {
    const { action, kind } = message;
    const context: TemplateContext = {
      kind,
      automationName: message.automation.automationName,
      conditions: message.automation.conditions,
      occurredAt: message.occurredAt,
      episode: message.episode,
      lookup: this.#lookup,
      temperatureUnit: await this.#getTemperatureUnitAsync(),
      ...(this.#timeZone == null ? {} : { timeZone: this.#timeZone }),
    };
    const severity: NotificationSeverity =
      kind === "resolved" || kind === "data_restored"
        ? "success"
        : kind === "data_unavailable"
          ? "warning"
          : action.severity;
    return {
      title: `${TITLE_PREFIX[kind]}${renderTemplate(action.subject, context)}`.trim(),
      body: renderTemplate(bodyTemplate(message), context).trim(),
      severity,
    };
  }
}
