import { Button, Paper, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ISubcontroller } from "@sproot/common/system/ISubcontroller";
import { IconUsb } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import FormModal from "../../../components/FormModal";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import SortMenu from "../../../components/SortMenu";
import { subcontrollersQuery } from "../../../requests/subcontrollers";
import { CREATED_SORT, NAME_SORT, type NamedItemSort } from "../../common/sort";
import EditablesTable from "../../common/EditablesTable";
import SettingsHeader from "../shared/SettingsHeader";
import { ConnectionStatusIndicator } from "./ConnectionStatusPanel";
import SubcontrollerForm from "./SubcontrollerForm";
import SetupESP32Modal from "./SetupESP32Modal";
import type { SetupTarget } from "./setup/setupPlan";
import { useHasRole } from "../../../session/useSession";

export default function SubcontrollerSettings() {
  const isAdmin = useHasRole("admin");
  const [setup, setSetup] = useState<{
    opened: boolean;
    target?: SetupTarget | undefined;
    flash: boolean;
  }>({ opened: false, flash: true });

  const [sort, setSort] = useState<NamedItemSort>({
    by: "name",
    direction: "asc",
  });
  const devicesQuery = useQuery({
    ...subcontrollersQuery,
    refetchInterval: 60000,
  });
  const [formOpened, form] = useDisclosure(false);
  const [selected, setSelected] = useState<ISubcontroller>();

  return (
    <Stack gap="lg">
      <SetupESP32Modal
        opened={setup.opened}
        target={setup.target}
        flashByDefault={setup.flash}
        onClose={() => setSetup((current) => ({ ...current, opened: false }))}
      />
      <FormModal
        size="md"
        opened={formOpened}
        onClose={form.close}
        title="Edit Subcontroller"
      >
        {selected ? (
          <SubcontrollerForm
            key={selected.id}
            subcontroller={selected}
            onDone={form.close}
            onSetUp={({ flash }) => {
              form.close();
              setSetup({ opened: true, target: selected, flash });
            }}
          />
        ) : null}
      </FormModal>
      <SettingsHeader
        title="Subcontroller Configuration"
        description="Set up ESP32 subcontrollers over USB, rename them, and check their connections."
      >
        {isAdmin ? (
          <Button
            variant="light"
            leftSection={<IconUsb size={18} />}
            onClick={() => setSetup({ opened: true, flash: true })}
          >
            Set up ESP32
          </Button>
        ) : null}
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
        <EditablesTable
          editables={devicesQuery.data?.recognized ?? []}
          sort={sort}
          onEditClick={
            isAdmin
              ? (subcontroller) => {
                  setSelected(subcontroller);
                  form.open();
                }
              : undefined
          }
          renderLeft={({ id }) => <ConnectionStatusIndicator id={id} />}
        />
      </Paper>
    </Stack>
  );
}
