import type { UseFormReturnType } from "@mantine/form";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { Models } from "@sproot/common/outputs/Models";
import type { OutputSettingValues } from "../../../requests/outputs";

export interface OutputFormValues {
  name: string;
  color: string;
  model: IOutputBase["model"] | "";
  subcontrollerId: number | null;
  address: string;
  pin: string;
  deviceZoneId: number | null;
  isPwm: boolean;
  isInvertedPwm: boolean;
  /** Empty while nothing is filled in. */
  automationTimeout: number | "";
  failsafeValue: number | null;
  groupedOutputIds: number[];
}

export type OutputFormState = UseFormReturnType<OutputFormValues>;

/** The values to start the form with, for this output or for a new one. */
export function getOutputFormValues(
  output: IOutputBase | undefined,
  outputs: Record<string, IOutputBase>,
  newColor: () => string,
): OutputFormValues {
  return {
    name: output?.name ?? "",
    color: output?.color ?? newColor(),
    model: output?.model ?? "",
    subcontrollerId: output?.subcontrollerId ?? null,
    address: output?.address ?? "",
    pin: output?.pin ?? "0",
    deviceZoneId: output?.deviceZoneId ?? null,
    isPwm: output?.isPwm ?? false,
    isInvertedPwm: output?.isInvertedPwm ?? false,
    automationTimeout: output?.automationTimeout ?? "",
    failsafeValue: output ? output.failsafeValue : 0,
    groupedOutputIds: output
      ? Object.values(outputs)
          .filter(({ parentOutputId }) => parentOutputId === output.id)
          .map(({ id }) => id)
      : [],
  };
}

/** The settings to save, without values left over from another model. */
export function toOutputSettings({
  groupedOutputIds: _,
  ...values
}: OutputFormValues): OutputSettingValues {
  return {
    ...values,
    model: values.model as IOutputBase["model"],
    subcontrollerId:
      values.model === Models.ESP32_PCA9685 ? values.subcontrollerId : null,
    address: values.model === Models.OUTPUT_GROUP ? "" : values.address,
    automationTimeout:
      values.model === Models.OUTPUT_GROUP
        ? 0
        : Number(values.automationTimeout),
  };
}
