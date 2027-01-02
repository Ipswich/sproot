import { apiFetch } from "./apiFetch";
import { queryOptions } from "@tanstack/react-query";
import type {
  AvailableDevices,
  AvailableDevicesQuery,
  ReadingTypes,
  Sensor,
  SensorCreate,
  SensorDataQuery,
  SensorDataQueryResponse,
  SensorUpdate,
  SupportedModels,
} from "@sproot/common/api/v2/Schemas";
import { SuccessResponse } from "@sproot/common/api/v2/Responses";
import { SERVER_URL, queryBuilder, requestAsync } from "./api";

export async function getReadingTypesAsync(): Promise<ReadingTypes> {
  return requestAsync(
    "GET",
    "/sensors/reading-types",
    "Error fetching reading types",
  );
}

export async function getSensorsAsync(): Promise<Sensor[]> {
  return requestAsync("GET", "/sensors", "Error fetching sensors");
}

export const sensorsQuery = queryOptions({
  queryKey: ["sensors"],
  queryFn: () => getSensorsAsync(),
});

export async function getSupportedSensorModelsAsync(): Promise<SupportedModels> {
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

export async function addSensorAsync(sensor: SensorCreate): Promise<void> {
  return requestAsync("POST", "/sensors", "Error adding sensor", sensor);
}

export async function updateSensorAsync(
  id: number,
  sensor: SensorUpdate,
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
): Promise<AvailableDevices> {
  const query = queryBuilder<AvailableDevicesQuery>({
    filterUsed,
    subcontrollerId,
  });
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

export async function fetchSensorDataAsync({
  id,
  ...query
}: SensorDataQuery & { id?: number }): Promise<SensorDataQueryResponse> {
  const url = `${SERVER_URL}/api/v2/sensors/${id}/data?${queryBuilder<SensorDataQuery>(query)}`;
  const response = await apiFetch(url, {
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
