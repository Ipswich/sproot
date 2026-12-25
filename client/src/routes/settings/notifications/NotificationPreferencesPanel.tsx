import { useState } from "react";
import FormButtons from "../../../components/FormButtons";
import {
  Alert,
  Box,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconDeviceFloppy } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApplicationSettings,
  applicationSettingsQuery,
  patchApplicationSettingsAsync,
} from "../../../requests/system";

type NotificationSettings = {
  "notifications.stale_after": string | null;
  "notifications.max_delivery_age": string | null;
  "notifications.episode_retention": string | null;
  "notifications.temperature_unit": "celsius" | "fahrenheit";
  "notifications.heartbeat_url": string | null;
};

const NEVER = "never";

const DURATION_CHOICES: Record<
  | "notifications.stale_after"
  | "notifications.max_delivery_age"
  | "notifications.episode_retention",
  { label: string; description: string; options: string[]; neverLabel: string }
> = {
  "notifications.stale_after": {
    label: "Readings are out of date after",
    description:
      "A notification whose sensor readings are older than this reports that its data is unavailable rather than guessing.",
    options: ["2 minutes", "5 minutes", "10 minutes", "30 minutes", "1 hour"],
    neverLabel: "Never",
  },
  "notifications.max_delivery_age": {
    label: "Drop undelivered messages after",
    description:
      "A message that could not be sent for this long is dropped instead of arriving late.",
    options: ["15 minutes", "1 hour", "6 hours", "1 day"],
    neverLabel: "Never",
  },
  "notifications.episode_retention": {
    label: "Keep notification history for",
    description:
      "How long records of when notifications triggered and resolved are kept.",
    options: ["30 days", "90 days", "1 year"],
    neverLabel: "Forever",
  },
};

function pick(settings: ApplicationSettings): NotificationSettings {
  return {
    "notifications.stale_after": settings["notifications.stale_after"] ?? null,
    "notifications.max_delivery_age":
      settings["notifications.max_delivery_age"] ?? null,
    "notifications.episode_retention":
      settings["notifications.episode_retention"] ?? null,
    "notifications.temperature_unit":
      settings["notifications.temperature_unit"] ?? "celsius",
    "notifications.heartbeat_url":
      settings["notifications.heartbeat_url"] ?? null,
  };
}

interface SaveMessage {
  ok: boolean;
  text: string;
}

export default function NotificationPreferencesPanel() {
  /** Kept here because the form starts over when the saved settings change. */
  const [message, setMessage] = useState<SaveMessage | null>(null);
  const settingsQuery = useQuery(applicationSettingsQuery);
  return settingsQuery.data == null ? (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <Text c={settingsQuery.isError ? "red" : "dimmed"} size="sm">
        {settingsQuery.isError
          ? "Could not load settings."
          : "Loading settings…"}
      </Text>
    </Paper>
  ) : (
    <PreferencesForm
      key={JSON.stringify(pick(settingsQuery.data))}
      saved={pick(settingsQuery.data)}
      message={message}
      setMessage={setMessage}
    />
  );
}

function PreferencesForm({
  saved,
  message,
  setMessage,
}: {
  saved: NotificationSettings;
  message: SaveMessage | null;
  setMessage: (message: SaveMessage | null) => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<NotificationSettings>(saved);
  const savedHeartbeat = saved["notifications.heartbeat_url"];
  const [heartbeatInput, setHeartbeatInput] = useState("");
  const [removeHeartbeat, setRemoveHeartbeat] = useState(false);

  const current: NotificationSettings = {
    ...values,
    "notifications.heartbeat_url":
      heartbeatInput.trim() !== ""
        ? heartbeatInput.trim()
        : removeHeartbeat
          ? null
          : savedHeartbeat,
  };
  const changes = Object.fromEntries(
    Object.entries(current).filter(
      ([key, value]) => saved[key as keyof NotificationSettings] !== value,
    ),
  ) as ApplicationSettings;
  const dirty = Object.keys(changes).length > 0;

  const saveMutation = useMutation({
    mutationFn: () => patchApplicationSettingsAsync(changes),
    onSuccess: async () => {
      setMessage({ ok: true, text: "Notification settings saved." });
      await queryClient.invalidateQueries({
        queryKey: applicationSettingsQuery.queryKey,
      });
      // The address comes back masked, so a new one can look the same as the last and not start the form over.
      setHeartbeatInput("");
      setRemoveHeartbeat(false);
    },
    onError: (error) =>
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      }),
  });

  return (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <Stack gap="lg">
        <Box>
          <Text fw={600}>Notification settings</Text>
          <Text size="sm" c="dimmed">
            These apply to every notification action.
          </Text>
        </Box>

        <Stack gap="xs">
          <TextInput
            label="Heartbeat URL"
            description="Sproot opens this address every minute while its automations are running. Point it at a service such as healthchecks.io or Uptime Kuma, which alerts you when the pings stop: after a power cut, a network outage or a crash, when Sproot cannot send anything itself."
            placeholder={
              savedHeartbeat != null && !removeHeartbeat
                ? "Enter a new URL to replace the saved one"
                : "https://hc-ping.com/your-check-id"
            }
            value={heartbeatInput}
            onChange={(event) => setHeartbeatInput(event.currentTarget.value)}
          />
          {savedHeartbeat != null && !removeHeartbeat ? (
            <Group gap="xs">
              <Text size="xs" c="dimmed">
                Pinging {savedHeartbeat}. The full address is not shown again
                after it is saved.
              </Text>
              <Button
                size="compact-xs"
                variant="subtle"
                color="red"
                onClick={() => {
                  setHeartbeatInput("");
                  setRemoveHeartbeat(true);
                }}
              >
                Remove
              </Button>
            </Group>
          ) : (
            <Text size="xs" c="dimmed">
              Leave empty to send no heartbeat.
            </Text>
          )}
        </Stack>

        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Temperatures in messages
          </Text>
          <SegmentedControl
            data={[
              { label: "°C", value: "celsius" },
              { label: "°F", value: "fahrenheit" },
            ]}
            value={values["notifications.temperature_unit"]}
            onChange={(value) =>
              setValues((existing) => ({
                ...existing,
                "notifications.temperature_unit":
                  value === "fahrenheit" ? "fahrenheit" : "celsius",
              }))
            }
            w={160}
          />
        </Stack>

        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
          {(
            Object.keys(DURATION_CHOICES) as (keyof typeof DURATION_CHOICES)[]
          ).map((key) => {
            const choice = DURATION_CHOICES[key];
            const value = values[key];
            const options = [...choice.options];
            if (value != null && !options.includes(value)) {
              options.push(value);
            }
            return (
              <Select
                key={key}
                label={choice.label}
                description={choice.description}
                allowDeselect={false}
                data={[
                  ...options.map((option) => ({
                    value: option,
                    label: option,
                  })),
                  { value: NEVER, label: choice.neverLabel },
                ]}
                value={value ?? NEVER}
                onChange={(selected) =>
                  setValues((existing) => ({
                    ...existing,
                    [key]:
                      selected == null || selected === NEVER ? null : selected,
                  }))
                }
              />
            );
          })}
        </SimpleGrid>

        {message && !(message.ok && dirty) ? (
          <Alert color={message.ok ? "teal" : "red"} variant="light">
            {message.text}
          </Alert>
        ) : null}

        <FormButtons
          positive={
            <Button
              variant="light"
              leftSection={<IconDeviceFloppy size={16} />}
              disabled={!dirty}
              loading={saveMutation.isPending}
              onClick={() => {
                setMessage(null);
                saveMutation.mutate();
              }}
            >
              Save settings
            </Button>
          }
        />
      </Stack>
    </Paper>
  );
}
