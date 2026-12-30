import { RingProgress, Center, Group, rem } from "@mantine/core";
import { IconPower } from "@tabler/icons-react";
import { IconPowerOff } from "./IconPowerOff";

export interface StatsRingProps {
  value: number;
  color: string;
}

export function StatsRing({ value, color }: StatsRingProps) {
  const Icon = value === 0 ? IconPowerOff : IconPower;
  return (
    <Group>
      <RingProgress
        size={80}
        roundCaps
        thickness={8}
        sections={[{ value, color }]}
        label={
          <Center>
            {value === 100 || value === 0 ? (
              <Icon style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
            ) : (
              `${value}%`
            )}
          </Center>
        }
      />
    </Group>
  );
}
