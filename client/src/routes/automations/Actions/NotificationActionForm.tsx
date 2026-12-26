import { SyntheticEvent, useRef, useState } from "react";
import FormButtons from "../../../components/FormButtons";
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Divider,
  Group,
  MultiSelect,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { SDBNotificationAction } from "@sproot/database/SDBNotificationAction";
import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import {
  addNotificationActionAsync,
  getNotificationDestinationsAsync,
  getNotificationStatusAsync,
  NotificationActionSettings,
  NotificationPreviewKind,
  renderNotificationPreviewAsync,
  updateNotificationActionAsync,
} from "../../../requests/notifications";
import { SEVERITY_OPTIONS } from "../../settings/notifications/severity";
import DurationSecondsInput from "./DurationSecondsInput";
import PlaceholderPicker from "./PlaceholderPicker";
import { MissingPlaceholdersAlert } from "./MissingPlaceholders";

type TemplateField = "subject" | "content" | "resolveContent";

const DEFAULTS: NotificationActionSettings = {
  subject: "",
  content: "",
  resolveContent: null,
  severity: "warning",
  notifyOnResolve: true,
  triggerDelaySeconds: 0,
  resolveDelaySeconds: 60,
  cooldownSeconds: 300,
  renotifySeconds: null,
  destinationIds: [],
};

function settingsOf(
  action: SDBNotificationAction | undefined,
): NotificationActionSettings {
  if (action == null) {
    return DEFAULTS;
  }
  const { id: _id, automationId: _automationId, ...settings } = action;
  return settings;
}

export interface NotificationActionFormProps {
  automationId: number;
  /** The action to edit; a new one is added when omitted. */
  action?: SDBNotificationAction;
  onSaved: () => void;
  onCancel?: () => void;
}

/** Adds or edits a notification action: its message templates, destinations and timing. */
export default function NotificationActionForm({
  automationId,
  action,
  onSaved,
  onCancel,
}: NotificationActionFormProps) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<NotificationActionSettings>(() =>
    settingsOf(action),
  );
  const [error, setError] = useState<string | null>(null);
  const [previewKind, setPreviewKind] =
    useState<NotificationPreviewKind>("triggered");
  const subjectRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const resolveContentRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<TemplateField>("content");
  const cursors = useRef<Record<TemplateField, number | null>>({
    subject: null,
    content: null,
    resolveContent: null,
  });

  const set = <K extends keyof NotificationActionSettings>(
    key: K,
    value: NotificationActionSettings[K],
  ) => setValues((current) => ({ ...current, [key]: value }));

  const destinationsQuery = useQuery({
    queryKey: ["notificationDestinations"],
    queryFn: () => getNotificationDestinationsAsync(),
  });
  const statusQuery = useQuery({
    queryKey: ["notificationStatus"],
    queryFn: () => getNotificationStatusAsync(),
  });

  const [debouncedPreview] = useDebouncedValue(
    {
      subject: values.subject,
      content: values.content,
      resolveContent: values.resolveContent?.trim()
        ? values.resolveContent
        : null,
      kind: previewKind,
    },
    400,
  );
  const previewQuery = useQuery({
    queryKey: [
      "notificationPreview",
      automationId,
      action?.id,
      debouncedPreview,
    ],
    queryFn: () =>
      renderNotificationPreviewAsync({
        automationId,
        ...(action == null ? {} : { notificationActionId: action.id }),
        ...debouncedPreview,
      }),
    enabled:
      debouncedPreview.subject.trim() !== "" &&
      debouncedPreview.content.trim() !== "",
    retry: false,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const settings = {
        ...values,
        subject: values.subject.trim(),
        content: values.content.trim(),
        resolveContent: values.resolveContent?.trim()
          ? values.resolveContent.trim()
          : null,
      };
      if (action == null) {
        await addNotificationActionAsync(automationId, settings);
      } else {
        await updateNotificationActionAsync(action.id, settings);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["notificationActions", automationId],
      });
      if (action == null) {
        setValues(DEFAULTS);
      }
      onSaved();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : String(err)),
  });

  const trackCursor = (
    event: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const field = event.currentTarget.name as TemplateField;
    lastField.current = field;
    cursors.current[field] = event.currentTarget.selectionStart;
  };

  const insert = (placeholder: string) => {
    const field = lastField.current;
    const text =
      (field === "resolveContent" ? values.resolveContent : values[field]) ??
      "";
    const at = cursors.current[field] ?? text.length;
    const next = `${text.slice(0, at)}${placeholder}${text.slice(at)}`;
    set(field, next);
    cursors.current[field] = at + placeholder.length;
    requestAnimationFrame(() => {
      const element =
        field === "subject"
          ? subjectRef.current
          : field === "content"
            ? contentRef.current
            : resolveContentRef.current;
      element?.focus();
      element?.setSelectionRange(
        at + placeholder.length,
        at + placeholder.length,
      );
    });
  };

  const destinations = destinationsQuery.data ?? [];
  const deliveryOff = statusQuery.data != null && !statusQuery.data.enabled;

  const saveButton = (
    <Button
      type="submit"
      loading={saveMutation.isPending}
      fullWidth={onCancel == null}
    >
      {action == null ? "Save Action" : "Save changes"}
    </Button>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        if (values.subject.trim() === "" || values.content.trim() === "") {
          setError("Write a subject and a message.");
          return;
        }
        saveMutation.mutate();
      }}
    >
      <Stack gap="md">
        <Paper withBorder radius="md" p="md">
          <Stack gap="sm">
            <Group justify="space-between">
              <Text fw={500}>Message</Text>
              <PlaceholderPicker automationId={automationId} onPick={insert} />
            </Group>
            <Text size="xs" c="dimmed">
              Insert value adds live data, such as a sensor reading, where the
              cursor is. A message without any gets the condition values added
              at the end.
            </Text>
            <TextInput
              ref={subjectRef}
              label="Subject"
              placeholder="Frost risk in {{automation.name}}"
              maxLength={128}
              value={values.subject}
              onChange={(event) => set("subject", event.currentTarget.value)}
              name="subject"
              onSelect={trackCursor}
              onBlur={trackCursor}
              onFocus={trackCursor}
            />
            <Textarea
              ref={contentRef}
              label="Message"
              placeholder="The bench is at {{sensor:1.temperature}}."
              minRows={3}
              autosize
              maxLength={4000}
              value={values.content}
              onChange={(event) => set("content", event.currentTarget.value)}
              name="content"
              onSelect={trackCursor}
              onBlur={trackCursor}
              onFocus={trackCursor}
            />
            <Checkbox
              label="Write a separate message for when it resolves"
              checked={values.resolveContent != null}
              onChange={(event) => {
                set("resolveContent", event.currentTarget.checked ? "" : null);
                cursors.current.resolveContent = null;
                if (lastField.current === "resolveContent") {
                  lastField.current = "content";
                }
              }}
            />
            {values.resolveContent != null ? (
              <Textarea
                ref={resolveContentRef}
                label="Resolve message"
                placeholder="Back to {{sensor:1.temperature}} after {{duration}}."
                minRows={2}
                autosize
                maxLength={4000}
                value={values.resolveContent}
                onChange={(event) =>
                  set("resolveContent", event.currentTarget.value)
                }
                name="resolveContent"
                onSelect={trackCursor}
                onBlur={trackCursor}
                onFocus={trackCursor}
              />
            ) : null}
            {previewQuery.data &&
            previewQuery.data.missingPlaceholders.length > 0 ? (
              <MissingPlaceholdersAlert
                placeholders={previewQuery.data.missingPlaceholders}
              />
            ) : null}
            <Paper
              withBorder
              radius="sm"
              p="sm"
              bg="var(--mantine-color-default-hover)"
            >
              <Stack gap={6}>
                <Group justify="space-between" wrap="wrap">
                  <Text size="sm" fw={500}>
                    Preview with current readings
                  </Text>
                  <SegmentedControl
                    size="xs"
                    data={[
                      { value: "triggered", label: "Triggered" },
                      { value: "renotify", label: "Reminder" },
                      { value: "resolved", label: "Resolved" },
                    ]}
                    value={previewKind}
                    onChange={(value) =>
                      setPreviewKind(value as NotificationPreviewKind)
                    }
                  />
                </Group>
                {previewQuery.data ? (
                  <>
                    <Text size="sm" fw={600}>
                      {previewQuery.data.title}
                    </Text>
                    <Text size="sm" style={{ whiteSpace: "pre-line" }}>
                      {previewQuery.data.body}
                    </Text>
                  </>
                ) : (
                  <Text size="sm" c={previewQuery.isError ? "red" : "dimmed"}>
                    {previewQuery.isError
                      ? previewQuery.error.message
                      : "Write a subject and message to see a preview."}
                  </Text>
                )}
              </Stack>
            </Paper>
          </Stack>
        </Paper>

        <Paper withBorder radius="md" p="md">
          <Stack gap="sm">
            <Text fw={500}>Where it goes</Text>
            <Text size="xs" c="dimmed">
              It always appears in the app. Pick destinations to also send it to
              your phone, a chat, email or SMS.{" "}
              <Anchor component={Link} to="/settings/notifications" size="xs">
                Manage destinations
              </Anchor>
            </Text>
            {deliveryOff ? (
              <Alert color="gray" variant="light">
                Outbound delivery is off on this server, so nothing is sent to
                destinations.
              </Alert>
            ) : null}
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <MultiSelect
                label="Destinations"
                placeholder={
                  values.destinationIds.length > 0
                    ? undefined
                    : destinations.length === 0
                      ? "None set up yet"
                      : "In the app only"
                }
                data={destinations.map((destination) => ({
                  value: String(destination.id),
                  label: destination.enabled
                    ? destination.name
                    : `${destination.name} (disabled)`,
                }))}
                value={values.destinationIds.map(String)}
                onChange={(selected) =>
                  set("destinationIds", selected.map(Number))
                }
                clearable
              />
              <Select
                label="Severity"
                description="Destinations can skip quieter messages."
                allowDeselect={false}
                data={SEVERITY_OPTIONS}
                value={values.severity}
                onChange={(value) =>
                  set(
                    "severity",
                    (value as NotificationSeverity | null) ?? "warning",
                  )
                }
              />
            </SimpleGrid>
          </Stack>
        </Paper>

        <Paper withBorder radius="md" p="md">
          <Stack gap="sm">
            <Text fw={500}>Timing</Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <DurationSecondsInput
                label="Wait before notifying"
                description="The conditions must hold this long first."
                value={values.triggerDelaySeconds}
                onChange={(seconds) => set("triggerDelaySeconds", seconds)}
                maxSeconds={86400}
              />
              <DurationSecondsInput
                label="Quiet time between notifications"
                description="Another trigger within this time waits."
                value={values.cooldownSeconds}
                onChange={(seconds) => set("cooldownSeconds", seconds)}
                maxSeconds={86400}
              />
            </SimpleGrid>
            <Divider />
            <Switch
              withThumbIndicator={false}
              label="Notify when it resolves"
              checked={values.notifyOnResolve}
              onChange={(event) =>
                set("notifyOnResolve", event.currentTarget.checked)
              }
            />
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <DurationSecondsInput
                label="Resolved once clear for"
                description="Brief recoveries do not count."
                value={values.resolveDelaySeconds}
                onChange={(seconds) => set("resolveDelaySeconds", seconds)}
                maxSeconds={86400}
              />
              <Stack gap={6}>
                <Switch
                  withThumbIndicator={false}
                  label="Remind while it stays active"
                  checked={values.renotifySeconds != null}
                  onChange={(event) =>
                    set(
                      "renotifySeconds",
                      event.currentTarget.checked ? 3600 : null,
                    )
                  }
                />
                {values.renotifySeconds != null ? (
                  <DurationSecondsInput
                    label="Remind every"
                    value={values.renotifySeconds}
                    onChange={(seconds) => set("renotifySeconds", seconds)}
                    minSeconds={60}
                    maxSeconds={604800}
                  />
                ) : null}
              </Stack>
            </SimpleGrid>
          </Stack>
        </Paper>

        {error ? (
          <Alert color="red" variant="light" title="Not saved">
            {error}
          </Alert>
        ) : null}

        {onCancel ? (
          <FormButtons
            negative={
              <Button variant="default" onClick={onCancel}>
                Cancel
              </Button>
            }
            positive={saveButton}
          />
        ) : (
          saveButton
        )}
      </Stack>
    </form>
  );
}
