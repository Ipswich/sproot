import { ActionIcon, Group, NumberInput, Paper, Select } from "@mantine/core";
import type { CurveTransition } from "@sproot/common/automation/OutputCurve";
import { IconTrash } from "@tabler/icons-react";
import type { ReactNode } from "react";

const TRANSITION_OPTIONS: { value: CurveTransition; label: string }[] = [
  { value: "step", label: "Hold, then jump" },
  { value: "linear", label: "Change evenly" },
  { value: "smooth", label: "Start and end gently" },
  { value: "easeOut", label: "Start fast, end gently" },
  { value: "easeIn", label: "Start gently, end fast" },
];

interface CurvePointRowProps {
  /** The point's place in the list, from 1. */
  number: number;
  /** The field for when the point is. */
  children: ReactNode;
  level: number | "";
  levelError: string | null | undefined;
  transition: CurveTransition;
  onChange: (changes: {
    level?: number | "";
    transition?: CurveTransition;
  }) => void;
  /** Left out when the curve needs this point. */
  onRemove: (() => void) | undefined;
  footer?: ReactNode;
}

/** One point of a curve: when it is, its level, and how to get to the next one. */
export default function CurvePointRow({
  number,
  children,
  level,
  levelError,
  transition,
  onChange,
  onRemove,
  footer,
}: CurvePointRowProps) {
  return (
    <Paper
      withBorder
      radius="md"
      p="xs"
      role="group"
      aria-label={`Point ${number}`}
    >
      <Group gap="xs" align="flex-start">
        {children}
        <NumberInput
          label="Level"
          style={{ flex: "1 1 80px" }}
          min={0}
          max={100}
          clampBehavior="strict"
          allowDecimal={false}
          allowNegative={false}
          suffix="%"
          value={level}
          onChange={(next) =>
            onChange({ level: typeof next === "number" ? next : "" })
          }
          error={levelError}
        />
        <Select
          label="Until the next point"
          rightSectionWidth={24}
          styles={{ input: { paddingInlineStart: 8 } }}
          style={{ flex: "2 1 180px" }}
          allowDeselect={false}
          data={TRANSITION_OPTIONS}
          value={transition}
          onChange={(next) => onChange({ transition: next as CurveTransition })}
        />
        <ActionIcon
          mt={25}
          size="lg"
          variant="light"
          color="red"
          aria-label={`Remove point ${number}`}
          disabled={onRemove == null}
          onClick={onRemove}
        >
          <IconTrash size={16} />
        </ActionIcon>
      </Group>
      {footer}
    </Paper>
  );
}
