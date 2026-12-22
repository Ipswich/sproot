import { IOutputBase } from "@sproot/outputs/IOutputBase";
import { AvailableDevice } from "@sproot/outputs/AvailableDevice";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import type {
  OutputDataQueryRequest,
  OutputDataQueryResponse,
} from "./queryTypes";
import { SERVER_URL, readDataAsync, queryBuilder } from "./api";

export async function getOutputsAsync(): Promise<Record<string, IOutputBase>> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching outputs: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSupportedOutputModelsAsync(): Promise<
  Record<string, string>
> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/supported-models`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching supported output models: ${response}`);
  }
  return readDataAsync(response);
}

export async function addOutputAsync(
  output: IOutputBase,
): Promise<IOutputBase | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(output),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding output: ${response}`);
    return;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as IOutputBase | undefined;
}

export async function updateOutputAsync(
  output: IOutputBase,
): Promise<IOutputBase | undefined> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs/${output.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(output),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating output: ${response}`);
    return;
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content?.data as IOutputBase | undefined;
}

export async function deleteOutputAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/outputs/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting output: ${response}`);
  }
}

export async function setOutputControlModeAsync(
  id: number,
  controlMode: string = "manual",
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/${id}/control-mode`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ controlMode }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error setting control mode: ${response}`);
  }
}

export async function setOutputManualStateAsync(
  id: number,
  value: number,
): Promise<void> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/outputs/${id}/manual-state`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error setting manual state: ${response}`);
  }
}

export async function getAvailableDevicesAsync(
  model: string,
  address?: string,
  filterUsed = true,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const queryString = queryBuilder({ address, filterUsed, subcontrollerId });
  try {
    const response = await fetch(
      `${SERVER_URL}/api/v2/outputs/available-devices/${model}/?${queryString}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
        // credentials: "include",
      },
    );
    return await readDataAsync<AvailableDevice[]>(response);
  } catch (e) {
    console.error(`Error fetching children for ${model}: ${e}`);
    return [];
  }
}

export async function fetchOutputDataAsync(
  request: OutputDataQueryRequest,
): Promise<OutputDataQueryResponse> {
  const url = new URL(`/api/v2/outputs/${request.id}/data`, SERVER_URL);
  url.searchParams.set("timeRange.start", request.timeRange.start);
  url.searchParams.set("timeRange.end", request.timeRange.end);
  if (request.downsample)
    url.searchParams.set("downsample", request.downsample);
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
  const response = await fetch(url.toString(), {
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
