import { Chip, SimpleGrid } from "@mantine/core";
import { useState } from "react";
import ConditionForm from "./ConditionForm";
import { useAddCondition } from "./useAddCondition";

interface BitmaskConditionProps {
  automationId: number;
  description: string;
  /** The names to choose from, where each one's position is its bit. */
  names: string[];
  addConditionAsync: (bitmask: number) => Promise<void>;
  onSaved: () => void;
}

/** A condition form that picks any number of names and saves them as a bitmask. */
export default function BitmaskCondition({
  automationId,
  description,
  names,
  addConditionAsync,
  onSaved,
}: BitmaskConditionProps) {
  const [bitmask, setBitmask] = useState(0);
  const mutation = useAddCondition(automationId, addConditionAsync);

  return (
    <ConditionForm
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate(bitmask, {
          onSuccess: () => {
            setBitmask(0);
            onSaved();
          },
        });
      }}
      mutation={mutation}
      description={description}
      saveDisabled={bitmask === 0}
    >
      <SimpleGrid cols={{ base: 2, xs: 3, sm: 4 }} spacing="xs">
        {names.map((name, bit) => (
          <Chip
            key={name}
            size="sm"
            radius="md"
            checked={(bitmask & (1 << bit)) !== 0}
            onChange={() => setBitmask((current) => current ^ (1 << bit))}
          >
            {name.slice(0, 3)}
          </Chip>
        ))}
      </SimpleGrid>
    </ConditionForm>
  );
}
