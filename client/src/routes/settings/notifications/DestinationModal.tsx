import { useState } from "react";
import FormButtons from "../../../components/FormButtons";
import {
  Alert,
  Button,
  Code,
  Group,
  Modal,
  NumberInput,
  PasswordInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { INotificationDestination } from "@sproot/common/notifications/INotificationDestination";
import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import {
  addNotificationDestinationAsync,
  NewNotificationDestination,
  updateNotificationDestinationAsync,
} from "../../../requests/notifications";
import {
  buildServiceUrl,
  SERVICE_URL_HELPERS,
  serviceUrlHelperForScheme,
} from "./serviceUrlHelpers";
import { SEVERITY_OPTIONS } from "./severity";

export interface DestinationModalProps {
  opened: boolean;
  onClose: () => void;
  /** The destination to edit; a new one is created when omitted. */
  destination?: INotificationDestination | undefined;
}

export default function DestinationModal({
  opened,
  onClose,
  destination,
}: DestinationModalProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={destination ? `Edit ${destination.name}` : "Add a destination"}
      size="lg"
      centered
    >
      {opened ? (
        <DestinationForm
          key={destination?.id ?? "new"}
          destination={destination}
          onDone={onClose}
        />
      ) : null}
    </Modal>
  );
}

function DestinationForm({
  destination,
  onDone,
}: {
  destination: INotificationDestination | undefined;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(destination?.name ?? "");
  const [minSeverity, setMinSeverity] = useState<NotificationSeverity>(
    destination?.minSeverity ?? "info",
  );
  const [maxPerHour, setMaxPerHour] = useState<number>(
    destination?.maxPerHour ?? 20,
  );
  const [maxBodyLength, setMaxBodyLength] = useState<number | "">(
    destination?.maxBodyLength ?? "",
  );
  const [enabled, setEnabled] = useState(destination?.enabled ?? true);
  const [replaceUrl, setReplaceUrl] = useState(
    destination == null || destination.status === "needs_reentry",
  );
  const [serviceId, setServiceId] = useState(
    destination == null
      ? SERVICE_URL_HELPERS[0]!.id
      : serviceUrlHelperForScheme(destination.scheme).id,
  );
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const helper =
    SERVICE_URL_HELPERS.find((candidate) => candidate.id === serviceId) ??
    SERVICE_URL_HELPERS[0]!;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const values: Partial<NewNotificationDestination> = {
        name: name.trim(),
        minSeverity,
        maxPerHour,
        maxBodyLength: maxBodyLength === "" ? null : maxBodyLength,
        enabled,
      };
      if (replaceUrl) {
        const built = buildServiceUrl(helper, fields);
        if ("error" in built) {
          throw new Error(built.error);
        }
        values.appriseUrl = built.url;
      }
      if (destination == null) {
        await addNotificationDestinationAsync(
          values as NewNotificationDestination,
        );
      } else {
        await updateNotificationDestinationAsync(destination.id, values);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["notificationDestinations"],
      });
      onDone();
    },
    onError: (err) =>
      setError(err instanceof Error ? err.message : String(err)),
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const problems: string[] = [];
        if (name.trim() === "") {
          problems.push("Give the destination a name.");
        }
        if (replaceUrl) {
          const built = buildServiceUrl(helper, fields);
          if ("error" in built) {
            problems.push(built.error);
          }
        }
        if (problems.length > 0) {
          setError(problems.join(" "));
          return;
        }
        setError(null);
        saveMutation.mutate();
      }}
    >
      <Stack gap="md">
        <TextInput
          label="Name"
          placeholder="Phone"
          maxLength={64}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          data-autofocus
        />

        {destination != null ? (
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Address
            </Text>
            <Group justify="space-between" wrap="nowrap">
              <Code style={{ overflowWrap: "anywhere" }}>
                {destination.maskedUrl}
              </Code>
              {destination.status === "needs_reentry" ? null : (
                <Switch
                  label="Replace"
                  checked={replaceUrl}
                  onChange={(event) => {
                    setReplaceUrl(event.currentTarget.checked);
                    setError(null);
                  }}
                />
              )}
            </Group>
            {destination.status === "needs_reentry" ? (
              <Alert color="orange" variant="light">
                This address can no longer be read, so it must be entered again.
                This happens when ENCRYPTION_KEY changes or a backup is restored
                onto another install.
              </Alert>
            ) : null}
          </Stack>
        ) : null}

        {replaceUrl ? (
          <Stack gap="sm">
            <Select
              label="Service"
              allowDeselect={false}
              data={SERVICE_URL_HELPERS.map((candidate) => ({
                value: candidate.id,
                label: candidate.label,
              }))}
              value={serviceId}
              onChange={(value) => {
                setServiceId(value ?? SERVICE_URL_HELPERS[0]!.id);
                setFields({});
                setError(null);
              }}
            />
            <Text size="sm" c="dimmed">
              {helper.description}
            </Text>
            <SimpleGrid
              cols={{ base: 1, sm: helper.fields.length > 2 ? 2 : 1 }}
            >
              {helper.fields.map((field) => {
                const Input = field.secret ? PasswordInput : TextInput;
                return (
                  <Input
                    key={`${helper.id}-${field.key}`}
                    label={field.label}
                    placeholder={field.placeholder}
                    description={field.description}
                    withAsterisk={field.required}
                    autoComplete="off"
                    value={fields[field.key] ?? ""}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setFields((current) => ({
                        ...current,
                        [field.key]: value,
                      }));
                    }}
                  />
                );
              })}
            </SimpleGrid>
          </Stack>
        ) : null}

        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Select
            label="Minimum severity"
            description="Quieter messages are not sent here."
            allowDeselect={false}
            data={SEVERITY_OPTIONS}
            value={minSeverity}
            onChange={(value) =>
              setMinSeverity((value as NotificationSeverity | null) ?? "info")
            }
          />
          <NumberInput
            label="Per hour, at most"
            description="Further messages are recorded, not sent."
            min={1}
            max={1000}
            allowDecimal={false}
            value={maxPerHour}
            onChange={(value) =>
              setMaxPerHour(typeof value === "number" ? value : 20)
            }
          />
          <NumberInput
            label="Longest message"
            description="Characters. Empty uses the service's usual limit."
            min={32}
            max={10000}
            allowDecimal={false}
            value={maxBodyLength}
            onChange={(value) =>
              setMaxBodyLength(typeof value === "number" ? value : "")
            }
          />
        </SimpleGrid>

        <Switch
          label="Enabled"
          checked={enabled}
          onChange={(event) => setEnabled(event.currentTarget.checked)}
        />

        {error ? (
          <Alert color="red" variant="light" title="Not saved">
            {error}
          </Alert>
        ) : null}

        <FormButtons
          negative={
            <Button variant="default" onClick={onDone}>
              Cancel
            </Button>
          }
          positive={
            <Button type="submit" loading={saveMutation.isPending}>
              Save
            </Button>
          }
        />
      </Stack>
    </form>
  );
}
