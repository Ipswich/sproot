import {
  Collapse,
  NumberInput,
  type NumberInputProps,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import {
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MAX,
  CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MIN,
} from "@sproot/common/utility/Constants";
import type { ReactNode } from "react";
import TimeExpressionField from "../../../common/TimeExpressionField";
import { useSolarLunarTimes } from "../../../common/useSolarLunarTimes";
import type { CameraValues } from "./cameraForm";

type NumberField = {
  [Field in keyof CameraValues]: CameraValues[Field] extends number | ""
    ? Field
    : never;
}[keyof CameraValues];

interface CameraFieldsProps {
  values: CameraValues;
  onChange: (changes: Partial<CameraValues>) => void;
  /** Shown below the timelapse fields. */
  timelapseActions: ReactNode;
}

export default function CameraFields({
  values,
  onChange,
  timelapseActions,
}: CameraFieldsProps) {
  const solarLunarTimes = useSolarLunarTimes();
  const textProps = (
    field: "name" | "captureUrl" | "streamUrl" | "healthUrl",
  ) => ({
    value: values[field],
    onChange: (event: { currentTarget: { value: string } }) =>
      onChange({ [field]: event.currentTarget.value }),
  });
  const numberProps = (field: NumberField): NumberInputProps => ({
    allowDecimal: false,
    value: values[field],
    onChange: (value) =>
      onChange({ [field]: typeof value === "number" ? value : "" }),
  });

  return (
    <>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <TextInput label="Name" {...textProps("name")} />
        <Stack gap={6} align="flex-start">
          <Text size="sm" fw={500}>
            Enabled
          </Text>
          <Switch
            aria-label="Enabled"
            withThumbIndicator={false}
            checked={values.enabled}
            onChange={(event) =>
              onChange({ enabled: event.currentTarget.checked })
            }
          />
        </Stack>
        <TextInput
          label="Capture URL"
          placeholder="Optional if stream URL is provided"
          {...textProps("captureUrl")}
        />
        <TextInput
          label="Stream URL"
          placeholder="Optional if capture URL is provided"
          {...textProps("streamUrl")}
        />
        <TextInput
          label="Health URL"
          placeholder="Optional"
          {...textProps("healthUrl")}
        />
        <NumberInput
          label="Image Capture Interval (seconds)"
          min={CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MIN}
          max={CAMERA_LATEST_IMAGE_REFRESH_INTERVAL_SECONDS_MAX}
          {...numberProps("refreshSeconds")}
        />
      </SimpleGrid>

      <Stack gap="xs">
        <Switch
          label="Timelapse Enabled"
          withThumbIndicator={false}
          checked={values.timelapseEnabled}
          onChange={(event) =>
            onChange({ timelapseEnabled: event.currentTarget.checked })
          }
        />
        <Collapse
          expanded={values.timelapseEnabled}
          transitionDuration={220}
          transitionTimingFunction="ease"
        >
          <Stack gap="md" pt={4}>
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              <NumberInput
                label="Timelapse Interval (minutes)"
                min={1}
                max={1440}
                {...numberProps("timelapseMinutes")}
              />
              <NumberInput
                label="Image Retention Days"
                min={0}
                {...numberProps("retentionDays")}
              />
              <NumberInput
                label="Image Retention Size (MB)"
                min={0}
                {...numberProps("retentionMegabytes")}
              />
            </SimpleGrid>
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              <TimeExpressionField
                label="Timelapse Start"
                value={values.timelapseStart}
                onChange={(timelapseStart) => onChange({ timelapseStart })}
                solarLunarTimes={solarLunarTimes}
              />
              <TimeExpressionField
                label="Timelapse End"
                value={values.timelapseEnd}
                onChange={(timelapseEnd) => onChange({ timelapseEnd })}
                solarLunarTimes={solarLunarTimes}
              />
            </SimpleGrid>
            {timelapseActions}
          </Stack>
        </Collapse>
      </Stack>
    </>
  );
}
