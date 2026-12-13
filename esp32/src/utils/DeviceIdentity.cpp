#include "DeviceIdentity.h"

#include <DeviceName.h>

String getDeviceHostname()
{
  char hostname[18];
  formatDeviceHostname(ESP.getEfuseMac(), hostname);
  return String(hostname);
}

String getHotspotSsid()
{
  char ssid[18];
  formatHotspotSsid(ESP.getEfuseMac(), ssid);
  return String(ssid);
}
