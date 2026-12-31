import { Fragment, useState } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Paper,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import PageLoadingOverlay from "../../components/PageLoadingOverlay";
import { useDisclosure } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import { IconEdit, IconPlus, IconRefresh } from "@tabler/icons-react";

import { getAutomationsAsync } from "../../requests/automations";
import { outputsQuery } from "../../requests/outputs";
import { IAutomation } from "@sproot/common/automation/IAutomation";
import SortMenu from "../../components/SortMenu";
import {
  CREATED_SORT,
  NAME_SORT,
  type Sort,
  type SortOption,
  sortNamedItems,
} from "../common/sort";
import EditAutomationModal from "./EditAutomationModal";
import { useHasRole } from "../../session/useSession";

const STATUS_SORT = {
  value: "status",
  label: "Status",
  startWith: "desc",
} as const satisfies SortOption;

export default function Automations() {
  const canEdit = useHasRole("operator");
  const [viewAutomation, setViewAutomation] = useState<IAutomation | null>(
    null,
  );
  const [editAutomation, setEditAutomation] = useState<IAutomation | null>(
    null,
  );
  const [sort, setSort] = useState<Sort<"name" | "id" | "status">>({
    by: "name",
    direction: "asc",
  });

  const getAutomationsQuery = useQuery({
    queryKey: ["automations"],
    queryFn: () => getAutomationsAsync(),
  });

  const getOutputsQuery = useQuery({
    ...outputsQuery,
    refetchInterval: 60000,
  });

  const conflictingAutomationIds = new Set(
    Object.values(getOutputsQuery.data ?? {}).flatMap(
      (output) =>
        output.activeConflict?.actions.map((action) => action.automationId) ??
        [],
    ),
  );
  const statusOf = (automation: IAutomation) => {
    const isConflicting =
      Boolean(automation.triggered) &&
      conflictingAutomationIds.has(automation.id);

    if (!automation.enabled)
      return { label: "Disabled", color: "gray", rank: 0 };
    if (isConflicting) return { label: "Conflict", color: "yellow", rank: 3 };
    if (automation.triggered)
      return { label: "Triggered", color: "green", rank: 2 };
    return { label: "Idle", color: "blue", rank: 1 };
  };

  const { by, direction } = sort;
  const automations =
    by === "status"
      ? [...(getAutomationsQuery.data ?? [])].sort(
          (left, right) =>
            (statusOf(left).rank - statusOf(right).rank) *
            (direction === "asc" ? 1 : -1),
        )
      : sortNamedItems(getAutomationsQuery.data ?? [], { by, direction });

  const [
    viewAutomationModalOpened,
    { open: viewAutomationModal, close: viewAutomationModalClose },
  ] = useDisclosure(false);

  const [
    editAutomationModalOpened,
    { open: editAutomationModal, close: editAutomationModalClose },
  ] = useDisclosure(false);

  return (
    <Fragment>
      <Stack gap="lg">
        <EditAutomationModal
          modalOpened={viewAutomationModalOpened}
          closeModal={viewAutomationModalClose}
          editAutomation={viewAutomation}
          setTargetAutomation={setViewAutomation}
          readOnly
          onClose={() => {
            getAutomationsQuery.refetch();
            getOutputsQuery.refetch();
          }}
        />
        <EditAutomationModal
          modalOpened={editAutomationModalOpened}
          closeModal={editAutomationModalClose}
          editAutomation={editAutomation}
          setTargetAutomation={setEditAutomation}
          onClose={() => {
            getAutomationsQuery.refetch();
            getOutputsQuery.refetch();
          }}
        />
        <Paper withBorder shadow="xs" radius="lg" p="lg">
          <Group justify="space-between" align="center" gap="md" wrap="wrap">
            <Box>
              <Text fw={600}>Automation Library</Text>
              <Text size="sm" c="dimmed">
                Review automations, enable or disable them, and add new
                conditions and actions.
              </Text>
            </Box>
            <Group gap="xs">
              {canEdit ? (
                <Button
                  variant="light"
                  leftSection={<IconPlus size={18} />}
                  onClick={() => {
                    setEditAutomation(null);
                    editAutomationModal();
                  }}
                >
                  Add Automation
                </Button>
              ) : null}
              <ActionIcon
                size="lg"
                variant="light"
                aria-label="Refresh"
                onClick={() =>
                  Promise.all([
                    getAutomationsQuery.refetch(),
                    getOutputsQuery.refetch(),
                  ])
                }
                disabled={
                  getAutomationsQuery.isLoading || getOutputsQuery.isLoading
                }
              >
                <IconRefresh size={16} />
              </ActionIcon>
              <SortMenu
                options={[NAME_SORT, CREATED_SORT, STATUS_SORT]}
                sort={sort}
                onChange={setSort}
              />
            </Group>
          </Group>
        </Paper>
        <RequestErrorAlert
          title="Could not load the automations"
          error={getAutomationsQuery.error}
        />
        {getAutomationsQuery.isLoading ? (
          <PageLoadingOverlay />
        ) : (
          <Paper withBorder shadow="xs" radius="lg" p="md">
            <Table highlightOnHover style={{ tableLayout: "auto" }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w="35%" miw={72} ta="center">
                    Status
                  </Table.Th>
                  <Table.Th w="100%" ta="center">
                    Name
                  </Table.Th>
                  {canEdit ? (
                    <Table.Th w="10%" miw={52} ta="center">
                      Edit
                    </Table.Th>
                  ) : null}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {automations.map((automation) => {
                  const status = statusOf(automation);

                  return (
                    <Table.Tr key={automation.id}>
                      <Table.Td ta="center">
                        <Badge variant="light" color={status.color} radius="sm">
                          {status.label}
                        </Badge>
                      </Table.Td>
                      <Table.Td ta="center">
                        <Text
                          fw={400}
                          fz={"sm"}
                          style={{ cursor: "pointer", textAlign: "center" }}
                          onClick={() => {
                            setViewAutomation(automation);
                            viewAutomationModal();
                          }}
                        >
                          {automation.name}
                        </Text>
                      </Table.Td>
                      {canEdit ? (
                        <Table.Td ta="center">
                          <Center>
                            <ActionIcon
                              variant="light"
                              aria-label={`Edit ${automation.name}`}
                              onClick={() => {
                                setEditAutomation(automation);
                                editAutomationModal();
                              }}
                            >
                              <IconEdit />
                            </ActionIcon>
                          </Center>
                        </Table.Td>
                      ) : null}
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Paper>
        )}
      </Stack>
    </Fragment>
  );
}
