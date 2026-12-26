import type { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";

/** The id of the group for items without a zone. */
export const DEFAULT_ZONE_ID = -1;

export interface DeviceZoneGroup<T> {
  id: number;
  name: string;
  items: T[];
}

/** Groups items by zone. The first group, "Default", has those without a zone or whose zone is not known. */
export function groupByDeviceZone<T extends { deviceZoneId: number | null }>(
  items: T[],
  zones: SDBDeviceZone[],
): DeviceZoneGroup<T>[] {
  const zoneIds = new Set(zones.map(({ id }) => id));
  const groupIdOf = ({ deviceZoneId }: T) =>
    deviceZoneId !== null && zoneIds.has(deviceZoneId)
      ? deviceZoneId
      : DEFAULT_ZONE_ID;

  return [{ id: DEFAULT_ZONE_ID, name: "Default" }, ...zones].map(
    ({ id, name }) => ({
      id,
      name: name ?? "Unknown Zone",
      items: items.filter((item) => groupIdOf(item) === id),
    }),
  );
}
