#pragma once

#include <Arduino.h>

#include <SerialCommand.h>

#include <vector>

/** Settings kept in NVS: the Wi-Fi network, the device key, the hotspot password and the output failsafe values. */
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

  /**
   * Stores everything `provision` sends, keeping the saved Wi-Fi details when it sends none. The key and hotspot
   * password go in one write, so both change or neither does. Returns false when NVS refuses a write.
   */
  bool saveProvision(const ProvisionSettings &settings);

  /** Reads the failsafe values OutputFailsafe::save() wrote. Returns false when none are stored. */
  bool loadFailsafe(std::vector<uint8_t> &data);

  /** Stores the failsafe values. Returns false when NVS refuses the write. */
  bool saveFailsafe(const std::vector<uint8_t> &data);

  /** Clears every stored setting. */
  void clear();
}
