import {
  Modal,
  TextInput,
  Group,
  Button,
  ColorInput,
  ColorPicker,
  Paper,
  ScrollArea,
  NumberInput,
  Select,
  Input,
  Stack,
  Text,
} from "@mantine/core";
import { Fragment, useState } from "react";
import { getDeviceZonesAsync } from "../../../requests/deviceZones";
import {
  deleteOutputAsync,
  updateOutputAsync,
} from "../../../requests/outputs";
import { getSubcontrollerAsync } from "../../../requests/subcontrollers";
import { useDisclosure } from "@mantine/hooks";
import { useForm } from "@mantine/form";
import EditablesTable from "@sproot/sproot-client/src/routes/common/EditablesTable";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import PCA9685Form from "@sproot/sproot-client/src/routes/settings/outputs/forms/PCA9685Form";
import { OutputFormValues } from "@sproot/sproot-client/src/routes/settings/outputs/OutputSettings";
import { DefaultColors } from "@sproot/common/utility/Constants";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRevalidator } from "react-router-dom";
import TPLinkSmartPlugForm from "./forms/TPLinkSmartPlugForm";
import GroupedOutputForm from "./forms/OutputGroupForm";
import { Models } from "@sproot/common/outputs/Models";
import ESP32_PCA9685Form from "./forms/ESP32_PCA9685Form";
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";
import { useMediaQuery } from "@mantine/hooks";

interface EditTableProps {
  outputs: Record<string, IOutputBase>;
  supportedModels: Record<string, string>;
  setIsStale: (isStale: boolean) => void;
  sortBy?: "name" | "id";
  sortDir?: "asc" | "desc";
}

export default function EditTable({
  outputs,
  supportedModels,
  setIsStale,
  sortBy,
  sortDir,
}: EditTableProps) {
  const isMobile = useMediaQuery("(max-width: 48em)");
  const revalidator = useRevalidator();
  const [selectedOutput, setSelectedOutput] = useState({} as IOutputBase);
  const [shouldResetAfterClose, setShouldResetAfterClose] = useState(false);
  const [modalOpened, { open: openModal, close: closeModal }] =
    useDisclosure(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const subcontrollersQuery = useQuery({
    queryKey: ["get-subcontrollers"],
    queryFn: () => getSubcontrollerAsync(),
    refetchOnWindowFocus: false,
    refetchInterval: 60000,
  });

  const zoneQuery = useQuery({
    queryKey: ["get-device-zones"],
    queryFn: () => getDeviceZonesAsync(),
    refetchOnWindowFocus: false,
    refetchInterval: 60000,
  });

  const updateOutputMutation = useMutation({
    mutationFn: async (newOutputValues: IOutputBase) => {
      if (newOutputValues.subcontrollerId != undefined) {
        newOutputValues.subcontrollerId = parseInt(
          String(newOutputValues.subcontrollerId),
        );
      }
      newOutputValues.pin = String(newOutputValues.pin);
      const updated = await updateOutputAsync(newOutputValues);

      if (newOutputValues.model === Models.OUTPUT_GROUP) {
        const selectedChildIds =
          (newOutputValues as unknown as OutputFormValues).groupedOutputIds ??
          [];

        const children = Object.values(outputs).filter(
          (o) => o.model !== Models.OUTPUT_GROUP,
        );

        await Promise.all(
          children.map(async (child) => {
            const shouldBeChild = selectedChildIds.includes(child.id as number);
            if (shouldBeChild && child.parentOutputId !== newOutputValues.id) {
              await updateOutputAsync({
                ...child,
                parentOutputId: newOutputValues.id,
              } as unknown as IOutputBase);
            } else if (
              !shouldBeChild &&
              child.parentOutputId === newOutputValues.id
            ) {
              await updateOutputAsync({
                ...child,
                parentOutputId: null,
              } as unknown as IOutputBase);
            }
          }),
        );
      }

      return updated;
    },
    onSettled: () => {
      revalidator.revalidate();
      setIsStale(true);
    },
  });

  const deleteOutputMutation = useMutation({
    mutationFn: async (id: number) => {
      await deleteOutputAsync(id);
    },
    onSettled: () => {
      revalidator.revalidate();
      setIsStale(true);
    },
  });

  const updateOutputForm = useForm({
    initialValues: {
      id: selectedOutput.id,
      name: selectedOutput.name,
      color: selectedOutput.color,
      model: selectedOutput.model,
      subcontrollerId: selectedOutput.subcontrollerId,
      address: selectedOutput.address,
      pin: selectedOutput.pin,
      isPwm: selectedOutput.isPwm,
      isInvertedPwm: selectedOutput.isInvertedPwm,
      automationTimeout: selectedOutput.automationTimeout,
      failsafeValue: selectedOutput.failsafeValue,
      deviceZoneId: selectedOutput.deviceZoneId,
      groupedOutputIds: [],
    } as OutputFormValues,
    validate: {
      id: (value: number | undefined) =>
        value || value != selectedOutput.id
          ? null
          : "ID must match selected output",
      name: (value: string) =>
        !value || (value.length > 0 && value.length <= 64)
          ? null
          : "Name must be between 1 and 64 characters",
      color: (value: string) =>
        !value || (value.length > 0 && value.length <= 7)
          ? null
          : "Color must be a valid hex color",
      model: (value: string) =>
        value.length > 0 && value.length <= 64
          ? null
          : "Model must be between 1 and 64 characters",
      subcontrollerId: (value: number | undefined) => {
        if (updateOutputForm.values.model === Models.ESP32_PCA9685) {
          return subcontrollersQuery.data?.recognized.some(
            (dev) => dev.id === parseInt(String(value)),
          )
            ? null
            : "Must be a valid subcontroller";
        } else {
          return null;
        }
      },
      address: (value: string) => {
        if (updateOutputForm.values.model === Models.OUTPUT_GROUP) {
          return null;
        }
        return value && value.length <= 64
          ? null
          : "Address must be between 1 and 64 characters";
      },
      pin: (value: string) =>
        value != null && value != undefined ? null : "Pin must be defined",
      isPwm: (value: boolean) =>
        value === true || value === false ? null : "Must be true or false",
      isInvertedPwm: (value: boolean) =>
        value === true || value === false ? null : "Must be true or false",
      automationTimeout: (value: number | undefined) =>
        value != null && value != undefined && value >= 0 && value <= 999999999
          ? null
          : "Must be between 0 and 99999999",
      deviceZoneId: (value: number | null | undefined) =>
        value == null || value > 0 ? null : "Zone must be a positive integer",
      failsafeValue: (value: number | null | undefined) =>
        value == null || (Number.isInteger(value) && value >= 0 && value <= 100)
          ? null
          : "Must be between 0 and 100",
    },
  });

  const editTableOnClick = function (output: IOutputBase) {
    setShouldResetAfterClose(false);
    setSelectedOutput(output);
    updateOutputForm.setFieldValue("name", output.name ?? "");
    updateOutputForm.setFieldValue("color", output.color);
    updateOutputForm.setFieldValue("model", output.model);
    updateOutputForm.setFieldValue(
      "subcontrollerId",
      output.subcontrollerId ?? undefined,
    );
    updateOutputForm.setFieldValue("address", output.address);
    updateOutputForm.setFieldValue("id", output.id);
    updateOutputForm.setFieldValue("pin", output.pin);
    updateOutputForm.setFieldValue("isPwm", output.isPwm);
    updateOutputForm.setFieldValue("isInvertedPwm", output.isInvertedPwm);
    updateOutputForm.setFieldValue(
      "automationTimeout",
      output.automationTimeout,
    );
    updateOutputForm.setFieldValue("deviceZoneId", output.deviceZoneId ?? null);
    updateOutputForm.setFieldValue("failsafeValue", output.failsafeValue);
    // populate groupedOutputIds for group edits
    if (output.model === Models.OUTPUT_GROUP) {
      const childIds = Object.values(outputs)
        .filter((o) => o.parentOutputId === output.id)
        .map((o) => o.id as number);
      updateOutputForm.setFieldValue("groupedOutputIds", childIds);
    } else {
      updateOutputForm.setFieldValue("groupedOutputIds", undefined);
    }
    openModal();
  };

  return (
    <Fragment>
      <Modal
        overlayProps={{
          backgroundOpacity: 0.55,
          blur: 3,
        }}
        fullScreen={isMobile}
        scrollAreaComponent={ScrollArea.Autosize}
        centered
        size="lg"
        padding={isMobile ? "md" : "lg"}
        opened={modalOpened}
        onExitTransitionEnd={() => {
          if (!shouldResetAfterClose) return;
          setSelectedOutput({} as IOutputBase);
          updateOutputForm.reset();
          setShouldResetAfterClose(false);
        }}
        onClose={() => {
          setShouldResetAfterClose(true);
          closeModal();
        }}
        title="Edit Output"
      >
        <form
          onSubmit={updateOutputForm.onSubmit(async (values) => {
            setIsUpdating(true);
            await updateOutputMutation.mutateAsync(values as IOutputBase);
            setIsUpdating(false);
            setShouldResetAfterClose(true);
            closeModal();
          })}
        >
          <TextInput
            type="hidden"
            required
            {...updateOutputForm.getInputProps("id")}
          />
          <Stack gap="sm">
            <Paper withBorder radius="lg" p={isMobile ? "sm" : "md"}>
              <Stack gap="xs">
                <Text fw={600}>{selectedOutput.name ?? "Output details"}</Text>
                <Text size="sm" c="dimmed">
                  Update hardware mapping, timing behavior, and output grouping
                  for this device.
                </Text>
              </Stack>
            </Paper>
            <Paper withBorder radius="md" p="sm">
              <Stack gap="sm">
                <TextInput
                  maxLength={64}
                  label="Name"
                  placeholder={selectedOutput.name || ""}
                  {...updateOutputForm.getInputProps("name")}
                />
                <Select
                  label="Model"
                  data={Object.keys(supportedModels).map((key) => {
                    return { value: key, label: supportedModels[key]! };
                  })}
                  required
                  {...updateOutputForm.getInputProps("model")}
                  disabled
                />
                {updateOutputForm.values.model !== Models.OUTPUT_GROUP ? (
                  <NumberInput
                    min={0}
                    max={999999999}
                    step={1}
                    label="Automation Timeout"
                    suffix=" seconds"
                    placeholder="60 seconds"
                    stepHoldDelay={500}
                    stepHoldInterval={(t) => Math.max(1000 / t ** 2, 15)}
                    required
                    {...updateOutputForm.getInputProps("automationTimeout")}
                  />
                ) : (
                  <Input
                    type="hidden"
                    {...updateOutputForm.getInputProps("automationTimeout")}
                  />
                )}
                <Select
                  label="Zone"
                  placeholder="Default"
                  data={Object.keys(zoneQuery.data ?? {}).map((key) => {
                    const zone = zoneQuery.data?.[parseInt(key)];
                    return {
                      value: String(zone?.id ?? ""),
                      label: zone?.name ?? "",
                    };
                  })}
                  searchable
                  clearable
                  allowDeselect={true}
                  {...updateOutputForm.getInputProps("deviceZoneId")}
                  value={
                    updateOutputForm.values.deviceZoneId != null
                      ? String(updateOutputForm.values.deviceZoneId)
                      : null
                  }
                  onChange={(val) =>
                    updateOutputForm.setFieldValue(
                      "deviceZoneId",
                      val !== null ? parseInt(val, 10) : null,
                    )
                  }
                />
                {selectedOutput.model === Models.PCA9685 ? (
                  <PCA9685Form
                    selectedOutput={selectedOutput}
                    form={updateOutputForm}
                  />
                ) : selectedOutput.model === Models.TPLINK_SMART_PLUG ? (
                  <TPLinkSmartPlugForm
                    selectedOutput={selectedOutput}
                    form={updateOutputForm}
                  />
                ) : selectedOutput.model === Models.ESP32_PCA9685 ? (
                  subcontrollersQuery.isSuccess ? (
                    <ESP32_PCA9685Form
                      subcontrollers={subcontrollersQuery.data?.recognized}
                      selectedOutput={selectedOutput}
                      form={updateOutputForm}
                    />
                  ) : null
                ) : selectedOutput.model === Models.OUTPUT_GROUP ? (
                  <GroupedOutputForm
                    selectedOutput={selectedOutput}
                    form={updateOutputForm}
                  />
                ) : null}
              </Stack>
            </Paper>
            <Paper withBorder radius="md" p="sm">
              <Stack gap="sm">
                <Text fw={600} size="sm">
                  Appearance
                </Text>
                <ColorInput
                  readOnly
                  label="Color"
                  required
                  defaultValue={selectedOutput.color}
                  placeholder={selectedOutput.color}
                  {...updateOutputForm.getInputProps("color")}
                />
                <ColorPicker
                  size="xs"
                  fullWidth
                  defaultValue={selectedOutput.color}
                  swatches={[...DefaultColors]}
                  {...updateOutputForm.getInputProps("color")}
                />
              </Stack>
            </Paper>
            <Group justify="space-between" mt="xs" wrap="wrap">
              <Button
                variant="light"
                type="submit"
                disabled={isUpdating}
                fullWidth={isMobile}
              >
                Update Output
              </Button>
              <ConfirmDeleteButton
                disabled={isUpdating}
                buttonProps={{ variant: "light", fullWidth: isMobile }}
                onConfirm={async () => {
                  setIsUpdating(true);
                  await deleteOutputMutation.mutateAsync(selectedOutput.id);
                  setIsUpdating(false);
                  setShouldResetAfterClose(true);
                  closeModal();
                }}
              />
            </Group>
          </Stack>
        </form>
      </Modal>
      <EditablesTable
        editables={Object.values(outputs)}
        sortBy={sortBy}
        sortDir={sortDir}
        showSortControl={false}
        onEditClick={(item) => {
          editTableOnClick(item as IOutputBase);
        }}
      />
    </Fragment>
  );
}
