import { Code, Group, Stack, Text } from "@mantine/core";
import type { ConditionOperator } from "@sproot/common/automation/ConditionTypes";
import type { SDBTimeCondition } from "@sproot/common/database/SDBTimeCondition";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import { convertCelsiusToFahrenheit } from "@sproot/common/utility/DisplayFormats";
import type { getConditionsAsync } from "../../../requests/automations";
import {
  MONTHS,
  namesInBitmask,
  OPERATOR_OPTIONS,
  usesFahrenheit,
  WEEKDAYS,
} from "./conditionOptions";
import {
  describeAnchor,
  describeDateRange,
  describeEventTimes,
  describeRepeat,
  describeTimeWindow,
  joinWithOr,
} from "./conditionText";
import type { SolarLunarTimesMap } from "../../common/useSolarLunarTimes";

export type ConditionsByType = Awaited<ReturnType<typeof getConditionsAsync>>;
export type ConditionType = keyof ConditionsByType;

/** A condition along with which type it is. */
export type TypedCondition = {
  [Type in ConditionType]: {
    type: Type;
    condition: ConditionsByType[Type]["allOf"][number];
  };
}[ConditionType];

interface ConditionRowProps {
  typedCondition: TypedCondition;
  solarLunarTimes: SolarLunarTimesMap | null;
}

/** Describes one condition in words. */
export default function ConditionRow({
  typedCondition: { type, condition },
  solarLunarTimes,
}: ConditionRowProps) {
  switch (type) {
    case "sensor": {
      const inFahrenheit =
        condition.readingType === ReadingType.temperature && usesFahrenheit();
      const value = inFahrenheit
        ? convertCelsiusToFahrenheit(condition.comparisonValue)
        : condition.comparisonValue;
      return (
        <ComparisonRow
          name={condition.sensorName}
          operator={condition.operator}
          target={`${value}${inFahrenheit ? "°F" : Units[condition.readingType]}`}
          holdMinutes={condition.comparisonLookback}
        />
      );
    }
    case "output": {
      const isPower = condition.metric === "watts";
      return (
        <ComparisonRow
          name={
            isPower ? `${condition.outputName} power` : condition.outputName
          }
          operator={condition.operator}
          target={`${condition.comparisonValue}${isPower ? " W" : "%"}`}
          holdMinutes={condition.comparisonLookback}
        />
      );
    }
    case "time":
      return (
        <TimeRow condition={condition} solarLunarTimes={solarLunarTimes} />
      );
    case "weekday": {
      const days = namesInBitmask(WEEKDAYS, condition.weekdays);
      return <Text ta="left">Day is {joinWithOr(days)}</Text>;
    }
    case "month": {
      const months = namesInBitmask(MONTHS, condition.months);
      return <Text ta="left">Month is {joinWithOr(months)}</Text>;
    }
    case "dateRange":
      return <Text ta="left">{describeDateRange(condition)}</Text>;
  }
}

function ComparisonRow({
  name,
  operator,
  target,
  holdMinutes,
}: {
  name: string;
  operator: ConditionOperator;
  target: string;
  holdMinutes: number | null;
}) {
  return (
    <Stack gap={4}>
      <Text fw={500} ta="left">
        {name}
      </Text>
      <Group gap="xs">
        <Text size="sm">is</Text>
        <Code mx="-10px" fw={700}>
          {OPERATOR_OPTIONS.find(({ value }) => value === operator)?.symbol}
        </Code>
        <Text size="sm">{target}</Text>
      </Group>
      {holdMinutes != null ? (
        <Text size="sm" c="dimmed" ta="left">
          Held for {holdMinutes} {holdMinutes === 1 ? "minute" : "minutes"}
        </Text>
      ) : null}
    </Stack>
  );
}

function TimeRow({
  condition,
  solarLunarTimes,
}: {
  condition: SDBTimeCondition;
  solarLunarTimes: SolarLunarTimesMap | null;
}) {
  const details = [
    describeEventTimes(condition, solarLunarTimes),
    describeRepeat(condition),
    describeAnchor(condition, solarLunarTimes),
  ].filter((detail) => detail !== null);

  return (
    <div>
      <Text ta="left">{describeTimeWindow(condition)}</Text>
      {details.map((detail) => (
        <Text key={detail} ta="left" size="sm" c="dimmed">
          ↳ {detail}
        </Text>
      ))}
    </div>
  );
}
