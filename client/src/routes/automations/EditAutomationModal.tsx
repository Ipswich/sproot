import {
  Badge,
  TextInput,
  Button,
  Collapse,
  ScrollArea,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Stack,
  Space,
  Switch,
  Text,
  Title,
  Accordion,
  ActionIcon,
  Divider,
  Box,
  ThemeIcon,
  LoadingOverlay,
} from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type Dispatch, type SetStateAction, useEffect } from "react";
import {
  addAutomationAsync,
  deleteAutomationAsync,
  getAutomationsAsync,
  updateAutomationAsync,
} from "../../requests/automations";
import { getOutputsAsync } from "../../requests/outputs";
import {
  AutomationOperator,
  IAutomation,
} from "@sproot/automation/IAutomation";
import { Fragment } from "react/jsx-runtime";
import { useForm } from "@mantine/form";
import ConditionsTable from "./Conditions/ConditionsTable";
import AddActionWidget from "./Actions/AddActionWidget";
import OutputActionsTable from "./Actions/OutputActionsTable";
import NotificationActionsTable from "./Actions/NotificationActionsTable";
import {
  IconBolt,
  IconDeviceFloppy,
  IconSparkles,
  IconVectorBezier2,
  IconWaveSine,
} from "@tabler/icons-react";
import ConfirmDeleteButton from "../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import BuilderToggleIcon from "./BuilderToggleIcon";

type AutomationChanges = Partial<
  Pick<IAutomation, "name" | "operator" | "enabled">
>;

interface EditAutomationModalProps {
  editAutomation: IAutomation | null;
  setTargetAutomation: Dispatch<SetStateAction<IAutomation | null>>;
  modalOpened: boolean;
  closeModal: () => void;
  readOnly?: boolean;
  onClose?: () => void;
}

export default function EditAutomationModal({
  editAutomation: targetAutomation,
  setTargetAutomation: setTargetAutomation,
  modalOpened: modalOpened,
  closeModal: closeModal,
  readOnly = false,
  onClose,
}: EditAutomationModalProps) {
  const isMobile = useMediaQuery("(max-width: 48em)");
  const [addActionOpened, { toggle: toggleAddAction, close: closeAddAction }] =
    useDisclosure(false);
  const mutateAutomationForm = useForm({
    initialValues: {
      name: targetAutomation?.name ?? "",
    },
    validate: {
      name: (value: string) =>
        value.trim().length > 0 && value.length <= 64
          ? null
          : "Name must be between 1 and 64 characters",
    },
  });

  useEffect(() => {
    closeAddAction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetAutomation?.id]);

  useEffect(() => {
    mutateAutomationForm.setValues({ name: targetAutomation?.name ?? "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetAutomation?.id, targetAutomation?.name]);

  const addAutomationMutation = useMutation({
    mutationFn: (name: string) => addAutomationAsync(name, "or"),
    onSuccess: (data) => {
      getAutomationsQuery.refetch();
      setTargetAutomation(data);
    },
  });

  const updateAutomationMutation = useMutation({
    mutationFn: ({ id, changes }: { id: number; changes: AutomationChanges }) =>
      updateAutomationAsync(
        id,
        changes.name,
        changes.operator,
        changes.enabled,
      ),
    onSuccess: (_data, { id, changes }) => {
      setTargetAutomation((current) =>
        current?.id === id ? { ...current, ...changes } : current,
      );
    },
    onSettled: () => {
      getAutomationsQuery.refetch();
      getOutputsQuery.refetch();
    },
  });

  const deleteAutomationMutation = useMutation({
    mutationFn: (id: number) => deleteAutomationAsync(id),
    onSuccess: () => {
      setTargetAutomation(null);
      closeModal();
    },
    onSettled: () => {
      getAutomationsQuery.refetch();
      getOutputsQuery.refetch();
    },
  });

  const shownAutomation = targetAutomation && {
    ...targetAutomation,
    ...(updateAutomationMutation.isPending
      ? {
          enabled:
            updateAutomationMutation.variables.changes.enabled ??
            targetAutomation.enabled,
          operator:
            updateAutomationMutation.variables.changes.operator ??
            targetAutomation.operator,
        }
      : {}),
  };

  const getAutomationsQuery = useQuery({
    queryKey: ["automations"],
    queryFn: () => getAutomationsAsync(),
  });

  const getOutputsQuery = useQuery({
    queryKey: ["outputs"],
    queryFn: () => getOutputsAsync(),
  });

  return (
    <Fragment>
      <Modal
        fullScreen={isMobile}
        size="xl"
        radius="md"
        padding={isMobile ? "md" : "lg"}
        overlayProps={{
          backgroundOpacity: 0.55,
          blur: 3,
        }}
        scrollAreaComponent={ScrollArea.Autosize}
        centered
        opened={modalOpened}
        onClose={() => {
          closeModal();
          closeAddAction();
          mutateAutomationForm.setValues({
            name: targetAutomation?.name ?? "",
          });
          addAutomationMutation.reset();
          updateAutomationMutation.reset();
          deleteAutomationMutation.reset();
          onClose?.();
        }}
        title={
          readOnly ? (
            <Title order={4}>Automation Details</Title>
          ) : targetAutomation ? (
            "Edit Automation"
          ) : (
            "Create Automation"
          )
        }
      >
        <Stack gap="md">
          <Paper withBorder radius="lg" p={isMobile ? "md" : "lg"}>
            <Stack gap="sm">
              <Group justify="space-between" align="flex-start" wrap="wrap">
                <Box style={{ flex: 1, minWidth: 0 }}>
                  <Group gap="xs" align="center" wrap="wrap">
                    <Title order={3} lineClamp={2}>
                      {targetAutomation?.name ?? "New automation"}
                    </Title>
                    {targetAutomation ? null : (
                      <Badge color="green" variant="light" radius="sm">
                        Draft
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" c="dimmed" mt={4}>
                    {readOnly
                      ? "Review the automation's current status, conditions, and actions."
                      : targetAutomation
                        ? "Adjust the trigger logic and actions below."
                        : "Start with a name. Once created, you can add conditions and actions."}
                  </Text>
                </Box>
                {shownAutomation && !readOnly ? (
                  <Stack>
                    <Paper withBorder radius="md" px="sm" py="xs">
                      <Group gap="sm" wrap="nowrap">
                        <Text fw={600} size="sm">
                          Active
                        </Text>
                        <Switch
                          size="md"
                          aria-label="Active"
                          checked={shownAutomation.enabled}
                          onLabel="On"
                          offLabel="Off"
                          withThumbIndicator={false}
                          onChange={(
                            event: React.ChangeEvent<HTMLInputElement>,
                          ) => {
                            updateAutomationMutation.mutate({
                              id: shownAutomation.id,
                              changes: { enabled: event.currentTarget.checked },
                            });
                          }}
                        />
                      </Group>
                    </Paper>
                  </Stack>
                ) : null}
              </Group>

              {readOnly ? null : (
                <form
                  id="add-automation-form"
                  onSubmit={mutateAutomationForm.onSubmit((values) => {
                    addAutomationMutation.mutate(values.name);
                  })}
                >
                  <Stack gap="xs">
                    <Text fw={600} size="sm">
                      Automation name
                    </Text>
                    <TextInput
                      size="md"
                      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                      rightSection={
                        targetAutomation == null ? null : (
                          <ActionIcon
                            variant="light"
                            radius="xl"
                            aria-label="Save name"
                            onClick={() => {
                              if (
                                mutateAutomationForm.validateField("name")
                                  .hasError
                              ) {
                                return;
                              }
                              updateAutomationMutation.mutate({
                                id: targetAutomation.id,
                                changes: {
                                  name: mutateAutomationForm.values.name,
                                },
                              });
                            }}
                          >
                            <IconDeviceFloppy size={18} />
                          </ActionIcon>
                        )
                      }
                      maxLength={64}
                      aria-label="Automation name"
                      placeholder="Example: Vent fan on hot afternoons"
                      required
                      {...mutateAutomationForm.getInputProps("name")}
                    />
                    {targetAutomation == null ? (
                      <Group justify="flex-end" mt="xs">
                        <Button
                          variant="light"
                          type="submit"
                          form="add-automation-form"
                        >
                          Next
                        </Button>
                      </Group>
                    ) : null}
                  </Stack>
                </form>
              )}
              <RequestErrorAlert
                title="Unable to save automation"
                error={
                  addAutomationMutation.error ?? updateAutomationMutation.error
                }
              />
            </Stack>
          </Paper>

          {shownAutomation != null ? (
            <Fragment>
              <Accordion
                defaultValue={
                  readOnly ? ["Conditions", "Actions"] : ["Conditions"]
                }
                multiple={true}
                variant="separated"
                radius="lg"
              >
                <Accordion.Item key={"Conditions"} value="Conditions">
                  <Accordion.Control>
                    <Group gap="sm" wrap="nowrap">
                      <ThemeIcon variant="light" radius="xl" size="lg">
                        <IconWaveSine size={18} />
                      </ThemeIcon>
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={600}>Conditions</Text>
                        <Text size="sm" c="dimmed">
                          {readOnly
                            ? shownAutomation.operator == "or"
                              ? "Triggers when any condition group matches."
                              : "Triggers when all condition groups match."
                            : "Manage the logic that decides when this automation runs."}
                        </Text>
                      </Box>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap="md">
                      {readOnly ? null : (
                        <Paper withBorder radius="md" p="sm">
                          <Stack gap="xs">
                            <Text fw={600} size="sm">
                              Condition groups
                            </Text>
                            <Text size="sm" c="dimmed">
                              Choose whether this automation runs when any group
                              matches or when all groups match.
                            </Text>
                            <SegmentedControl
                              size="sm"
                              fullWidth
                              radius="md"
                              data={[
                                { value: "or", label: "Match Any Group" },
                                { value: "and", label: "Match All Groups" },
                              ]}
                              value={shownAutomation.operator}
                              onChange={(value) =>
                                updateAutomationMutation.mutate({
                                  id: shownAutomation.id,
                                  changes: {
                                    operator: value as AutomationOperator,
                                  },
                                })
                              }
                            />
                          </Stack>
                        </Paper>
                      )}
                      <ConditionsTable
                        automationId={shownAutomation.id}
                        readOnly={readOnly}
                      />
                    </Stack>
                  </Accordion.Panel>
                </Accordion.Item>
                <Accordion.Item key={"Actions"} value="Actions">
                  <Accordion.Control>
                    <Group gap="sm" wrap="nowrap">
                      <ThemeIcon variant="light" radius="xl" size="lg">
                        <IconVectorBezier2 size={18} />
                      </ThemeIcon>
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Text fw={600}>Actions</Text>
                        <Text size="sm" c="dimmed">
                          Pick what happens when this automation runs.
                        </Text>
                      </Box>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap="md">
                      <Paper withBorder radius="md" p="md">
                        <Stack gap="sm">
                          <Group
                            justify="space-between"
                            align="center"
                            wrap="wrap"
                          >
                            <Group gap="xs">
                              <ThemeIcon
                                variant="light"
                                color="yellow"
                                radius="xl"
                              >
                                <IconBolt size={16} />
                              </ThemeIcon>
                              <div>
                                <Title order={5}>Output actions</Title>
                                <Text size="sm" c="dimmed">
                                  Control switches, relays, and PWM outputs.
                                </Text>
                              </div>
                            </Group>
                          </Group>
                          <Divider />
                          {getOutputsQuery.isLoading ? (
                            <LoadingOverlay
                              style={{ height: "100%", pointerEvents: "none" }}
                              visible={getOutputsQuery.isLoading}
                              zIndex={90}
                              overlayProps={{
                                backgroundOpacity: 0.92,
                                color: "var(--mantine-color-body)",
                              }}
                              loaderProps={{
                                color: "teal",
                                type: "bars",
                                size: "lg",
                              }}
                            />
                          ) : (
                            <OutputActionsTable
                              automationId={shownAutomation.id}
                              outputs={Object.values(
                                getOutputsQuery.data ?? {},
                              )}
                              readOnly={readOnly}
                            />
                          )}
                        </Stack>
                      </Paper>
                      <Paper withBorder radius="md" p="md">
                        <Stack gap="sm">
                          <Group gap="xs">
                            <ThemeIcon
                              variant="light"
                              color="violet"
                              radius="xl"
                            >
                              <IconSparkles size={16} />
                            </ThemeIcon>
                            <div>
                              <Title order={5}>Notification actions</Title>
                              <Text size="sm" c="dimmed">
                                Show a notification in the app, and send it to
                                your destinations.
                              </Text>
                            </div>
                          </Group>
                          <Divider />
                          <NotificationActionsTable
                            automationId={shownAutomation.id}
                            readOnly={readOnly}
                          />
                        </Stack>
                      </Paper>
                      {readOnly ? null : (
                        <Paper withBorder radius="md" p="md">
                          <Stack gap="sm">
                            <Button
                              color="green"
                              onClick={toggleAddAction}
                              fullWidth
                              leftSection={
                                <BuilderToggleIcon opened={addActionOpened} />
                              }
                            >
                              {addActionOpened
                                ? "Hide Action Builder"
                                : "Show Action Builder"}
                            </Button>
                            <Collapse
                              expanded={addActionOpened}
                              transitionDuration={300}
                            >
                              <Space h={12} />
                              <AddActionWidget
                                automationId={shownAutomation.id}
                                outputs={Object.values(
                                  getOutputsQuery.data ?? {},
                                ).map((output) => ({
                                  id: output.id,
                                  parentOutputId: output.parentOutputId,
                                  isPwm: output.isPwm,
                                  name: output.name ?? "",
                                  actionWarnings: output.actionWarnings,
                                }))}
                                onSaved={closeAddAction}
                              />
                            </Collapse>
                          </Stack>
                        </Paper>
                      )}
                    </Stack>
                  </Accordion.Panel>
                </Accordion.Item>
              </Accordion>

              {readOnly ? null : (
                <Stack gap="sm" mt="sm">
                  <RequestErrorAlert
                    title="Unable to delete automation"
                    error={deleteAutomationMutation.error}
                  />
                  <Group justify="space-between">
                    <ConfirmDeleteButton
                      onConfirm={() =>
                        deleteAutomationMutation.mutate(shownAutomation.id)
                      }
                      loading={deleteAutomationMutation.isPending}
                      buttonProps={{ variant: "light" }}
                    />
                  </Group>
                </Stack>
              )}
            </Fragment>
          ) : null}
        </Stack>
      </Modal>
    </Fragment>
  );
}
