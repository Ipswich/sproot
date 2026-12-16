#pragma once

#include <Arduino.h>

#include <SerialCommand.h>

/** Settings kept in NVS: the Wi-Fi network, the device key and the hotspot password. */
namespace DeviceSettings
{
  /** Reads the key and hotspot password into memory. Call once at boot. */
  void load();

  /** Copies the device key into `key`. Returns false when the device has none. */
  bool deviceKey(uint8_t (&key)[32]);

  /** The hotspot password, or an empty string for an open hotspot. */
  String hotspotPassword();

  String wifiSsid();
  String wifiPassword();

  /** Stores the Wi-Fi network only, as the setup hotspot's form does. */
  void saveWifi(const String &ssid, const String &password);

  /** Stores everything `provision` sends, keeping the saved Wi-Fi details when it sends none. Returns false when NVS refuses a write. */
  bool saveProvision(const ProvisionSettings &settings);

  /** Clears every stored setting. */
  void clear();
}
