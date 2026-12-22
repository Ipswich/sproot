import { Select } from "@mantine/core";
import type { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import { type ReactNode, useEffect } from "react";

interface AddressPinFieldsProps {
  devices: AvailableDevice[];
  address: string;
  pin: string | null;
  /** Whether this kind of device is on one of several pins. */
  usesPin: boolean;
  /** Keeps an address that is not among the devices, for hardware that is saved but not connected now. */
  keepAddress: boolean;
  error?: ReactNode;
  onChange: (address: string, pin: string | null) => void;
}

const withCurrent = (options: string[], current: string | null) =>
  current && !options.includes(current) ? [current, ...options] : options;

/** Picks the address and pin of a device, starting with the first ones available. */
export default function AddressPinFields({
  devices,
  address,
  pin,
  usesPin,
  keepAddress,
  error,
  onChange,
}: AddressPinFieldsProps) {
  const device = devices.find((candidate) => candidate.address === address);
  const isKept = !device && keepAddress;
  const pins = device?.pins ?? [];
  const firstPinOf = (candidate: AvailableDevice | undefined) =>
    usesPin ? (candidate?.pins?.[0] ?? null) : null;

  useEffect(() => {
    const target = device ?? devices[0];
    if (!target || isKept) {
      return;
    }
    const nextPin =
      usesPin && device && pin !== null && pins.includes(pin)
        ? pin
        : firstPinOf(target);
    if (target.address !== address || nextPin !== pin) {
      onChange(target.address, nextPin);
    }
  });

  return (
    <>
      <Select
        label="Address"
        data={withCurrent(
          devices.map((candidate) => candidate.address),
          isKept ? address : null,
        )}
        required
        allowDeselect={false}
        value={address || null}
        error={error}
        onChange={(value) =>
          value !== null &&
          onChange(
            value,
            firstPinOf(
              devices.find((candidate) => candidate.address === value),
            ),
          )
        }
      />
      {usesPin ? (
        <Select
          label="Pin"
          data={withCurrent(pins, isKept ? pin : null)}
          required
          allowDeselect={false}
          value={pin}
          onChange={(value) => value !== null && onChange(address, value)}
        />
      ) : null}
    </>
  );
}
