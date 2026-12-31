import { Button, Paper, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconMapPin, IconPlus } from "@tabler/icons-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import FormModal from "../../../components/FormModal";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import SortMenu from "../../../components/SortMenu";
import EditablesTable from "../../common/EditablesTable";
import {
  CREATED_SORT,
  NAME_SORT,
  type NamedItem,
  type NamedItemSort,
} from "../../common/sort";
import DeviceZonesModal from "./DeviceZonesModal";
import SettingsHeader from "./SettingsHeader";
import { useHasRole } from "../../../session/useSession";

interface DeviceSettingsProps<T extends NamedItem> {
  kind: "Output" | "Sensor";
  description: string;
  devicesQuery: UseQueryResult<T[] | Record<string, T>>;
  /** Renders the form for this device, or for a new one, which calls `onDone` once it has saved or deleted it. */
  renderForm: (device: T | undefined, onDone: () => void) => ReactNode;
}

/** A page that lists devices, with dialogs to add and edit them and to manage their zones. */
export default function DeviceSettings<T extends NamedItem>({
  kind,
  description,
  devicesQuery,
  renderForm,
}: DeviceSettingsProps<T>) {
  const isAdmin = useHasRole("admin");
  const [sort, setSort] = useState<NamedItemSort>({
    by: "name",
    direction: "asc",
  });
  const [zonesOpened, zones] = useDisclosure(false);
  const [formOpened, form] = useDisclosure(false);
  const [selected, setSelected] = useState<T>();

  const openForm = (device?: T) => {
    setSelected(device);
    form.open();
  };

  return (
    <Stack gap="lg">
      <DeviceZonesModal modalOpened={zonesOpened} closeModal={zones.close} />
      <FormModal
        opened={formOpened}
        onClose={form.close}
        title={`${selected ? "Edit" : "Add"} ${kind}`}
      >
        {renderForm(selected, form.close)}
      </FormModal>
      <SettingsHeader title={`${kind} Configuration`} description={description}>
        {isAdmin ? (
          <>
            <Button
              variant="default"
              leftSection={<IconMapPin size={18} />}
              onClick={zones.open}
            >
              Manage Zones
            </Button>
            <Button
              variant="light"
              leftSection={<IconPlus size={18} />}
              onClick={() => openForm()}
            >
              Add {kind}
            </Button>
          </>
        ) : null}
        <SortMenu
          options={[NAME_SORT, CREATED_SORT]}
          sort={sort}
          onChange={setSort}
        />
      </SettingsHeader>
      <RequestErrorAlert
        title={`Could not load the ${kind.toLowerCase()}s`}
        error={devicesQuery.error}
      />
      <Paper withBorder shadow="xs" radius="lg" p="md">
        <EditablesTable
          editables={Object.values(devicesQuery.data ?? {})}
          sort={sort}
          onEditClick={isAdmin ? openForm : undefined}
        />
      </Paper>
    </Stack>
  );
}
