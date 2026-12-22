import { queryOptions } from "@tanstack/react-query";
import { ISensorBase } from "@sproot/sensors/ISensorBase";
import { AvailableDevice } from "@sproot/outputs/AvailableDevice";
import { ReadingType } from "@sproot/sensors/ReadingType";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import type {
  SensorDataQueryRequest,
  SensorDataQueryResponse,
} from "./queryTypes";
import { SERVER_URL, readDataAsync, queryBuilder, requestAsync } from "./api";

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
  return requestAsync("GET", "/sensors", "Error fetching sensors");
}

export const sensorsQuery = queryOptions({
  queryKey: ["sensors"],
  queryFn: () => getSensorsAsync(),
});

export async function getSupportedSensorModelsAsync(): Promise<
  Record<string, string>
> {
  return requestAsync(
    "GET",
    "/sensors/supported-models",
    "Error fetching supported sensor models",
  );
}

export const supportedSensorModelsQuery = queryOptions({
  queryKey: ["supported-sensor-models"],
  queryFn: () => getSupportedSensorModelsAsync(),
});

/** The settings of a sensor that can be saved. */
export type SensorSettingValues = Pick<
  ISensorBase,
  | "name"
  | "color"
  | "model"
  | "subcontrollerId"
  | "address"
  | "pin"
  | "deviceZoneId"
>;

export async function addSensorAsync(
  sensor: SensorSettingValues,
): Promise<void> {
  return requestAsync("POST", "/sensors", "Error adding sensor", sensor);
}

export async function updateSensorAsync(
  id: number,
  sensor: SensorSettingValues,
): Promise<void> {
  return requestAsync(
    "PATCH",
    `/sensors/${id}`,
    "Error updating sensor",
    sensor,
  );
}

export async function deleteSensorAsync(id: number): Promise<void> {
  return requestAsync("DELETE", `/sensors/${id}`, "Error deleting sensor");
}

export async function getAvailableSensorDevicesAsync(
  model: string,
  filterUsed: boolean,
  subcontrollerId?: number,
): Promise<AvailableDevice[]> {
  const query = queryBuilder({ filterUsed, subcontrollerId });
  return requestAsync(
    "GET",
    `/sensors/available-devices/${model}/?${query}`,
    "Error fetching available devices",
  );
}

/** The hardware that a sensor of this model can use, which is loaded again each time it is needed. */
export const availableSensorDevicesQuery = (
  model: string,
  filterUsed: boolean,
  subcontrollerId?: number,
) =>
  queryOptions({
    queryKey: [
      "availableSensorDevicesQuery",
      model,
      filterUsed,
      subcontrollerId,
    ],
    queryFn: () =>
      getAvailableSensorDevicesAsync(model, filterUsed, subcontrollerId),
    gcTime: 0,
  });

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
