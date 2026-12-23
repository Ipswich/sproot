import { ActionIcon, Group, NumberInput, Paper, Select } from "@mantine/core";
import type { CurveTransition } from "@sproot/common/automation/OutputCurve";
import { IconCheck, IconTrash } from "@tabler/icons-react";
import type { ReactNode } from "react";
import TransitionIcon from "./TransitionIcon";
import useIsPhone from "./useIsPhone";

const TRANSITION_OPTIONS: { value: CurveTransition; label: string }[] = [
  { value: "step", label: "Step" },
  { value: "linear", label: "Linear" },
  { value: "smooth", label: "Wave" },
  { value: "easeOut", label: "Fast start" },
  { value: "easeIn", label: "Slow start" },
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
  const isPhone = useIsPhone();

  return (
    <Paper
      withBorder
      radius="md"
      p="xs"
      pos="relative"
      role="group"
      aria-label={`Point ${number}`}
    >
      <Group gap="xs" align="flex-start">
        {isPhone ? (
          <Group gap="xs" align="flex-start" flex="1 1 100%">
            {children}
          </Group>
        ) : (
          children
        )}
        <NumberInput
          label="Level"
          style={{ flex: isPhone ? "1 1 77px" : "1 1 80px" }}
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
          label="Transition"
          rightSectionWidth={24}
          leftSection={<TransitionIcon transition={transition} />}
          leftSectionWidth={32}
          style={{ flex: isPhone ? "2 1 127px" : "2 1 180px" }}
          allowDeselect={false}
          data={TRANSITION_OPTIONS}
          renderOption={({ option, checked }) => (
            <Group gap="xs" wrap="nowrap" flex={1}>
              <TransitionIcon transition={option.value as CurveTransition} />
              {option.label}
              {checked ? (
                <IconCheck
                  size={14}
                  style={{ marginInlineStart: "auto" }}
                  aria-hidden
                />
              ) : null}
            </Group>
          )}
          value={transition}
          onChange={(next) => onChange({ transition: next as CurveTransition })}
        />
        <ActionIcon
          {...(isPhone
            ? { pos: "absolute", top: 4, right: 4, size: "md" }
            : { mt: 25, size: "lg" })}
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
