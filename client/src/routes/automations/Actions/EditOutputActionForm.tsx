import { Button, Select, Stack, Text } from "@mantine/core";
import {
  OUTPUT_ACTION_PRECEDENCE_VALUES,
  type OutputActionPrecedence,
} from "@sproot/common/automation/OutputActionPrecedence";
import type { SDBOutputAction } from "@sproot/common/database/SDBOutputAction";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import FormButtons from "../../../components/FormButtons";
import {
  updateOutputActionAsync,
  type OutputLevel,
} from "../../../requests/automations";
import { toLevelValues, toOutputLevel } from "./outputLevelForm";
import OutputLevelField from "./OutputLevelField";
import PrecedenceConflictAlert from "./PrecedenceConflictAlert";

interface EditOutputActionFormProps {
  action: SDBOutputAction;
  output: IOutputBase;
  onClose: () => void;
}

export default function EditOutputActionForm({
  action,
  output,
  onClose,
}: EditOutputActionFormProps) {
  const queryClient = useQueryClient();
  const [level, setLevel] = useState(() => toLevelValues(action, output.isPwm));
  const [precedence, setPrecedence] = useState(action.precedence);

  const updateMutation = useMutation({
    mutationFn: (outputLevel: OutputLevel) =>
      updateOutputActionAsync(action.id, outputLevel, precedence),
    onSuccess: onClose,
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["outputActions", action.automationId],
      });
      await queryClient.invalidateQueries({ queryKey: ["outputs"] });
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const outputLevel = toOutputLevel(level, output.isPwm);
        if (outputLevel) {
          updateMutation.mutate(outputLevel);
        }
      }}
    >
      <Stack gap="md">
        <Text fw={500} ta="left">
          {output.name ?? `Output Id: ${output.id}`}
        </Text>
        <Select
          label="Precedence"
          allowDeselect={false}
          data={[...OUTPUT_ACTION_PRECEDENCE_VALUES]}
          value={precedence}
          onChange={(next) => setPrecedence(next as OutputActionPrecedence)}
        />
        <PrecedenceConflictAlert
          automationId={action.automationId}
          output={output}
          precedence={precedence}
        />
        <OutputLevelField output={output} value={level} onChange={setLevel} />
        <RequestErrorAlert
          title="Unable to save action"
          error={updateMutation.error}
        />
        <FormButtons
          negative={
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
          }
          positive={
            <Button type="submit" loading={updateMutation.isPending}>
              Save Changes
            </Button>
          }
        />
      </Stack>
    </form>
  );
}
