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

/** The items whose zone is not closed. The zone of a list with only one is always open, since it has no header. */
export function itemsInOpenZones<T extends { deviceZoneId: number | null }>(
  items: T[],
  closedZoneIds: string[],
): T[] {
  const zoneIdOf = ({ deviceZoneId }: T) => deviceZoneId ?? DEFAULT_ZONE_ID;
  if (new Set(items.map(zoneIdOf)).size === 1) {
    return items;
  }
  const closed = new Set(closedZoneIds);
  return items.filter((item) => !closed.has(String(zoneIdOf(item))));
}
