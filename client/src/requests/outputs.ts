import { apiFetch } from "./apiFetch";
import type {
  AvailableDevices,
  AvailableDevicesQuery,
  ControlMode,
  Output,
  OutputConfiguration,
  OutputControlModeUpdate,
  OutputCreate,
  OutputDataQuery,
  OutputDataQueryResponse,
  OutputManualStateUpdate,
  OutputUpdate,
  SupportedModels,
} from "@sproot/common/api/v2/Schemas";
import { queryOptions } from "@tanstack/react-query";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SERVER_URL, queryBuilder, requestAsync } from "./api";

export async function getOutputsAsync(): Promise<Output[]> {
  return requestAsync("GET", "/outputs", "Error fetching outputs");
}

export const outputsQuery = queryOptions({
  queryKey: ["outputs"],
  queryFn: () => getOutputsAsync(),
});

export async function getSupportedOutputModelsAsync(): Promise<SupportedModels> {
  return requestAsync(
    "GET",
    "/outputs/supported-models",
    "Error fetching supported output models",
  );
}

export const supportedOutputModelsQuery = queryOptions({
  queryKey: ["supported-output-models"],
  queryFn: () => getSupportedOutputModelsAsync(),
});

export async function addOutputAsync(
  output: OutputCreate,
): Promise<OutputConfiguration> {
  return requestAsync("POST", "/outputs", "Error adding output", output);
}

/** Saves the given settings of an output and leaves its other ones as they are. */
export async function updateOutputAsync(
  id: number,
  changes: OutputUpdate,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/outputs/${id}`,
    "Error updating output",
    changes,
  );
}

export async function deleteOutputAsync(id: number): Promise<void> {
  return requestAsync("DELETE", `/outputs/${id}`, "Error deleting output");
}

export async function setOutputControlModeAsync(
  id: number,
  controlMode: ControlMode,
): Promise<void> {
  return requestAsync(
    "PUT",
    `/outputs/${id}/control-mode`,
    "Error setting control mode",
    { controlMode } satisfies OutputControlModeUpdate,
  );
}

export async function setOutputManualStateAsync(
  id: number,
  value: number,
): Promise<void> {
  return requestAsync(
    "PUT",
    `/outputs/${id}/manual-state`,
    "Error setting manual state",
    { value } satisfies OutputManualStateUpdate,
  );
}

export async function getAvailableOutputDevicesAsync(
  model: string,
  filterUsed: boolean,
  subcontrollerId?: number,
): Promise<AvailableDevices> {
  const query = queryBuilder<AvailableDevicesQuery>({
    filterUsed,
    subcontrollerId,
  });
  return requestAsync(
    "GET",
    `/outputs/available-devices/${model}/?${query}`,
    "Error fetching available devices",
  );
}

/** The hardware that an output of this model can use, which is loaded again each time it is needed. */
export const availableOutputDevicesQuery = (
  model: string,
  filterUsed: boolean,
  subcontrollerId?: number,
) =>
  queryOptions({
    queryKey: [
      "availableOutputDevicesQuery",
      model,
      filterUsed,
      subcontrollerId,
    ],
    queryFn: () =>
      getAvailableOutputDevicesAsync(model, filterUsed, subcontrollerId),
    gcTime: 0,
  });

export async function fetchOutputDataAsync({
  id,
  ...query
}: OutputDataQuery & { id?: number }): Promise<OutputDataQueryResponse> {
  const url = `${SERVER_URL}/api/v2/outputs/${id}/data?${queryBuilder<OutputDataQuery>(query)}`;
  const response = await apiFetch(url, {
    method: "GET",
    mode: "cors",
  });
  if (!response.ok) {
    throw new Error(
      `Error fetching output data: ${response.status} ${response.statusText}`,
    );
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content as OutputDataQueryResponse;
}
