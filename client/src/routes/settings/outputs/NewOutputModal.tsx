import {
  Modal,
  TextInput,
  Group,
  Button,
  Select,
  ColorInput,
  Paper,
  ScrollArea,
  ColorPicker,
  NumberInput,
  Input,
  Stack,
  Text,
} from "@mantine/core";
import { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { getDeviceZonesAsync } from "../../../requests/deviceZones";
import { addOutputAsync, updateOutputAsync } from "../../../requests/outputs";
import { getSubcontrollerAsync } from "../../../requests/subcontrollers";
import { useForm } from "@mantine/form";
import PCA9685Form from "@sproot/sproot-client/src/routes/settings/outputs/forms/PCA9685Form";
import { OutputFormValues } from "@sproot/sproot-client/src/routes/settings/outputs/OutputSettings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { DefaultColors } from "@sproot/common/utility/Constants";
import { randomDefaultColor } from "../../../utils/randomDefaultColor";
import { Fragment, useEffect, useState } from "react";

import { useRevalidator } from "react-router-dom";
import TPLinkSmartPlugForm from "./forms/TPLinkSmartPlugForm";
import { Models } from "@sproot/common/outputs/Models";
import ESP32_PCA9685Form from "./forms/ESP32_PCA9685Form";
import GroupedOutputForm from "./forms/OutputGroupForm";
import { useMediaQuery } from "@mantine/hooks";

interface NewOutputModalProps {
  supportedModels: Record<string, string>;
  modalOpened: boolean;
  closeModal: () => void;
  setIsStale: (isStale: boolean) => void;
}

export default function NewOutputModal({
  supportedModels,
  modalOpened,
  closeModal,
  setIsStale,
}: NewOutputModalProps) {
  const isMobile = useMediaQuery("(max-width: 48em)");
  const revalidator = useRevalidator();
  const addOutputMutation = useMutation({
    mutationFn: async (newOutputValues: IOutputBase) => {
      if (newOutputValues.subcontrollerId != undefined) {
        newOutputValues.subcontrollerId = parseInt(
          String(newOutputValues.subcontrollerId),
        );
      }
      if (newOutputValues.model !== Models.ESP32_PCA9685) {
        newOutputValues.subcontrollerId = null;
      }
      newOutputValues.pin = String(newOutputValues.pin);
      const created = await addOutputAsync(newOutputValues);
      return created;
    },
    onSettled: () => {
      setIsStale(true);
      revalidator.revalidate();
    },
  });
  const subcontrollersQuery = useQuery({
    queryKey: ["get-subcontrollers"],
    queryFn: () => getSubcontrollerAsync(),
    refetchOnWindowFocus: false,
    refetchInterval: 60000,
  });

  const zoneQuery = useQuery({
    queryKey: ["device-zones"],
    queryFn: () => getDeviceZonesAsync(),
    refetchOnWindowFocus: false,
    refetchInterval: 60000,
  });

  const [initialColor] = useState(randomDefaultColor);

  const newOutputForm = useForm({
    // Note - `mode: "uncontrolled"` prevents the form from rerendering every time a value in the form changes.
    // If and when we get around to adding other output types (besides PCA9685), we'll probably want to set this
    // and use some individual refs or states to keep track of things.
    // https://mantine.dev/form/uncontrolled/

    // mode: "uncontrolled",
    initialValues: {
      name: "",
      color: initialColor,
      model: supportedModels[0] ?? "",
      subcontrollerId: subcontrollersQuery.data?.recognized?.[0]?.id,
      address: "",
      deviceZoneId: null,
      pin: "0",
      isPwm: false,
      isInvertedPwm: false,
      failsafeValue: 0,
      groupedOutputIds: [],
    } as OutputFormValues,

    validate: {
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
        if (newOutputForm.values.model === Models.ESP32_PCA9685) {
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
        if (newOutputForm.values.model === Models.OUTPUT_GROUP) {
          return null;
        }
        return value && value.length <= 64
          ? null
          : "Address must be between 1 and 64 characters";
      },
      deviceZoneId: (value: number | null | undefined) =>
        value == null || value > 0 ? null : "Zone must be a positive integer",
      pin: (value: string) =>
        value != null && value != undefined ? null : "Must have a value",
      isPwm: (value: boolean) =>
        value === true || value === false ? null : "Must be true or false",
      isInvertedPwm: (value: boolean) =>
        value === true || value === false ? null : "Must be true or false",
      automationTimeout: (value: number | undefined) =>
        value != null && value != undefined && value >= 0 && value <= 999999999
          ? null
          : "Must be between 0 and 999999999",
      failsafeValue: (value: number | null | undefined) =>
        value == null || (Number.isInteger(value) && value >= 0 && value <= 100)
          ? null
          : "Must be between 0 and 100",
    },
  });

  const resetForm = () => {
    newOutputForm.reset();
    newOutputForm.setFieldValue("color", randomDefaultColor());
  };

  useEffect(() => {
    if (newOutputForm.values.model === Models.OUTPUT_GROUP) {
      if (newOutputForm.values.automationTimeout !== 0) {
        newOutputForm.setFieldValue("automationTimeout", 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newOutputForm.values.model]);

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
        onClose={() => {
          closeModal();
          resetForm();
        }}
        title="Add Output"
      >
        <form
          onSubmit={newOutputForm.onSubmit(async (values) => {
            const created = await addOutputMutation.mutateAsync(
              values as IOutputBase,
            );
            // If we created a group and the user selected children, update those outputs to point to the new group
            if (
              values.model === Models.OUTPUT_GROUP &&
              values.groupedOutputIds &&
              values.groupedOutputIds.length > 0 &&
              created?.id
            ) {
              await Promise.all(
                values.groupedOutputIds.map((childId) =>
                  updateOutputAsync({
                    id: childId,
                    parentOutputId: created.id,
                  } as unknown as IOutputBase),
                ),
              );
            }
            closeModal();
            resetForm();
          })}
        >
          <Stack gap="sm">
            <Paper withBorder radius="lg" p={isMobile ? "sm" : "md"}>
              <Stack gap="xs">
                <Text fw={600}>New output</Text>
                <Text size="sm" c="dimmed">
                  Add an output, assign its model and zone, and then connect it
                  to an available hardware target.
                </Text>
              </Stack>
            </Paper>
            <Paper withBorder radius="md" p="sm">
              <Stack gap="sm">
                <TextInput
                  maxLength={64}
                  label="Name"
                  placeholder="Output #1"
                  {...newOutputForm.getInputProps("name")}
                />
                <Select
                  label="Model"
                  data={Object.keys(supportedModels).map((key) => {
                    return { value: key, label: supportedModels[key]! };
                  })}
                  allowDeselect={false}
                  placeholder="Model name"
                  required
                  {...newOutputForm.getInputProps("model")}
                />
                {newOutputForm.values.model !== Models.OUTPUT_GROUP ? (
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
                    {...newOutputForm.getInputProps("automationTimeout")}
                  />
                ) : (
                  <Input
                    type="hidden"
                    {...newOutputForm.getInputProps("automationTimeout")}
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
                  {...newOutputForm.getInputProps("deviceZoneId")}
                  value={
                    newOutputForm.values.deviceZoneId != null
                      ? String(newOutputForm.values.deviceZoneId)
                      : null
                  }
                  onChange={(val) =>
                    newOutputForm.setFieldValue(
                      "deviceZoneId",
                      val !== null ? parseInt(val, 10) : null,
                    )
                  }
                />
                {newOutputForm.values.model === Models.PCA9685 ? (
                  <PCA9685Form form={newOutputForm} />
                ) : newOutputForm.values.model === Models.TPLINK_SMART_PLUG ? (
                  <TPLinkSmartPlugForm form={newOutputForm} />
                ) : newOutputForm.values.model === Models.ESP32_PCA9685 ? (
                  subcontrollersQuery.isSuccess ? (
                    <ESP32_PCA9685Form
                      subcontrollers={subcontrollersQuery.data?.recognized}
                      form={newOutputForm}
                    />
                  ) : null
                ) : newOutputForm.values.model === Models.OUTPUT_GROUP ? (
                  <GroupedOutputForm form={newOutputForm} />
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
                  placeholder={newOutputForm.values.color}
                  defaultValue={newOutputForm.values.color}
                  {...newOutputForm.getInputProps("color")}
                />
                <ColorPicker
                  size="xs"
                  fullWidth
                  defaultValue={newOutputForm.values.color}
                  swatches={[...DefaultColors]}
                  {...newOutputForm.getInputProps("color")}
                />
              </Stack>
            </Paper>
            <Group justify="flex-end" mt="xs">
              <Button variant="light" type="submit" fullWidth={isMobile}>
                Add Output
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Fragment>
  );
}
