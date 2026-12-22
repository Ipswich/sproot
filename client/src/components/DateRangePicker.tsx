import { ActionIcon, Box, CheckIcon, Group } from "@mantine/core";
import { DatePicker, PickerInputBase, TimeInput } from "@mantine/dates";
import { useDisclosure } from "@mantine/hooks";
import dayjs from "dayjs";
import { type ReactNode, startTransition, useState } from "react";
import {
  type DateRange,
  formatRange,
  orderRange,
  pickDays,
  pickTime,
} from "./dateRange";

const TIME_LABELS = ["Start time", "End time"] as const;

interface DateRangePickerProps {
  value: DateRange;
  onChange: (value: DateRange) => void;
  label?: string;
  placeholder?: string;
  /** Leaves the year out of the text. */
  ignoreYear?: boolean;
  /** Also picks the times. The dropdown then stays open until it is dismissed. */
  withTime?: boolean;
  /** Reports the range when the dropdown closes, and only a complete one, instead of on each change. */
  commitOnClose?: boolean;
  /** Shown below the calendar. */
  children?: ReactNode;
}

/** Picks a range of days, or of times, up to now. */
export default function DateRangePicker({
  value,
  onChange,
  label,
  placeholder,
  ignoreYear = false,
  withTime = false,
  commitOnClose = false,
  children,
}: DateRangePickerProps) {
  const [opened, dropdown] = useDisclosure(false);
  const [draft, setDraft] = useState<DateRange | null>(null);
  const range = draft ?? value;
  const now = new Date();

  /** In one transition, so that the old value does not show in between. */
  const commit = (newRange: DateRange) =>
    startTransition(() => {
      setDraft(null);
      onChange(orderRange(newRange));
    });

  const change = (newRange: DateRange) => {
    if (commitOnClose) {
      setDraft(newRange);
    } else {
      onChange(orderRange(newRange));
    }
  };

  const handleClose = () => {
    if (draft?.[0] && draft[1]) {
      commit(draft);
    } else {
      setDraft(null);
    }
  };

  return (
    <PickerInputBase
      type="range"
      value={range}
      withTime={withTime}
      size="sm"
      dropdownType="popover"
      formattedValue={formatRange(range, { ignoreYear, withTime })}
      dropdownOpened={opened}
      dropdownHandlers={dropdown}
      clearable
      shouldClear={range[0] !== null}
      onClear={() => commit([null, null])}
      onDropdownClose={handleClose}
      __staticSelector="DateTimePicker"
      styles={{ input: { cursor: "pointer" } }}
      label={label}
      {...(placeholder ? { placeholder } : {})}
    >
      <Box>
        <DatePicker
          type="range"
          allowSingleDateInRange
          value={range}
          onChange={(days) => {
            change(pickDays(days, range, now));
            if (!withTime && days[1]) {
              dropdown.close();
            }
          }}
          size="sm"
          maxDate={now}
          __staticSelector="DateTimePicker"
          __stopPropagation
        />
        {withTime ? (
          <Group mt="md" align="stretch" gap="md" wrap="nowrap">
            {([0, 1] as const).map((index) => {
              const date = range[index];
              return (
                <TimeInput
                  key={index}
                  aria-label={TIME_LABELS[index]}
                  value={date ? dayjs(date).format("HH:mm") : ""}
                  onChange={(event) =>
                    change(
                      pickTime(range, index, event.currentTarget.value, now),
                    )
                  }
                  size="sm"
                  disabled={!date}
                  style={{ flex: 1 }}
                  data-mantine-stop-propagation
                  {...(date && dayjs(date).isSame(now, "day")
                    ? { maxTime: dayjs(now).format("HH:mm") }
                    : {})}
                />
              );
            })}
            <ActionIcon
              variant="default"
              size="input-sm"
              aria-label="Done"
              onClick={dropdown.close}
              data-mantine-stop-propagation
            >
              <CheckIcon size="30%" />
            </ActionIcon>
          </Group>
        ) : null}
        {children ? <Box mt="sm">{children}</Box> : null}
      </Box>
    </PickerInputBase>
  );
}
