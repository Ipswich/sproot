import { ActionIcon, NumberInput, Select } from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import {
  DYNAMIC_TIME_POINT_LABELS,
  DYNAMIC_TIME_POINT_VALUES,
  isDynamicTimePoint,
  type EventTimes,
} from "@sproot/common/automation/TimeConditionTimePoints";
import { IconClock, IconSunset2 } from "@tabler/icons-react";
import {
  toClockPoint,
  toEventPoint,
  type CurvePointValues,
  type PointErrors,
} from "./outputLevelForm";

const EVENT_OPTIONS = DYNAMIC_TIME_POINT_VALUES.map((value) => ({
  value,
  label: DYNAMIC_TIME_POINT_LABELS[value],
}));

interface PointTimeFieldProps {
  point: CurvePointValues;
  onChange: (point: CurvePointValues) => void;
  errors: PointErrors | undefined;
  /** When each event is today, or null when that is not known and events cannot be picked. */
  eventTimes: EventTimes | null;
}

/** Picks when a curve's point is: at a clock time, or at a solar or lunar event with an offset. */
export default function PointTimeField({
  point,
  onChange,
  errors,
  eventTimes,
}: PointTimeFieldProps) {
  if (!isDynamicTimePoint(point.time)) {
    return (
      <TimeInput
        label="At"
        style={{ flex: "1 1 120px" }}
        value={point.time}
        onChange={(event) =>
          onChange({ ...point, time: event.currentTarget.value })
        }
        error={errors?.time}
        leftSectionPointerEvents="all"
        leftSection={
          <ActionIcon
            variant="subtle"
            size="sm"
            aria-label="Use a solar or lunar event"
            disabled={eventTimes == null}
            onClick={() => onChange(toEventPoint(point, eventTimes ?? {}))}
          >
            <IconSunset2 size={16} />
          </ActionIcon>
        }
      />
    );
  }

  return (
    <>
      <Select
        label="At"
        style={{ flex: "1 1 150px" }}
        allowDeselect={false}
        data={EVENT_OPTIONS}
        value={point.time}
        onChange={(time) => onChange({ ...point, time: time ?? point.time })}
        error={errors?.time}
        rightSectionWidth={24}
        leftSectionPointerEvents="all"
        leftSection={
          <ActionIcon
            variant="subtle"
            size="sm"
            aria-label="Use a clock time"
            onClick={(event) => {
              event.stopPropagation();
              onChange(toClockPoint(point, eventTimes ?? {}));
            }}
          >
            <IconClock size={16} />
          </ActionIcon>
        }
      />
      <NumberInput
        label="Offset"
        style={{ flex: "1 1 90px" }}
        allowDecimal={false}
        step={5}
        suffix=" min"
        placeholder="0 min"
        value={point.offsetMinutes}
        onChange={(offset) =>
          onChange({
            ...point,
            offsetMinutes: typeof offset === "number" ? offset : "",
          })
        }
        error={errors?.offset}
      />
    </>
  );
}
