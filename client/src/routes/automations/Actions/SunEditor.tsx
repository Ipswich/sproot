import { Button, Group, NumberInput, Select, Stack, Text } from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import type { FullSun } from "@sproot/common/automation/SunStrength";
import { useMemo } from "react";
import { useCoordinates, useEventTimes } from "../../common/useSolarLunarTimes";
import {
  daysInMonth,
  formatOrdinal,
  MONTHS,
} from "../Conditions/conditionOptions";
import CurvePreview from "./CurvePreview";
import {
  describeLatitude,
  isRangeValid,
  isVariationValid,
  sunErrors,
  toMonthAndDay,
  toRange,
  toSun,
  toVariation,
  type RangeValues,
  type SunValues,
  type VariationValues,
} from "./outputLevelForm";
import RangeFields from "./RangeFields";
import VariationFields from "./VariationFields";

const LATITUDE_PRESETS = [
  { label: "Equator", latitude: 0 },
  { label: "Tropics", latitude: 15 },
  { label: "Temperate", latitude: 45 },
];
const FULL_SUN_OPTIONS: { value: FullSun; label: string }[] = [
  { value: "year", label: "The highest sun of the year" },
  { value: "day", label: "The highest sun of the day" },
  { value: "overhead", label: "A sun straight overhead" },
];
const MONTH_OPTIONS = MONTHS.map((label, index) => ({
  value: String(index + 1),
  label,
}));
const DEFAULT_DATE = "06-21";
const DEFAULT_NOON = "12:00";

const HALF_ROW = { flex: "1 1 200px" };

interface SunEditorProps {
  sun: SunValues;
  onChange: (sun: SunValues) => void;
  range: RangeValues;
  onRangeChange: (range: RangeValues) => void;
  variation: VariationValues;
  onVariationChange: (variation: VariationValues) => void;
  isPwm: boolean;
  timeoutSeconds: number;
}

/** Edits a curve that follows the sun: where, at what time of year, and around which noon. */
export default function SunEditor({
  sun,
  onChange,
  range,
  onRangeChange,
  variation,
  onVariationChange,
  isPwm,
  timeoutSeconds,
}: SunEditorProps) {
  const coordinates = useCoordinates();
  const eventTimes = useEventTimes();
  const curve = useMemo(() => toSun(sun), [sun]);
  const outputRange = useMemo(() => toRange(range, isPwm), [range, isPwm]);
  const outputVariation = useMemo(() => toVariation(variation), [variation]);
  const errors = sunErrors(sun);
  const update = (changes: Partial<SunValues>) =>
    onChange({ ...sun, ...changes });
  const [month, day] = (sun.date ?? DEFAULT_DATE).split("-").map(Number) as [
    number,
    number,
  ];

  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          Sun of
        </Text>
        {[
          ...(coordinates
            ? [{ label: "Your location", latitude: coordinates.latitude }]
            : []),
          ...LATITUDE_PRESETS,
        ].map(({ label, latitude }) => (
          <Button
            key={label}
            size="compact-sm"
            variant="light"
            onClick={() => update({ latitude })}
          >
            {label}
          </Button>
        ))}
      </Group>

      {curve && isRangeValid(range) && isVariationValid(variation) ? (
        <CurvePreview
          curve={curve}
          curveLabel="Sun"
          variation={outputVariation}
          range={outputRange}
          isPwm={isPwm}
          timeoutSeconds={timeoutSeconds}
          eventTimes={eventTimes}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Complete the fields below to see the curve.
        </Text>
      )}
      {sun.noon == null && coordinates == null ? (
        <Text size="sm" c="orange">
          The location is not set, so the real solar noon is unknown and the
          curve is at 0%.
        </Text>
      ) : null}

      <Group gap="xs" align="flex-start">
        <NumberInput
          label="Latitude"
          description={
            errors.latitude
              ? "South is negative."
              : `${describeLatitude(Number(sun.latitude))}. South is negative.`
          }
          style={HALF_ROW}
          min={-90}
          max={90}
          clampBehavior="strict"
          decimalScale={4}
          suffix="°"
          value={sun.latitude}
          onChange={(latitude) => update({ latitude })}
          error={errors.latitude}
        />
        <Select
          label="100% is"
          description="How strong the sun counts as full."
          style={HALF_ROW}
          allowDeselect={false}
          data={FULL_SUN_OPTIONS}
          value={sun.fullSun}
          onChange={(fullSun) => update({ fullSun: fullSun as FullSun })}
        />
      </Group>

      <Group gap="xs" align="flex-start">
        <Select
          label="Time of year"
          style={HALF_ROW}
          allowDeselect={false}
          data={[
            { value: "calendar", label: "Follows the calendar" },
            { value: "fixed", label: "Always the same date" },
          ]}
          value={sun.date == null ? "calendar" : "fixed"}
          onChange={(mode) =>
            update({ date: mode === "fixed" ? DEFAULT_DATE : null })
          }
        />
        {sun.date == null ? null : (
          <Group gap="xs" wrap="nowrap" style={HALF_ROW}>
            <Select
              label="Month"
              style={{ flex: 3 }}
              allowDeselect={false}
              data={MONTH_OPTIONS}
              value={String(month)}
              onChange={(selected) => {
                const next = Number(selected);
                update({
                  date: toMonthAndDay(next, Math.min(day, daysInMonth(next))),
                });
              }}
            />
            <Select
              label="Day"
              style={{ flex: 2 }}
              allowDeselect={false}
              data={Array.from({ length: daysInMonth(month) }, (_, index) => ({
                value: String(index + 1),
                label: formatOrdinal(index + 1),
              }))}
              value={String(day)}
              onChange={(selected) =>
                update({ date: toMonthAndDay(month, Number(selected)) })
              }
            />
          </Group>
        )}
      </Group>

      <Group gap="xs" align="flex-start">
        <Select
          label="Highest at"
          style={HALF_ROW}
          allowDeselect={false}
          data={[
            {
              value: "solar",
              label: "The real solar noon",
              disabled: coordinates == null,
            },
            { value: "clock", label: "A set time" },
          ]}
          value={sun.noon == null ? "solar" : "clock"}
          onChange={(mode) =>
            update({ noon: mode === "clock" ? DEFAULT_NOON : null })
          }
        />
        {sun.noon == null ? null : (
          <TimeInput
            label="Time"
            style={HALF_ROW}
            value={sun.noon}
            onChange={(event) => update({ noon: event.currentTarget.value })}
            error={errors.noon}
          />
        )}
      </Group>
      {coordinates == null ? (
        <Text size="xs" c="dimmed">
          To use your own sun, set the latitude and longitude in the application
          settings.
        </Text>
      ) : null}

      <VariationFields variation={variation} onChange={onVariationChange} />
      <RangeFields range={range} onChange={onRangeChange} isPwm={isPwm} />
    </Stack>
  );
}
