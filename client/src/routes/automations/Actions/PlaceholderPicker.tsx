import { useState } from "react";
import {
  Button,
  Popover,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { IconBraces, IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import type {
  NotificationPlaceholder,
  NotificationPlaceholderGroup,
} from "@sproot/common/api/v2/Schemas";
import { NOTIFICATION_PLACEHOLDER_GROUPS } from "@sproot/common/notifications/NotificationPlaceholder";
import { getNotificationPlaceholdersAsync } from "../../../requests/notifications";

const GROUP_LABELS: Record<NotificationPlaceholderGroup, string> = {
  message: "Message",
  episode: "Times",
  conditions: "This automation's conditions",
  trigger: "When it triggered",
  resolve: "When it resolved",
  sensors: "Sensor readings",
  outputs: "Outputs",
};

/** A searchable list of the placeholders for one automation; picking one passes it to `onPick`. */
export default function PlaceholderPicker({
  automationId,
  onPick,
}: {
  automationId: number;
  onPick: (placeholder: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState("");
  const placeholdersQuery = useQuery({
    queryKey: ["notificationPlaceholders", automationId],
    queryFn: () => getNotificationPlaceholdersAsync(automationId),
    enabled: opened,
  });

  const term = search.trim().toLowerCase();
  const matches = (placeholdersQuery.data ?? []).filter(
    (entry) =>
      term === "" ||
      entry.label.toLowerCase().includes(term) ||
      entry.placeholder.toLowerCase().includes(term),
  );
  const groups = NOTIFICATION_PLACEHOLDER_GROUPS.map((group) => ({
    group,
    entries: matches.filter((entry) => entry.group === group),
  })).filter(({ entries }) => entries.length > 0);

  const pick = (entry: NotificationPlaceholder) => {
    onPick(entry.placeholder);
    setOpened(false);
    setSearch("");
  };

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      width={340}
      shadow="md"
      trapFocus
    >
      <Popover.Target>
        <Button
          size="xs"
          variant="light"
          leftSection={<IconBraces size={14} />}
          onClick={() => setOpened((current) => !current)}
        >
          Insert value
        </Button>
      </Popover.Target>
      <Popover.Dropdown p="xs">
        <Stack gap="xs">
          <TextInput
            size="xs"
            placeholder="Search"
            leftSection={<IconSearch size={14} />}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") {
                return;
              }
              event.preventDefault();
              const first = groups[0]?.entries[0];
              if (first != null) {
                pick(first);
              }
            }}
          />
          <ScrollArea.Autosize mah={320} type="auto">
            {placeholdersQuery.isLoading ? (
              <Text size="sm" c="dimmed">
                Loading…
              </Text>
            ) : groups.length === 0 ? (
              <Text size="sm" c="dimmed">
                Nothing matches.
              </Text>
            ) : (
              <Stack gap="sm">
                {groups.map(({ group, entries }) => (
                  <Stack gap={2} key={group}>
                    <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                      {GROUP_LABELS[group]}
                    </Text>
                    {entries.map((entry) => (
                      <PlaceholderOption
                        key={entry.placeholder}
                        entry={entry}
                        onPick={() => pick(entry)}
                      />
                    ))}
                  </Stack>
                ))}
              </Stack>
            )}
          </ScrollArea.Autosize>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function PlaceholderOption({
  entry,
  onPick,
}: {
  entry: NotificationPlaceholder;
  onPick: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onPick}
      px="xs"
      py={4}
      style={{ borderRadius: "var(--mantine-radius-sm)" }}
      className="placeholder-option"
    >
      <Text size="sm">{entry.label}</Text>
      <Text size="xs" c="dimmed">
        {entry.description}
      </Text>
    </UnstyledButton>
  );
}
