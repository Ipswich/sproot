/** The IANA name of the zone that dates are in, which `TZ` sets. An unknown `TZ` means UTC. */
export function getServerTimeZone(): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return timeZone && timeZone !== "Etc/Unknown" ? timeZone : "UTC";
}
