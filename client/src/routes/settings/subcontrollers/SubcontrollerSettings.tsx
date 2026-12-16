import { useEffect, useState } from "react";
import { getSubcontrollerAsync } from "@sproot/sproot-client/src/requests/requests_v2";
import {
  ActionIcon,
  Box,
  Button,
  Group,
  Menu,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import EditTable from "@sproot/sproot-client/src/routes/settings/subcontrollers/EditTable";
import { useQuery } from "@tanstack/react-query";
import { ISubcontroller } from "@sproot/common/system/ISubcontroller";
import {
  IconSortAscending,
  IconSortDescending,
  IconUsb,
} from "@tabler/icons-react";
import SetupESP32Modal, { SetupTarget } from "./SetupESP32Modal";

export default function SubcontrollerSettings() {
  const [setup, setSetup] = useState<{
    opened: boolean;
    target?: SetupTarget | undefined;
    flash: boolean;
  }>({ opened: false, flash: true });

  const [subcontrollers, setSubcontrollers] = useState([] as ISubcontroller[]);
  const [isStale, setIsStale] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "id">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const subcontrollerQuery = useQuery({
    queryKey: ["subcontrollers"],
    queryFn: async () => {
      return await getSubcontrollerAsync();
    },
    refetchInterval: 60000,
  });

  const updateData = async () => {
    await subcontrollerQuery.refetch().then((response) => {
      setSubcontrollers(
        response.data?.recognized.map((sdb) => {
          return {
            hostName: sdb.hostName,
            id: sdb.id,
            name: sdb.name,
          };
        }) ?? [],
      );
    });
  };

  useEffect(() => {
    updateData();
    setIsStale(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStale]);

  return (
    <Stack gap="lg">
      <SetupESP32Modal
        opened={setup.opened}
        target={setup.target}
        flashByDefault={setup.flash}
        onClose={() => setSetup((current) => ({ ...current, opened: false }))}
        onAdopted={() => setIsStale(true)}
      />
      <Paper withBorder shadow="xs" radius="lg" p="lg">
        <Group justify="space-between" align="center" gap="md" wrap="wrap">
          <Box>
            <Text fw={600}>Subcontroller Configuration</Text>
            <Text size="sm" c="dimmed">
              Set up ESP32 subcontrollers over USB, rename them, and check their
              connections.
            </Text>
          </Box>
          <Group gap="sm">
            <Button
              variant="light"
              leftSection={<IconUsb size={18} />}
              onClick={() => setSetup({ opened: true, flash: true })}
            >
              Set up ESP32
            </Button>
            <Menu withinPortal={false} position="bottom-end">
              <Menu.Target>
                <ActionIcon size="lg" variant="light">
                  {sortDir === "asc" ? (
                    <IconSortAscending size={16} />
                  ) : (
                    <IconSortDescending size={16} />
                  )}
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  onClick={() => {
                    if (sortBy === "name") {
                      setSortDir((current) =>
                        current === "asc" ? "desc" : "asc",
                      );
                    } else {
                      setSortBy("name");
                      setSortDir("asc");
                    }
                  }}
                >
                  Name{" "}
                  {sortBy === "name" ? (sortDir === "asc" ? " ↑" : " ↓") : null}
                </Menu.Item>
                <Menu.Item
                  onClick={() => {
                    if (sortBy === "id") {
                      setSortDir((current) =>
                        current === "asc" ? "desc" : "asc",
                      );
                    } else {
                      setSortBy("id");
                      setSortDir("desc");
                    }
                  }}
                >
                  Create Date{" "}
                  {sortBy === "id" ? (sortDir === "asc" ? " ↑" : " ↓") : null}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </Paper>
      <Paper withBorder shadow="xs" radius="lg" p="md">
        <EditTable
          subcontrollers={subcontrollers}
          setIsStale={setIsStale}
          sortBy={sortBy}
          sortDir={sortDir}
          onSetUp={(device, options) =>
            setSetup({ opened: true, target: device, flash: options.flash })
          }
        />
      </Paper>
    </Stack>
  );
}
