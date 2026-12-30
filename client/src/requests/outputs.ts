import { apiFetch } from "./apiFetch";
import type {
  ControlMode,
  IOutputBase,
} from "@sproot/common/outputs/IOutputBase";
import { queryOptions } from "@tanstack/react-query";
import { AvailableDevice } from "@sproot/outputs/AvailableDevice";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import type {
  OutputDataQueryRequest,
  OutputDataQueryResponse,
  OutputMetricQueryRequest,
} from "./queryTypes";
import { SERVER_URL, queryBuilder, requestAsync } from "./api";

export async function getOutputsAsync(): Promise<Record<string, IOutputBase>> {
  return requestAsync("GET", "/outputs", "Error fetching outputs");
}

export const outputsQuery = queryOptions({
  queryKey: ["outputs"],
  queryFn: () => getOutputsAsync(),
});

export async function getSupportedOutputModelsAsync(): Promise<
  Record<string, string>
> {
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

/** The settings of an output that can be saved. */
export type OutputSettingValues = Pick<
  IOutputBase,
  | "name"
  | "color"
  | "model"
  | "subcontrollerId"
  | "address"
  | "pin"
  | "deviceZoneId"
  | "isPwm"
  | "isInvertedPwm"
  | "automationTimeout"
  | "failsafeValue"
>;

export async function addOutputAsync(
  output: OutputSettingValues,
): Promise<{ id: number }> {
  return requestAsync("POST", "/outputs", "Error adding output", output);
}

/** Saves the given settings of an output and leaves its other ones as they are. */
export async function updateOutputAsync(
  id: number,
  changes: Partial<OutputSettingValues & Pick<IOutputBase, "parentOutputId">>,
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
    { controlMode },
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
    { value },
  );
}

export async function getAvailableOutputDevicesAsync(
  model: string,
  filterUsed: boolean,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const query = queryBuilder({ filterUsed, subcontrollerId });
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

export async function fetchOutputDataAsync(
  request: OutputDataQueryRequest | OutputMetricQueryRequest,
): Promise<OutputDataQueryResponse> {
  const url = new URL(`/api/v2/outputs/${request.id}/data`, SERVER_URL);
  url.searchParams.set("timeRange.start", request.timeRange.start);
  url.searchParams.set("timeRange.end", request.timeRange.end);
  if (request.downsample)
    url.searchParams.set("downsample", request.downsample);
  if ("metric" in request) url.searchParams.set("metric", request.metric);
  if (request.cursor) url.searchParams.set("cursor", request.cursor);
  if (request.limit) url.searchParams.set("limit", String(request.limit));
  if (request.aggregates) {
    for (const agg of request.aggregates) {
      url.searchParams.append("aggregates", agg);
    }
  }
  if (request.percentile !== undefined) {
    url.searchParams.set("percentile", String(request.percentile));
  }
  const response = await apiFetch(url.toString(), {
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
