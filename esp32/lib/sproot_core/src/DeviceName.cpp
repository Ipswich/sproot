#include "DeviceName.h"

#include <cstdio>

uint16_t deviceIdSuffix(uint64_t chipId)
{
  return static_cast<uint16_t>((chipId >> 32) & 0xFFFF);
}

void formatDeviceHostname(uint64_t chipId, char (&hostname)[18])
{
  snprintf(hostname, sizeof(hostname), "sproot-esp32-%04X", deviceIdSuffix(chipId));
}

void formatHotspotSsid(uint64_t chipId, char (&ssid)[18])
{
  snprintf(ssid, sizeof(ssid), "Sproot-esp32-%04X", deviceIdSuffix(chipId));
}
