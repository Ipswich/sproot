import { NotificationPlaceholderGroup } from "@sproot/common/notifications/NotificationPlaceholder";
import { OutputConditionConfiguration } from "../conditions/OutputConditionConfiguration";
import { SensorConditionConfiguration } from "../conditions/SensorConditionConfiguration";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import type { TemperatureUnit } from "../../database/settings/SettingsSchema";
import {
  describeOnOffCondition,
  formatReading,
  formatWatts,
  OPERATOR_TEXT,
} from "./TemplateRenderer";

/** One placeholder a notification template can use, with a label for pickers. */
export interface INotificationPlaceholder {
  placeholder: string;
  label: string;
  group: NotificationPlaceholderGroup;
  description: string;
}

export interface PlaceholderCatalogInput {
  sensors: { id: number; name: string; readingTypes: ReadingType[] }[];
  outputs: { id: number; name: string; isPwm: boolean; hasMeter: boolean }[];
  sensorConditions: SensorConditionConfiguration[];
  outputConditions: OutputConditionConfiguration[];
  temperatureUnit: TemperatureUnit;
}

const GENERAL: INotificationPlaceholder[] = [
  {
    placeholder: "{{automation.name}}",
    label: "Automation name",
    group: "message",
    description: "The name of the automation.",
  },
  {
    placeholder: "{{state}}",
    label: "State",
    group: "message",
    description: "triggered, still active, resolved, data unavailable or data restored.",
  },
  {
    placeholder: "{{now}}",
    label: "Time of the event",
    group: "message",
    description: "When this message was decided, in local time.",
  },
  {
    placeholder: "{{conditions}}",
    label: "All condition summaries",
    group: "conditions",
    description: "One line per sensor and output condition, with its current value and threshold.",
  },
  {
    placeholder: "{{trigger.time}}",
    label: "Triggered at",
    group: "episode",
    description: "When the conditions began to hold.",
  },
  {
    placeholder: "{{resolve.time}}",
    label: "Resolved at",
    group: "episode",
    description: "When the conditions stopped holding. Empty until then.",
  },
  {
    placeholder: "{{duration}}",
    label: "Duration",
    group: "episode",
    description: 'How long the conditions have held, or held, such as "8h21m".',
  },
  {
    placeholder: "{{trigger.conditions}}",
    label: "All condition summaries when triggered",
    group: "trigger",
    description: "The condition summaries as they were when the conditions began to hold.",
  },
  {
    placeholder: "{{resolve.conditions}}",
    label: "All condition summaries when resolved",
    group: "resolve",
    description:
      "The condition summaries as they were when the conditions stopped holding. Empty until then.",
  },
];

/** The placeholders a template for one automation can use, in picker order. */
export function buildPlaceholderCatalog(
  input: PlaceholderCatalogInput,
): INotificationPlaceholder[] {
  const onOffOutputIds = new Set(
    input.outputs.filter((output) => !output.isPwm).map((output) => output.id),
  );
  const isOnOff = (outputId: number) => onOffOutputIds.has(outputId);
  const conditions = [
    ...input.sensorConditions.map((condition) => ({
      reference: `condition:sensor:${condition.id}`,
      label: `${condition.sensorName} ${condition.readingType} ${OPERATOR_TEXT[condition.operator]} ${formatReading(condition.comparisonValue, condition.readingType, input.temperatureUnit)}`,
    })),
    ...input.outputConditions.map((condition) => ({
      reference: `condition:output:${condition.id}`,
      label: `${condition.outputName} ${describeOutputCondition(condition, isOnOff(condition.outputId))}`,
    })),
  ];

  return [
    ...GENERAL,
    ...conditions.flatMap(({ reference, label }) => [
      {
        placeholder: `{{${reference}.summary}}`,
        label: `${label}: summary`,
        group: "conditions" as const,
        description: "The value compared and the threshold, in one line.",
      },
      {
        placeholder: `{{${reference}.value}}`,
        label: `${label}: value`,
        group: "conditions" as const,
        description: "The value the condition compared.",
      },
      {
        placeholder: `{{${reference}.threshold}}`,
        label: `${label}: threshold`,
        group: "conditions" as const,
        description: "The value it is compared against.",
      },
      {
        placeholder: `{{trigger.${reference}.value}}`,
        label: `${label}: value when triggered`,
        group: "trigger" as const,
        description: "The value the condition compared when the conditions began to hold.",
      },
      {
        placeholder: `{{resolve.${reference}.value}}`,
        label: `${label}: value when resolved`,
        group: "resolve" as const,
        description:
          "The value the condition compared when the conditions stopped holding. Empty until then.",
      },
    ]),
    ...input.sensors.flatMap((sensor) =>
      sensor.readingTypes.map((readingType) => ({
        placeholder: `{{sensor:${sensor.id}.${readingType}}}`,
        label: `${sensor.name} ${readingType}`,
        group: "sensors" as const,
        description: "The latest reading, with units.",
      })),
    ),
    ...input.outputs.flatMap((output) => [
      {
        placeholder: `{{output:${output.id}}}`,
        label: output.name,
        group: "outputs" as const,
        description: "The current value: a percentage, or on and off.",
      },
      ...(output.hasMeter
        ? [
            {
              placeholder: `{{output:${output.id}.watts}}`,
              label: `${output.name} power`,
              group: "outputs" as const,
              description: "The latest power reading, with units.",
            },
          ]
        : []),
    ]),
  ];
}

function describeOutputCondition(
  { metric, operator, comparisonValue }: OutputConditionConfiguration,
  isOnOff: boolean,
): string {
  if (metric === "watts") {
    return `power ${OPERATOR_TEXT[operator]} ${formatWatts(comparisonValue)}`;
  }
  return isOnOff
    ? describeOnOffCondition(operator, comparisonValue)
    : `${OPERATOR_TEXT[operator]} ${comparisonValue}%`;
}
