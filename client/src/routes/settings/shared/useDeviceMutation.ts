import {
  type QueryKey,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useRevalidator } from "react-router-dom";
import { clearRootData } from "../../utility/Loaders";

/** A change to a device or camera, which reloads those under `queryKey` and the data the navigation is built from. */
export function useDeviceMutation<Variables, Result>(
  queryKey: QueryKey,
  mutationFn: (variables: Variables) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  const revalidator = useRevalidator();

  return useMutation({
    mutationFn,
    onSettled: () => {
      clearRootData();
      void revalidator.revalidate();
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}
