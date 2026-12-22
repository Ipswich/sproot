import {
  Alert,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  LoadingOverlay,
  Paper,
  Space,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ConditionGroupType } from "@sproot/common/automation/ConditionTypes";
import {
  IconLogicAnd,
  IconLogicOr,
  IconLogicXor,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useEffect } from "react";
import {
  deleteDateRangeConditionAsync,
  deleteMonthConditionAsync,
  deleteOutputConditionAsync,
  deleteSensorConditionAsync,
  deleteTimeConditionAsync,
  deleteWeekdayConditionAsync,
  getApplicationSettingsAsync,
  getConditionsAsync,
} from "../../../requests/requests_v2";
import DeletablesTable from "../../common/DeletablesTable";
import ConditionRow, {
  type ConditionsByType,
  type ConditionType,
  type TypedCondition,
} from "./ConditionRow";
import {
  type SolarLunarTimesMap,
  useSolarLunarTimes,
} from "./ConditionTypes/useSolarLunarTimes";
import NewConditionWidget from "./NewConditionWidget";

/** The order that a group lists its conditions in. */
const TYPE_ORDER: ConditionType[] = [
  "sensor",
  "output",
  "month",
  "weekday",
  "dateRange",
  "time",
];

const DELETE_REQUESTS: Record<
  ConditionType,
  (automationId: number, id: number) => Promise<void>
> = {
  sensor: deleteSensorConditionAsync,
  output: deleteOutputConditionAsync,
  time: deleteTimeConditionAsync,
  weekday: deleteWeekdayConditionAsync,
  month: deleteMonthConditionAsync,
  dateRange: deleteDateRangeConditionAsync,
};

const GROUPS: {
  type: ConditionGroupType;
  title: string;
  description: string;
  color: string;
  icon: ReactNode;
}[] = [
  {
    type: "allOf",
    title: "All Of",
    description: "Every condition must match.",
    color: "cyan",
    icon: <IconLogicAnd size={16} />,
  },
  {
    type: "anyOf",
    title: "Any Of",
    description: "At least one condition must match.",
    color: "teal",
    icon: <IconLogicOr size={16} />,
  },
  {
    type: "oneOf",
    title: "One Of",
    description: "Exactly one condition must match.",
    color: "grape",
    icon: <IconLogicXor size={16} />,
  },
];

function conditionsInGroup(
  conditions: ConditionsByType,
  group: ConditionGroupType,
): TypedCondition[] {
  return TYPE_ORDER.flatMap((type) =>
    [...conditions[type][group]]
      .sort((a, b) => a.id - b.id)
      .map((condition) => ({ type, condition }) as TypedCondition),
  );
}

export interface ConditionsTableProps {
  automationId: number;
  readOnly?: boolean;
}

export default function ConditionsTable({
  automationId,
  readOnly = false,
}: ConditionsTableProps) {
  const [addNewConditionOpened, { toggle: toggleAddNewCondition }] =
    useDisclosure(false);
  const settingsQuery = useQuery({
    queryKey: ["applicationSettings"],
    queryFn: () => getApplicationSettingsAsync(),
  });
  const solarLunarTimes = useSolarLunarTimes(
    settingsQuery.data?.["system.latitude"] ?? null,
    settingsQuery.data?.["system.longitude"] ?? null,
  );
  const conditionsQuery = useQuery({
    queryKey: ["conditions", automationId],
    queryFn: () => getConditionsAsync(automationId),
  });
  const deleteMutation = useMutation({
    mutationFn: ({ type, id }: { type: ConditionType; id: number }) =>
      DELETE_REQUESTS[type](automationId, id),
    onSettled: () => {
      conditionsQuery.refetch();
    },
  });

  useEffect(() => {
    conditionsQuery.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automationId]);

  const groups = GROUPS.map((group) => ({
    ...group,
    conditions: conditionsQuery.data
      ? conditionsInGroup(conditionsQuery.data, group.type)
      : [],
  })).filter(({ conditions }) => conditions.length > 0);

  return (
    <Fragment>
      {conditionsQuery.isLoading ? (
        <LoadingOverlay
          style={{ height: "100%", pointerEvents: "none" }}
          visible={conditionsQuery.isLoading}
          zIndex={90}
          overlayProps={{
            backgroundOpacity: 0.92,
            color: "var(--mantine-color-body)",
          }}
          loaderProps={{ color: "teal", type: "bars", size: "lg" }}
        />
      ) : (
        <Stack gap="xs">
          {groups.map((group) => (
            <ConditionGroup
              key={group.type}
              {...group}
              solarLunarTimes={solarLunarTimes}
              readOnly={readOnly}
              onDelete={(type, id) => deleteMutation.mutateAsync({ type, id })}
            />
          ))}
          {groups.length === 0 && (
            <Alert color="gray" variant="light" title="No conditions yet">
              {readOnly
                ? "This automation does not have any conditions configured."
                : "Add a condition group below to start defining when this automation should run."}
            </Alert>
          )}
          {readOnly ? null : (
            <Paper withBorder radius="md" p="md">
              <Stack gap="sm">
                <Button
                  color="green"
                  variant="light"
                  size="sm"
                  fullWidth
                  leftSection={
                    <BuilderToggleIcon opened={addNewConditionOpened} />
                  }
                  onClick={() => {
                    toggleAddNewCondition();
                  }}
                >
                  {addNewConditionOpened
                    ? "Hide Condition Builder"
                    : "Show Condition Builder"}
                </Button>
                <Collapse
                  expanded={addNewConditionOpened}
                  transitionDuration={300}
                >
                  <Space h={12} />
                  <NewConditionWidget
                    automationId={automationId}
                    toggleAddNewCondition={toggleAddNewCondition}
                  />
                </Collapse>
              </Stack>
            </Paper>
          )}
        </Stack>
      )}
    </Fragment>
  );
}

function BuilderToggleIcon({ opened }: { opened: boolean }) {
  return (
    <Box style={{ position: "relative", width: 16, height: 16 }}>
      <IconPlus
        size={16}
        style={{
          position: "absolute",
          inset: 0,
          opacity: opened ? 0 : 1,
          transform: `rotate(${opened ? 90 : 0}deg) scale(${opened ? 0.7 : 1})`,
          transition: "opacity 300ms ease, transform 300ms ease",
        }}
      />
      <IconX
        size={16}
        style={{
          position: "absolute",
          inset: 0,
          opacity: opened ? 1 : 0,
          transform: `rotate(${opened ? 0 : -90}deg) scale(${opened ? 1 : 0.7})`,
          transition: "opacity 150ms ease, transform 150ms ease",
        }}
      />
    </Box>
  );
}

function ConditionGroup({
  title,
  description,
  color,
  icon,
  conditions,
  solarLunarTimes,
  readOnly,
  onDelete,
}: {
  title: string;
  description: string;
  color: string;
  icon: ReactNode;
  conditions: TypedCondition[];
  solarLunarTimes: SolarLunarTimesMap | null;
  readOnly: boolean;
  onDelete: (type: ConditionType, id: number) => Promise<void>;
}) {
  return (
    <Paper withBorder radius="md" py="md" p="xs">
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Group gap="xs" wrap="nowrap">
            <ThemeIcon variant="light" color={color} radius="xl">
              {icon}
            </ThemeIcon>
            <div>
              <Title order={6}>{title}</Title>
              <Text size="sm" c="dimmed">
                {description}
              </Text>
            </div>
          </Group>
          <Badge variant="light" color={color} radius="sm">
            {conditions.length}
          </Badge>
        </Group>
        <DeletablesTable
          deletables={conditions.map((typedCondition) => {
            const { type, condition } = typedCondition;
            return {
              key: `${type}-${condition.id}`,
              displayLabel: (
                <ConditionRow
                  typedCondition={typedCondition}
                  solarLunarTimes={solarLunarTimes}
                />
              ),
              id: condition.id,
              deleteFn: (id) => onDelete(type, id),
            };
          })}
          readOnly={readOnly}
        />
      </Stack>
    </Paper>
  );
}
