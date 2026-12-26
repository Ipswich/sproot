import { Button } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import ConfirmDeleteButton from "../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../components/RequestErrorAlert";
import FormButtons from "../../components/FormButtons";
import { JOURNALS_KEY } from "../../requests/journals";

interface FormActionsProps {
  submitLabel: string;
  isSaving: boolean;
  saveError: Error | null;
  disabled?: boolean;
  /** Set when there is something that can be deleted. */
  onDelete?: (() => Promise<void>) | undefined;
  onDeleted: () => void;
}

/** The buttons of a journal or entry form, with the reason when saving or deleting fails. */
export default function FormActions({
  submitLabel,
  isSaving,
  saveError,
  disabled = false,
  onDelete,
  onDeleted,
}: FormActionsProps) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => onDelete?.(),
    onSuccess: () => {
      onDeleted();
      void queryClient.invalidateQueries({ queryKey: JOURNALS_KEY });
    },
  });

  return (
    <>
      <RequestErrorAlert title="Could not save" error={saveError} />
      <RequestErrorAlert title="Could not delete" error={remove.error} />
      <FormButtons
        negative={
          onDelete ? (
            <ConfirmDeleteButton
              disabled={isSaving}
              loading={remove.isPending}
              buttonProps={{ variant: "light" }}
              onConfirm={() => remove.mutate()}
            />
          ) : null
        }
        positive={
          <Button
            type="submit"
            loading={isSaving}
            disabled={disabled || remove.isPending}
            variant="light"
          >
            {submitLabel}
          </Button>
        }
      />
    </>
  );
}
