import { Select, SimpleGrid, Stack } from "@mantine/core";
import { useState } from "react";
import { addDateRangeConditionAsync } from "../../../../requests/automations";
import { daysInMonth, formatOrdinal, MONTHS } from "../conditionOptions";
import ConditionForm, { type ConditionFormProps } from "./ConditionForm";
import { useAddCondition } from "./useAddCondition";

interface MonthDay {
  month: number | null;
  day: number | null;
}

const EMPTY: MonthDay = { month: null, day: null };
const MONTH_OPTIONS = MONTHS.map((label, index) => ({
  value: String(index + 1),
  label,
}));

export default function DateRangeCondition({
  toggleAddNewCondition,
  automationId,
  groupType,
}: ConditionFormProps) {
  const [start, setStart] = useState(EMPTY);
  const [end, setEnd] = useState(EMPTY);
  const mutation = useAddCondition(
    automationId,
    (range: { start: MonthDay; end: MonthDay }) =>
      addDateRangeConditionAsync(
        automationId,
        groupType,
        range.start.month!,
        range.start.day!,
        range.end.month!,
        range.end.day!,
      ),
  );

  return (
    <ConditionForm
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate(
          { start, end },
          {
            onSuccess: () => {
              setStart(EMPTY);
              setEnd(EMPTY);
              toggleAddNewCondition();
            },
          },
        );
      }}
      mutation={mutation}
      description="Define the seasonal window when this automation should be active."
      saveDisabled={[start.month, start.day, end.month, end.day].includes(null)}
    >
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        <MonthDayFields label="Start" value={start} onChange={setStart} />
        <MonthDayFields label="End" value={end} onChange={setEnd} />
      </SimpleGrid>
    </ConditionForm>
  );
}

/** Picks a month and one of its days, moving the day back when a newly picked month is too short for it. */
function MonthDayFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: MonthDay;
  onChange: (value: MonthDay) => void;
}) {
  const dayOptions = Array.from(
    { length: daysInMonth(value.month ?? 1) },
    (_, index) => ({
      value: String(index + 1),
      label: formatOrdinal(index + 1),
    }),
  );

  return (
    <Stack>
      <Select
        required
        allowDeselect={false}
        label={`${label} Month`}
        data={MONTH_OPTIONS}
        value={value.month === null ? null : String(value.month)}
        onChange={(selected) => {
          const month = Number(selected);
          onChange({
            month,
            day:
              value.day === null
                ? null
                : Math.min(value.day, daysInMonth(month)),
          });
        }}
      />
      <Select
        required
        allowDeselect={false}
        label={`${label} Date`}
        data={dayOptions}
        value={value.day === null ? null : String(value.day)}
        onChange={(selected) => onChange({ ...value, day: Number(selected) })}
      />
    </Stack>
  );
}
