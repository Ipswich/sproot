#pragma once

#include <Arduino.h>

// Returns this device's mDNS hostname, without the ".local" suffix.
String getDeviceHostname();

// Returns the setup hotspot's SSID, which ends in the same four hex digits as the hostname.
String getHotspotSsid();
