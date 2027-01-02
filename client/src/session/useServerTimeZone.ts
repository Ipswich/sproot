import { useSession } from "./useSession";

const DEVICE_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The server's time zone, or the device's when the browser does not know the server's. */
export function toUsableTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) {
    return DEVICE_TIME_ZONE;
  }
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
    }).resolvedOptions().timeZone;
  } catch {
    return DEVICE_TIME_ZONE;
  }
}

export function useServerTimeZone(): string {
  return toUsableTimeZone(useSession().timeZone);
}
