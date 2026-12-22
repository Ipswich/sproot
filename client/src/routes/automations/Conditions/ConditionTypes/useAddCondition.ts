import { useMutation, useQueryClient } from "@tanstack/react-query";

/** Saves a new condition and refreshes the automation's conditions wherever they are shown. */
export function useAddCondition<TCondition>(
  automationId: number,
  addConditionAsync: (condition: TCondition) => Promise<void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addConditionAsync,
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ["conditions", automationId],
      });
    },
  });
}
