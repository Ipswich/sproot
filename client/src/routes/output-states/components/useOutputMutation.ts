import { useMutation, useQueryClient } from "@tanstack/react-query";
import { outputsQuery } from "../../../requests/outputs";

/**
 * Changes an output. It stays pending until the outputs have been read again, so its variables can
 * stand in for them.
 */
export function useOutputMutation<TValue>(
  changeAsync: (value: TValue) => Promise<void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: changeAsync,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: outputsQuery.queryKey }),
  });
}
