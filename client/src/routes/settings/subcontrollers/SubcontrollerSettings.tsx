import { Button, Paper, Stack } from "@mantine/core";
import { IconUsb } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import SortMenu from "../../../components/SortMenu";
import { subcontrollersQuery } from "../../../requests/subcontrollers";
import { CREATED_SORT, NAME_SORT, type NamedItemSort } from "../../common/sort";
import SettingsHeader from "../shared/SettingsHeader";
import EditTable from "./EditTable";
import SetupESP32Modal, { type SetupTarget } from "./SetupESP32Modal";

export default function SubcontrollerSettings() {
  const [setup, setSetup] = useState<{
    opened: boolean;
    target?: SetupTarget | undefined;
    flash: boolean;
  }>({ opened: false, flash: true });

  const queryClient = useQueryClient();
  const [sort, setSort] = useState<NamedItemSort>({
    by: "name",
    direction: "asc",
  });
  const devicesQuery = useQuery({
    ...subcontrollersQuery,
    refetchInterval: 60000,
  });
  const reloadSubcontrollers = () =>
    queryClient.invalidateQueries({ queryKey: subcontrollersQuery.queryKey });

  return (
    <Stack gap="lg">
      <SetupESP32Modal
        opened={setup.opened}
        target={setup.target}
        flashByDefault={setup.flash}
        onClose={() => setSetup((current) => ({ ...current, opened: false }))}
        onAdopted={reloadSubcontrollers}
      />
      <SettingsHeader
        title="Subcontroller Configuration"
        description="Set up ESP32 subcontrollers over USB, rename them, and check their connections."
      >
        <Button
          variant="light"
          leftSection={<IconUsb size={18} />}
          onClick={() => setSetup({ opened: true, flash: true })}
        >
          Set up ESP32
        </Button>
        <SortMenu
          options={[NAME_SORT, CREATED_SORT]}
          sort={sort}
          onChange={setSort}
        />
      </SettingsHeader>
      <RequestErrorAlert
        title="Could not load the subcontrollers"
        error={devicesQuery.error}
      />
      <Paper withBorder shadow="xs" radius="lg" p="md">
        <EditTable
          subcontrollers={devicesQuery.data?.recognized ?? []}
          onChanged={reloadSubcontrollers}
          sort={sort}
          onSetUp={(device, options) =>
            setSetup({ opened: true, target: device, flash: options.flash })
          }
        />
      </Paper>
    </Stack>
  );
}
