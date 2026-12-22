import { Select } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { subcontrollersQuery } from "../../../requests/subcontrollers";

interface HostSelectProps {
  value: number | null;
  error?: ReactNode;
  onChange: (subcontrollerId: number) => void;
}

/** Picks the subcontroller that a device is connected to. */
export default function HostSelect({
  value,
  error,
  onChange,
}: HostSelectProps) {
  const { data } = useQuery(subcontrollersQuery);

  return (
    <Select
      label="Host"
      placeholder="Select device"
      data={(data?.recognized ?? []).map(({ id, name }) => ({
        value: String(id),
        label: name,
      }))}
      required
      allowDeselect={false}
      value={value === null ? null : String(value)}
      error={error}
      onChange={(id) => id !== null && onChange(Number(id))}
    />
  );
}
