#include "DeviceSettings.h"

#include <Preferences.h>

#include <mutex>

#include <Noise.h>

namespace
{
  const char kWifiNamespace[] = "wifi";
  const char kDeviceNamespace[] = "device";
  const char kFailsafeNamespace[] = "failsafe";
  const char kFailsafeValues[] = "values";

  std::mutex settingsLock;
  uint8_t storedKey[32];
  bool hasStoredKey = false;
  String storedHotspotPassword;

  String readString(const char *ns, const char *name)
  {
    Preferences prefs;
    prefs.begin(ns, true);
    String value = prefs.getString(name, "");
    prefs.end();
    return value;
  }
}

namespace DeviceSettings
{
  void load()
  {
    Preferences prefs;
    std::lock_guard<std::mutex> guard(settingsLock);
    prefs.begin(kDeviceNamespace, true);
    hasStoredKey = prefs.getBytesLength("key") == sizeof(storedKey) &&
                   prefs.getBytes("key", storedKey, sizeof(storedKey)) == sizeof(storedKey);
    storedHotspotPassword = prefs.getString("apPassword", "");
    prefs.end();
  }

  bool deviceKey(uint8_t (&key)[32])
  {
    std::lock_guard<std::mutex> guard(settingsLock);
    if (!hasStoredKey)
    {
      return false;
    }
    memcpy(key, storedKey, sizeof(key));
    return true;
  }

  String hotspotPassword()
  {
    std::lock_guard<std::mutex> guard(settingsLock);
    return storedHotspotPassword;
  }

  String wifiSsid() { return readString(kWifiNamespace, "ssid"); }

  String wifiPassword() { return readString(kWifiNamespace, "pass"); }

  void saveWifi(const String &ssid, const String &password)
  {
    Preferences prefs;
    prefs.begin(kWifiNamespace, false);
    prefs.putString("ssid", ssid);
    prefs.putString("pass", password);
    prefs.end();
  }

  bool saveProvision(const ProvisionSettings &settings)
  {
    Preferences prefs;
    bool ok = true;
    if (!settings.keepWifi)
    {
      prefs.begin(kWifiNamespace, false);
      ok = prefs.putString("ssid", settings.ssid.c_str()) == settings.ssid.size() &&
           prefs.putString("pass", settings.pass.c_str()) == settings.pass.size();
      prefs.end();
    }

    std::lock_guard<std::mutex> guard(settingsLock);
    prefs.begin(kDeviceNamespace, false);
    ok = ok && prefs.putBytes("key", settings.key, sizeof(settings.key)) == sizeof(settings.key) &&
         prefs.putString("apPassword", settings.apPassword.c_str()) == settings.apPassword.size();
    prefs.end();
    if (ok)
    {
      memcpy(storedKey, settings.key, sizeof(storedKey));
      hasStoredKey = true;
      storedHotspotPassword = settings.apPassword.c_str();
    }
    return ok;
  }

  bool loadFailsafe(std::vector<uint8_t> &data)
  {
    Preferences prefs;
    prefs.begin(kFailsafeNamespace, true);
    size_t length = prefs.getBytesLength(kFailsafeValues);
    data.resize(length);
    bool ok = length > 0 && prefs.getBytes(kFailsafeValues, data.data(), length) == length;
    prefs.end();
    return ok;
  }

  bool saveFailsafe(const std::vector<uint8_t> &data)
  {
    Preferences prefs;
    prefs.begin(kFailsafeNamespace, false);
    bool ok = prefs.putBytes(kFailsafeValues, data.data(), data.size()) == data.size();
    prefs.end();
    return ok;
  }

  void clear()
  {
    Preferences prefs;
    prefs.begin(kWifiNamespace, false);
    prefs.clear();
    prefs.end();

    prefs.begin(kFailsafeNamespace, false);
    prefs.clear();
    prefs.end();

    std::lock_guard<std::mutex> guard(settingsLock);
    prefs.begin(kDeviceNamespace, false);
    prefs.clear();
    prefs.end();
    noiseSecureZero(storedKey, sizeof(storedKey));
    hasStoredKey = false;
    storedHotspotPassword = "";
  }
}
