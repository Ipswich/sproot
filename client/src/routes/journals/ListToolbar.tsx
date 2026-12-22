import {
  ActionIcon,
  Box,
  Button,
  Collapse,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconFilter, IconPlus, IconTags } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useHasRole } from "../../session/useSession";

interface ListToolbarProps {
  title: string;
  description: string;
  createLabel: string;
  onCreate: () => void;
  onManageTags: () => void;
  sortMenu: ReactNode;
  /** The filters, which are collapsed at first. */
  children: ReactNode;
}

/** The actions, sort and filters above a list of journals or entries. */
export default function ListToolbar({
  title,
  description,
  createLabel,
  onCreate,
  onManageTags,
  sortMenu,
  children,
}: ListToolbarProps) {
  const canEdit = useHasRole("operator");
  const [filtersOpened, filters] = useDisclosure(false);

  return (
    <Paper withBorder shadow="xs" radius="lg" p="lg">
      <Stack gap="md">
        <Box>
          <Text fw={600}>{title}</Text>
          <Text size="sm" c="dimmed">
            {description}
          </Text>
        </Box>
        <Group gap="0.5rem">
          {canEdit ? (
            <>
              <Button
                variant="default"
                leftSection={<IconTags size={18} />}
                onClick={onManageTags}
              >
                Manage Tags
              </Button>
              <Button
                variant="light"
                leftSection={<IconPlus size={18} />}
                onClick={onCreate}
              >
                {createLabel}
              </Button>
            </>
          ) : null}
          <ActionIcon
            size="lg"
            variant="light"
            aria-label="Filter"
            aria-expanded={filtersOpened}
            onClick={filters.toggle}
          >
            <IconFilter size={16} />
          </ActionIcon>
          {sortMenu}
        </Group>
        <Collapse expanded={filtersOpened}>
          <Stack gap="sm">{children}</Stack>
        </Collapse>
      </Stack>
    </Paper>
  );
}
