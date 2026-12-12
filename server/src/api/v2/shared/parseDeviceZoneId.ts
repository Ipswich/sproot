type ParsedDeviceZoneId = { valid: true; value: number | null } | { valid: false };

/**
 * Reads a device zone ID sent as a number or a numeric string, as the client's Zone select sends it.
 * A missing, null or empty value means no zone.
 */
export function parseDeviceZoneId(value: unknown): ParsedDeviceZoneId {
  if (value === undefined || value === null || value === "") {
    return { valid: true, value: null };
  }

  const zoneId = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof zoneId === "number" && Number.isInteger(zoneId) && zoneId > 0) {
    return { valid: true, value: zoneId };
  }

  return { valid: false };
}
