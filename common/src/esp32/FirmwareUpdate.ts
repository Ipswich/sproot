/** Parses "v1.2.3" or "1.2.3" into its three numbers, or returns null. */
export function parseFirmwareVersion(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** True when `candidate` is a higher version than `current`. False when either does not parse. */
export function isNewerFirmwareVersion(candidate: string, current: string): boolean {
  const a = parseFirmwareVersion(candidate);
  const b = parseFirmwareVersion(current);
  if (!a || !b) {
    return false;
  }
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i]! > b[i]!;
    }
  }
  return false;
}
