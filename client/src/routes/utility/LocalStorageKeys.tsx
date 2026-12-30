export function sensorAccordionOrderKey(readingType: string): string {
  return `${readingType}-sensorTableOrder`;
}

export function sensorToggledDeviceZonesKey(readingType: string): string {
  return `${readingType}-toggledDeviceZones`;
}

export function sensorDataOrderKey(
  readingType: string,
  deviceZone: number,
): string {
  return `${readingType}-${deviceZone}-sensorDataOrder`;
}

export function sensorsToggledKey(readingType: string): string {
  return `${readingType}-toggledSensors`;
}

export function outputZoneOrderKey(): string {
  return `outputZoneOrder`;
}

export function outputStateOrderKey(deviceZone: number): string {
  return `${deviceZone}-outputStateOrder`;
}

export function outputsToggledKey(): string {
  return `outputs-toggledOutputs`;
}

export function outputStateToggledZonesKey(): string {
  return `outputs-toggledDeviceZones`;
}

export function outputPowerMetricKey(): string {
  return `outputPower-metric`;
}

export function outputEnergyDownsampleKey(): string {
  return `outputPower-energyDownsample`;
}

export function outputPowerZoneOrderKey(): string {
  return `outputPower-zoneOrder`;
}

export function outputPowerOrderKey(deviceZone: number): string {
  return `${deviceZone}-outputPowerOrder`;
}

export function outputPowerToggledKey(): string {
  return `outputPower-toggledOutputs`;
}

export function outputPowerToggledZonesKey(): string {
  return `outputPower-toggledDeviceZones`;
}

export function journalsFiltersKey(): string {
  return `journals-filters`;
}

export function journalEntriesFiltersKey(): string {
  return `journal-entries-filters`;
}

export function journalsSortKey(): string {
  return `journals-sort`;
}

export function journalEntriesSortKey(): string {
  return `journal-entries-sort`;
}
