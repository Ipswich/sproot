import { useQuery } from "@tanstack/react-query";
import { getSubcontrollerConnectionStatusAsync } from "@sproot/sproot-client/src/requests/requests_v2";

const STATUS_REFRESH_MS = 10000;

export function useConnectionStatus(id: number | undefined) {
  return useQuery({
    queryKey: ["subcontroller-connection-status", id],
    queryFn: () => getSubcontrollerConnectionStatusAsync(id!),
    enabled: typeof id === "number",
    refetchInterval: STATUS_REFRESH_MS,
  });
}
