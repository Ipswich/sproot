import {
  Alert,
  Box,
  Button,
  LoadingOverlay,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  IconClockCancel,
  IconDeviceFloppy,
  IconRefresh,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import FormButtons from "../../../components/FormButtons";
import {
  applicationSettingsQuery,
  patchApplicationSettingsAsync,
} from "../../../requests/system";
import {
  getChangedSettings,
  type SettingsFormValues,
  toFormValues,
  validateSettings,
} from "./applicationSettingsForm";
import RetentionField from "./RetentionField";
import SettingsAccordionItem from "./SettingsAccordionItem";

const RETENTION_SECTIONS = [
  {
    field: "sensors",
    title: "Sensor Data",
    description: "Duration to store sensor reading history before deletion.",
  },
  {
    field: "outputs",
    title: "Output Data",
    description: "Duration to store output state history before deletion.",
  },
  {
    field: "backups",
    title: "Backups",
    description: "Duration to store backup files before deletion.",
  },
] as const;

export default function ApplicationSettingsAccordionItem() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(applicationSettingsQuery);
  const [edits, setEdits] = useState<Partial<SettingsFormValues>>({});
  const [showsErrors, setShowsErrors] = useState(false);

  const saved = toFormValues(settingsQuery.data ?? {});
  const values = { ...saved, ...edits };
  const changes = getChangedSettings(values, saved);
  const isDirty = Object.keys(changes).length > 0;
  const errors = validateSettings(values);
  const shownErrors = showsErrors ? errors : {};

  const save = useMutation({
    mutationFn: patchApplicationSettingsAsync,
    onSuccess: async (savedSettings) => {
      // A load that started before the save would replace the saved settings with the old ones.
      await queryClient.cancelQueries({
        queryKey: applicationSettingsQuery.queryKey,
      });
      queryClient.setQueryData(
        applicationSettingsQuery.queryKey,
        savedSettings,
      );
      setEdits({});
    },
  });

  const edit = (newEdits: Partial<SettingsFormValues>) =>
    setEdits((current) => ({ ...current, ...newEdits }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const isValid = Object.keys(errors).length === 0;
    setShowsErrors(!isValid);
    if (isValid && isDirty) {
      save.mutate(changes);
    }
  };

  const reset = () => {
    setEdits({});
    setShowsErrors(false);
    save.reset();
  };

  return (
    <SettingsAccordionItem
      value="application-settings"
      title="Application Settings"
      icon={<IconClockCancel />}
    >
      <Box pos="relative">
        <LoadingOverlay
          visible={settingsQuery.isLoading || save.isPending}
          zIndex={1000}
          loaderProps={{ color: "teal", type: "bars", size: "lg" }}
        />
        <form onSubmit={submit}>
          <Stack gap="lg">
            <RequestErrorAlert
              title="Could not load settings"
              error={settingsQuery.error}
            />
            <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
              {RETENTION_SECTIONS.map(({ field, title, description }) => (
                <RetentionField
                  key={field}
                  title={title}
                  description={description}
                  value={values[field]}
                  error={shownErrors[field]}
                  onChange={(retention) => edit({ [field]: retention })}
                />
              ))}
            </SimpleGrid>

            <Paper withBorder radius="md" p="lg" shadow="xs">
              <Stack gap="md">
                <div>
                  <Text fw={600}>Debug Logging</Text>
                  <Text size="sm" c="dimmed">
                    Toggle verbose server logging.
                  </Text>
                </div>
                <SegmentedControl
                  fullWidth
                  radius="md"
                  data={[
                    { label: "Off", value: "false" },
                    { label: "On", value: "true" },
                  ]}
                  value={String(values.logDebug)}
                  onChange={(value) => edit({ logDebug: value === "true" })}
                />
              </Stack>
            </Paper>

            <Paper withBorder radius="md" p="lg" shadow="xs">
              <Stack gap="md">
                <div>
                  <Text fw={600}>Solar And Lunar Timing</Text>
                  <Text size="sm" c="dimmed">
                    Latitude and longitude are used to calculate dynamic
                    sunrise, sunset, moonrise, moonset, and related automation
                    time points.
                  </Text>
                </div>
                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
                  <TextInput
                    label="Latitude"
                    placeholder="40.7128"
                    value={values.latitude}
                    error={shownErrors.latitude}
                    onChange={(event) =>
                      edit({ latitude: event.currentTarget.value })
                    }
                  />
                  <TextInput
                    label="Longitude"
                    placeholder="-74.0060"
                    value={values.longitude}
                    error={shownErrors.longitude}
                    onChange={(event) =>
                      edit({ longitude: event.currentTarget.value })
                    }
                  />
                </SimpleGrid>
                <Text size="sm" c="dimmed">
                  Leave either field blank to disable solar and lunar automation
                  time points.
                </Text>
              </Stack>
            </Paper>

            <RequestErrorAlert title="Save failed" error={save.error} />
            {save.isSuccess && !isDirty ? (
              <Alert color="teal" title="Saved">
                Application settings updated.
              </Alert>
            ) : null}

            <Text size="sm" c={isDirty ? "yellow.7" : "dimmed"}>
              {isDirty
                ? "You have unsaved changes."
                : "Settings are in sync with the server."}
            </Text>
            <FormButtons
              negative={
                <Button
                  variant="default"
                  leftSection={<IconRefresh size={16} />}
                  onClick={reset}
                  disabled={!isDirty || save.isPending}
                >
                  Reset
                </Button>
              }
              positive={
                <Button
                  variant="light"
                  type="submit"
                  leftSection={<IconDeviceFloppy size={16} />}
                  loading={save.isPending}
                  disabled={!isDirty || !settingsQuery.data}
                >
                  Save settings
                </Button>
              }
            />
          </Stack>
        </form>
      </Box>
    </SettingsAccordionItem>
  );
}
