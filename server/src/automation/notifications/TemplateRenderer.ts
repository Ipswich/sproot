import {
  IConditionEvaluation,
  IConditionEvaluations,
} from "@sproot/common/automation/IAutomationEventPayload";
import { ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import {
  convertCelsiusToFahrenheit,
  formatNumberForDisplay,
} from "@sproot/common/utility/DisplayFormats";
import type { TemperatureUnit } from "../../database/settings/SettingsSchema";
import { evaluateNumber } from "../conditions/ConditionUtils";
import { NotificationMessageKind } from "./NotificationStateMachine";

export interface TemplateSensor {
  name: string;
  /** The latest reading of each type, as stored. */
  readings: Partial<Record<ReadingType, string | undefined>>;
}

export interface TemplateOutput {
  name: string;
  isPwm: boolean;
  /** 0 to 100. */
  value: number;
  /** Null without a recent power reading. */
  watts: number | null;
}

/** Current sensors and outputs by id. */
export interface TemplateLookup {
  sensor(id: number): TemplateSensor | undefined;
  output(id: number): TemplateOutput | undefined;
}

export interface TemplateContext {
  kind: NotificationMessageKind;
  automationName: string;
  conditions: IConditionEvaluations;
  occurredAt: Date;
  episode: {
    triggeredAt: Date;
    triggerConditions: IConditionEvaluations;
    resolvedAt: Date | null;
    resolveConditions: IConditionEvaluations | null;
  } | null;
  lookup: TemplateLookup;
  temperatureUnit: TemperatureUnit;
  /** An IANA zone; the process's zone when omitted. */
  timeZone?: string;
}

const STATE_TEXT: Record<NotificationMessageKind, string> = {
  triggered: "triggered",
  renotify: "still active",
  resolved: "resolved",
  data_unavailable: "data unavailable",
  data_restored: "data restored",
};

export const OPERATOR_TEXT: Record<ConditionOperator, string> = {
  less: "below",
  lessOrEqual: "at most",
  greater: "above",
  greaterOrEqual: "at least",
  equal: "equal to",
  notEqual: "not",
};

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;
const CONDITION_REFERENCE =
  /^condition:(sensor|output|time|weekday|month|dateRange):(\d+)\.(value|threshold|summary)$/;
const SENSOR_REFERENCE = /^sensor:(\d+)\.([a-zA-Z]+)$/;
const OUTPUT_REFERENCE = /^output:(\d+)(\.watts)?$/;
const SNAPSHOTS = ["trigger", "resolve"] as const;
type ConditionField = "value" | "threshold" | "summary";

const READING_TYPES: ReadonlySet<string> = new Set(Object.values(ReadingType));

function isReadingType(value: string): value is ReadingType {
  return READING_TYPES.has(value);
}

/**
 * Splits a `trigger.` or `resolve.` prefix, which reads conditions as they were at that moment,
 * from a placeholder name.
 */
function splitSnapshot(name: string): {
  snapshot: (typeof SNAPSHOTS)[number] | null;
  reference: string;
} {
  const snapshot = SNAPSHOTS.find((prefix) => name.startsWith(`${prefix}.`)) ?? null;
  return { snapshot, reference: snapshot == null ? name : name.slice(snapshot.length + 1) };
}

function snapshotConditions(
  snapshot: (typeof SNAPSHOTS)[number],
  context: TemplateContext,
): IConditionEvaluations | null {
  return snapshot === "trigger"
    ? (context.episode?.triggerConditions ?? null)
    : (context.episode?.resolveConditions ?? null);
}

/** Whether `template` contains anything that looks like a placeholder. */
export function hasPlaceholders(template: string): boolean {
  return new RegExp(PLACEHOLDER.source).test(template);
}

/**
 * Replaces the placeholders in a plain text template. A reference to a sensor, output or
 * condition that does not exist renders as a visible `[missing ...]` note, and anything else
 * that is not a known placeholder is left as written.
 */
export function renderTemplate(template: string, context: TemplateContext): string {
  return template.replace(PLACEHOLDER, (whole, name: string) => {
    return resolvePlaceholder(name, context) ?? whole;
  });
}

/** The sensors and outputs that exist, and the automation's conditions as `kind:id`. */
export interface ExistingReferences {
  lookup: TemplateLookup;
  conditions: ReadonlySet<string>;
}

/**
 * The placeholders in `templates` that refer to a sensor, output or condition that does not
 * exist, each once and as written.
 */
export function findMissingReferences(
  templates: readonly string[],
  existing: ExistingReferences,
): string[] {
  const missing = new Set<string>();
  for (const template of templates) {
    for (const [whole, name] of template.matchAll(PLACEHOLDER)) {
      if (refersToMissing(name!, existing)) {
        missing.add(whole);
      }
    }
  }
  return [...missing];
}

function refersToMissing(name: string, existing: ExistingReferences): boolean {
  const { snapshot, reference } = splitSnapshot(name);
  const condition = CONDITION_REFERENCE.exec(reference);
  if (condition != null) {
    return !existing.conditions.has(`${condition[1]}:${condition[2]}`);
  }
  if (snapshot != null) {
    return false;
  }
  const sensor = SENSOR_REFERENCE.exec(name);
  if (sensor != null) {
    return isReadingType(sensor[2]!) && existing.lookup.sensor(Number(sensor[1])) == null;
  }
  const output = OUTPUT_REFERENCE.exec(name);
  return output != null && existing.lookup.output(Number(output[1])) == null;
}

function resolvePlaceholder(name: string, context: TemplateContext): string | null {
  switch (name) {
    case "automation.name":
      return context.automationName;
    case "state":
      return STATE_TEXT[context.kind];
    case "now":
      return formatTime(context.occurredAt, context.timeZone);
    case "trigger.time":
      return context.episode == null
        ? ""
        : formatTime(context.episode.triggeredAt, context.timeZone);
    case "resolve.time":
      return context.episode?.resolvedAt == null
        ? ""
        : formatTime(context.episode.resolvedAt, context.timeZone);
    case "duration":
      return context.episode == null
        ? ""
        : formatDuration(
            (context.episode.resolvedAt ?? context.occurredAt).getTime() -
              context.episode.triggeredAt.getTime(),
          );
    case "conditions":
      return summarizeAll(context.conditions, context);
    case "trigger.conditions":
    case "resolve.conditions": {
      const conditions = snapshotConditions(splitSnapshot(name).snapshot!, context);
      return conditions == null ? "" : summarizeAll(conditions, context);
    }
  }

  const { snapshot, reference } = splitSnapshot(name);
  const condition = CONDITION_REFERENCE.exec(reference);
  if (condition != null) {
    const conditions =
      snapshot == null ? context.conditions : snapshotConditions(snapshot, context);
    if (conditions == null) {
      return "";
    }
    const [, kind, id, field] = condition;
    const evaluation = findCondition(conditions, kind!, Number(id));
    if (evaluation == null) {
      return `[missing condition ${kind}:${id}]`;
    }
    return conditionField(evaluation, field as ConditionField, context);
  }
  if (snapshot != null) {
    return null;
  }

  const sensor = SENSOR_REFERENCE.exec(name);
  if (sensor != null) {
    const [, id, readingType] = sensor;
    if (!isReadingType(readingType!)) {
      return null;
    }
    const found = context.lookup.sensor(Number(id));
    if (found == null) {
      return `[missing sensor ${id}]`;
    }
    const reading = found.readings[readingType];
    return reading == null
      ? "no reading"
      : formatReading(parseFloat(reading), readingType, context.temperatureUnit);
  }

  const output = OUTPUT_REFERENCE.exec(name);
  if (output != null) {
    const found = context.lookup.output(Number(output[1]));
    if (found == null) {
      return `[missing output ${output[1]}]`;
    }
    if (output[2] != null) {
      return found.watts == null ? "no reading" : formatWatts(found.watts);
    }
    return formatOutput(found.value, found.isPwm);
  }

  return null;
}

function findCondition(
  conditions: IConditionEvaluations,
  kind: string,
  id: number,
): IConditionEvaluation | undefined {
  return [...conditions.allOf, ...conditions.anyOf, ...conditions.oneOf].find(
    (evaluation) => evaluation.condition.kind === kind && evaluation.condition.id === id,
  );
}

function conditionField(
  evaluation: IConditionEvaluation,
  field: ConditionField,
  context: TemplateContext,
): string {
  const { condition } = evaluation;
  if (field === "summary") {
    return summarize(evaluation, context);
  }
  if (condition.kind === "sensor") {
    const value = field === "value" ? evaluation.observedValue : condition.comparisonValue;
    return value == null
      ? "no reading"
      : formatReading(value, condition.readingType, context.temperatureUnit);
  }
  if (condition.kind === "output" && condition.metric === "watts") {
    const value = field === "value" ? evaluation.observedValue : condition.comparisonValue;
    return value == null ? "no reading" : formatWatts(value);
  }
  if (condition.kind === "output") {
    const isPwm = context.lookup.output(condition.outputId)?.isPwm ?? true;
    if (field === "threshold" && !isPwm) {
      return describeOnOffCondition(condition.operator, condition.comparisonValue);
    }
    const value = field === "value" ? evaluation.observedValue : condition.comparisonValue;
    return value == null ? "no value" : formatOutput(value, isPwm);
  }
  return field === "value" ? (evaluation.result ? "met" : "not met") : "";
}

/** One line per sensor and output condition; schedule conditions are left out. */
function summarizeAll(conditions: IConditionEvaluations, context: TemplateContext): string {
  return [...conditions.allOf, ...conditions.anyOf, ...conditions.oneOf]
    .filter(
      (evaluation) =>
        evaluation.condition.kind === "sensor" || evaluation.condition.kind === "output",
    )
    .map((evaluation) => summarize(evaluation, context))
    .join("\n");
}

function summarize(evaluation: IConditionEvaluation, context: TemplateContext): string {
  const { condition } = evaluation;
  if (condition.kind === "sensor") {
    const name =
      context.lookup.sensor(condition.sensorId)?.name ?? `[missing sensor ${condition.sensorId}]`;
    const observed =
      evaluation.observedValue == null
        ? "has no reading"
        : `is ${formatReading(evaluation.observedValue, condition.readingType, context.temperatureUnit)}`;
    const threshold = formatReading(
      condition.comparisonValue,
      condition.readingType,
      context.temperatureUnit,
    );
    return `${name} ${condition.readingType} ${observed} (${OPERATOR_TEXT[condition.operator]} ${threshold})`;
  }
  if (condition.kind === "output") {
    const output = context.lookup.output(condition.outputId);
    const name = output?.name ?? `[missing output ${condition.outputId}]`;
    if (condition.metric === "watts") {
      const observed =
        evaluation.observedValue == null
          ? "has no reading"
          : `is ${formatWatts(evaluation.observedValue)}`;
      return `${name} power ${observed} (${OPERATOR_TEXT[condition.operator]} ${formatWatts(condition.comparisonValue)})`;
    }
    const isPwm = output?.isPwm ?? true;
    const observed =
      evaluation.observedValue == null
        ? "has no value"
        : `is ${formatOutput(evaluation.observedValue, isPwm)}`;
    const threshold = isPwm
      ? `${OPERATOR_TEXT[condition.operator]} ${formatOutput(condition.comparisonValue, true)}`
      : onOffConditionNote(condition.operator, condition.comparisonValue);
    return `${name} ${observed} (${threshold})`;
  }
  const label = condition.kind === "dateRange" ? "date range" : condition.kind;
  return `${label} condition ${evaluation.result ? "met" : "not met"}`;
}

export function formatReading(
  value: number,
  readingType: ReadingType,
  temperatureUnit: TemperatureUnit,
): string {
  if (readingType === ReadingType.temperature && temperatureUnit === "fahrenheit") {
    return `${formatNumberForDisplay(convertCelsiusToFahrenheit(value) ?? value)}°F`;
  }
  return `${formatNumberForDisplay(value)}${Units[readingType]}`;
}

/**
 * What a condition on an on/off output asks for: "on" or "off", or "always met" or "never met"
 * when both states or neither satisfy it. On/off outputs hold 100 when on and 0 when off.
 */
export function describeOnOffCondition(
  operator: ConditionOperator,
  comparisonValue: number,
): string {
  const states = (["on", "off"] as const).filter((state) =>
    evaluateNumber(state === "on" ? 100 : 0, operator, comparisonValue),
  );
  if (states.length === 2) return "always met";
  return states[0] ?? "never met";
}

function onOffConditionNote(operator: ConditionOperator, comparisonValue: number): string {
  const wanted = describeOnOffCondition(operator, comparisonValue);
  return wanted === "on" || wanted === "off" ? `met when ${wanted}` : wanted;
}

export function formatWatts(watts: number): string {
  return `${formatNumberForDisplay(watts)} W`;
}

function formatOutput(value: number, isPwm: boolean): string {
  if (!isPwm) {
    return value > 0 ? "on" : "off";
  }
  return `${formatNumberForDisplay(value)}%`;
}

/** Local time with the zone, such as "Dec 19, 11:32 PM PST". */
export function formatTime(time: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    ...(timeZone == null ? {} : { timeZone }),
  }).format(time);
}

/** The largest two units, such as "8h21m"; under a minute in seconds. */
export function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(Math.floor(milliseconds / 1000), 0);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) {
    return `${days}d${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${totalSeconds}s`;
}
