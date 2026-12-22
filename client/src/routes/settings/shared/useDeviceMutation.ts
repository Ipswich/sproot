import {
  type QueryKey,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useRevalidator } from "react-router-dom";

/** A change to a device, which reloads the devices under `queryKey` and the data the navigation is built from. */
export function useDeviceMutation<Variables>(
  queryKey: QueryKey,
  mutationFn: (variables: Variables) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  const revalidator = useRevalidator();

  return useMutation({
    mutationFn,
    onSettled: () => {
      void revalidator.revalidate();
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}
