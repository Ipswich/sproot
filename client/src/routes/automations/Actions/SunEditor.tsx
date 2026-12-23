import { Box, Group, Select, Stack, Switch, Text } from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import { useMemo } from "react";
import { useCoordinates, useEventTimes } from "../../common/useSolarLunarTimes";
import {
  daysInMonth,
  formatOrdinal,
  MONTHS,
} from "../Conditions/conditionOptions";
import ChartPlaceholder from "./ChartPlaceholder";
import Reveal from "../../../components/Reveal";
import SignedNumberInput from "../../../components/SignedNumberInput";
import CurvePreview from "./CurvePreview";
import {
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

const MONTH_OPTIONS = MONTHS.map((label, index) => ({
  value: String(index + 1),
  label,
}));
const DEFAULT_DATE = "06-21";
const DEFAULT_NOON = "12:00";

const HALF_ROW = { flex: "1 1 200px" };
const INPUT_HEIGHT = 36;
/** Skips the height of an input's label, where the row is wide enough for two fields. */
const BESIDE_INPUT = { base: 0, xs: 25 };
/** Has no gap between lines, so that a hidden field leaves no space where it wraps under its switch. */
const SWITCH_ROW_GAP = "0 var(--mantine-spacing-xs)";
const UNDER_SWITCH = { base: "xs", xs: 0 };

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
      {curve && isRangeValid(range) && isVariationValid(variation) ? (
        <CurvePreview
          curve={curve}
          curveLabel="Solar"
          variation={outputVariation}
          range={outputRange}
          isPwm={isPwm}
          timeoutSeconds={timeoutSeconds}
          eventTimes={eventTimes}
        />
      ) : (
        <ChartPlaceholder />
      )}
      {isPwm ? null : (
        <RangeFields range={range} onChange={onRangeChange} isPwm={false} />
      )}
      {sun.noon == null && coordinates == null ? (
        <Text size="sm" c="orange">
          The location is not set, so solar noon is unknown and the curve is at
          0%.
        </Text>
      ) : null}

      <Group gap="xs" align="flex-start">
        <SignedNumberInput
          label="Latitude"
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
        <Stack
          justify="center"
          style={HALF_ROW}
          mih={INPUT_HEIGHT}
          mt={BESIDE_INPUT}
        >
          <Switch
            withThumbIndicator={false}
            label="Seasonal brightness"
            aria-label="Seasonal brightness"
            description="Lower peak in winter, higher in summer"
            checked={sun.fullSun === "year"}
            onChange={(event) =>
              update({
                fullSun: event.currentTarget.checked ? "year" : "day",
              })
            }
          />
        </Stack>
      </Group>

      <Group gap={SWITCH_ROW_GAP} align="flex-start">
        <Stack justify="center" style={HALF_ROW} mih={INPUT_HEIGHT}>
          <Switch
            withThumbIndicator={false}
            label="Fixed date"
            aria-label="Fixed date"
            description="Same day of the year, every day"
            checked={sun.date != null}
            onChange={(event) =>
              update({
                date: event.currentTarget.checked ? DEFAULT_DATE : null,
              })
            }
          />
        </Stack>
        <Box style={HALF_ROW}>
          <Reveal expanded={sun.date != null}>
            <Group pt={UNDER_SWITCH} gap="xs" wrap="nowrap" grow>
              <Select
                aria-label="Month"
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
                aria-label="Day"
                style={{ flex: 2 }}
                allowDeselect={false}
                data={Array.from(
                  { length: daysInMonth(month) },
                  (_, index) => ({
                    value: String(index + 1),
                    label: formatOrdinal(index + 1),
                  }),
                )}
                value={String(day)}
                onChange={(selected) =>
                  update({ date: toMonthAndDay(month, Number(selected)) })
                }
              />
            </Group>
          </Reveal>
        </Box>
      </Group>

      <Group gap={SWITCH_ROW_GAP} align="flex-start">
        <Stack justify="center" style={HALF_ROW} mih={INPUT_HEIGHT}>
          <Switch
            withThumbIndicator={false}
            label="Fixed solar apex"
            aria-label="Fixed solar apex"
            description="Set time of peak brightness"
            checked={sun.noon != null}
            disabled={sun.noon != null && coordinates == null}
            onChange={(event) =>
              update({
                noon: event.currentTarget.checked ? DEFAULT_NOON : null,
              })
            }
          />
        </Stack>
        <Box style={HALF_ROW}>
          <Reveal expanded={sun.noon != null}>
            <TimeInput
              pt={UNDER_SWITCH}
              aria-label="Apex time"
              value={sun.noon ?? DEFAULT_NOON}
              onChange={(event) => update({ noon: event.currentTarget.value })}
              error={errors.noon}
            />
          </Reveal>
        </Box>
      </Group>
      {coordinates == null ? (
        <Text size="xs" c="dimmed">
          To use your own sun, set the latitude and longitude in the application
          settings.
        </Text>
      ) : null}

      <VariationFields variation={variation} onChange={onVariationChange} />
      {isPwm ? (
        <RangeFields range={range} onChange={onRangeChange} isPwm />
      ) : null}
    </Stack>
  );
}
