#pragma once

#include <cstdint>

/**
 * The 16 bits of the chip ID that identify a device in its names: bits 32-47 of the eFuse MAC value,
 * which are the last two bytes of the MAC address, last byte first.
 */
uint16_t deviceIdSuffix(uint64_t chipId);

/** Writes the mDNS hostname, "sproot-esp32-XXXX" with the suffix as four uppercase hex digits. */
void formatDeviceHostname(uint64_t chipId, char (&hostname)[18]);

/** Writes the setup hotspot's SSID, "Sproot-esp32-XXXX", with the same suffix as the hostname. */
void formatHotspotSsid(uint64_t chipId, char (&ssid)[18]);
