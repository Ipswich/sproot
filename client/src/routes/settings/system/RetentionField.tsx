import {
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import {
  type Retention,
  RETENTION_UNITS,
  type RetentionUnit,
} from "./applicationSettingsForm";

const UNIT_LABELS: Record<RetentionUnit, string> = {
  days: "Days",
  weeks: "Weeks",
  months: "Months",
  years: "Years",
};

interface RetentionFieldProps {
  title: string;
  description: string;
  value: Retention;
  error: string | undefined;
  onChange: (value: Retention) => void;
}

/** Sets how long one kind of data is kept. */
export default function RetentionField({
  title,
  description,
  value,
  error,
  onChange,
}: RetentionFieldProps) {
  const { isForever, amount, unit } = value;

  return (
    <Paper withBorder radius="md" p="lg" shadow="xs">
      <Stack gap="md">
        <div>
          <Text fw={600}>{title}</Text>
          <Text size="sm" c="dimmed">
            {description}
          </Text>
        </div>
        <SegmentedControl
          fullWidth
          radius="md"
          data={[
            { label: "Forever", value: "forever" },
            { label: "Custom", value: "finite" },
          ]}
          value={isForever ? "forever" : "finite"}
          onChange={(mode) =>
            onChange({ ...value, isForever: mode === "forever" })
          }
        />
        <div
          style={{
            overflow: "hidden",
            maxHeight: isForever ? 0 : 120,
            opacity: isForever ? 0 : 1,
            transition: "max-height 0.2s ease, opacity 0.2s ease",
          }}
        >
          <SimpleGrid cols={2} spacing="sm">
            <NumberInput
              label="Retention period"
              min={1}
              allowNegative={false}
              allowDecimal={false}
              value={amount}
              error={error}
              onChange={(newAmount) =>
                onChange({
                  ...value,
                  amount: newAmount === "" ? "" : Number(newAmount),
                })
              }
            />
            <Select
              label="Unit"
              allowDeselect={false}
              styles={{
                input: { cursor: "pointer", caretColor: "transparent" },
              }}
              data={RETENTION_UNITS.map((option) => ({
                value: option,
                label: UNIT_LABELS[option],
              }))}
              value={unit}
              onChange={(newUnit) =>
                newUnit && onChange({ ...value, unit: newUnit })
              }
            />
          </SimpleGrid>
        </div>
      </Stack>
    </Paper>
  );
}
