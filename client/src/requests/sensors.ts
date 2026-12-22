import { ISensorBase } from "@sproot/sensors/ISensorBase";
import { AvailableDevice } from "@sproot/outputs/AvailableDevice";
import { ReadingType } from "@sproot/sensors/ReadingType";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import type {
  SensorDataQueryRequest,
  SensorDataQueryResponse,
} from "./queryTypes";
import { SERVER_URL, readDataAsync, queryBuilder } from "./api";

export async function getReadingTypesAsync(): Promise<
  Record<ReadingType, string>
> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/reading-types`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching reading types: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSensorsAsync(): Promise<Record<string, ISensorBase>> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors`, {
    method: "GET",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error fetching sensors: ${response}`);
  }
  return readDataAsync(response);
}

export async function getSupportedSensorModelsAsync(): Promise<
  Record<string, string>
> {
  const response = await fetch(
    `${SERVER_URL}/api/v2/sensors/supported-models`,
    {
      method: "GET",
      headers: {},
      mode: "cors",
      // credentials: "include",
    },
  );
  if (!response.ok) {
    console.error(`Error fetching supported sensor models: ${response}`);
  }
  return readDataAsync(response);
}

export async function addSensorAsync(sensor: ISensorBase): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sensor),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error adding sensor: ${response}`);
  }
}

export async function updateSensorAsync(sensor: ISensorBase): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/${sensor.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sensor),
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error updating sensor: ${response}`);
  }
}

export async function deleteSensorAsync(id: number): Promise<void> {
  const response = await fetch(`${SERVER_URL}/api/v2/sensors/${id}`, {
    method: "DELETE",
    headers: {},
    mode: "cors",
    // credentials: "include",
  });
  if (!response.ok) {
    console.error(`Error deleting sensor: ${response}`);
  }
}

export async function getAvailableSensorDevicesAsync(
  model: string,
  address?: string,
  filterUsed = true,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const queryString = queryBuilder({ address, filterUsed, subcontrollerId });
  try {
    const response = await fetch(
      `${SERVER_URL}/api/v2/sensors/available-devices/${model}/?${queryString}`,
      {
        method: "GET",
        headers: {},
        mode: "cors",
      },
    );
    return await readDataAsync<AvailableDevice[]>(response);
  } catch (e) {
    console.error(`Error fetching sensor devices for ${model}: ${e}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Historical data query functions
// ---------------------------------------------------------------------------

export async function fetchSensorDataAsync(
  request: SensorDataQueryRequest,
): Promise<SensorDataQueryResponse> {
  const url = new URL(`/api/v2/sensors/${request.id}/data`, SERVER_URL);
  url.searchParams.set("timeRange.start", request.timeRange.start);
  url.searchParams.set("timeRange.end", request.timeRange.end);
  if (request.downsample)
    url.searchParams.set("downsample", request.downsample);
  if (request.cursor) url.searchParams.set("cursor", request.cursor);
  if (request.limit) url.searchParams.set("limit", String(request.limit));
  if (request.readingTypes) {
    for (const rt of request.readingTypes) {
      url.searchParams.append("readingTypes", rt);
    }
  }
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
      `Error fetching sensor data: ${response.status} ${response.statusText}`,
    );
  }
  const deserializedResponse = (await response.json()) as SuccessResponse;
  return deserializedResponse.content as SensorDataQueryResponse;
}
