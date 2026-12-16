#include "DeviceSettings.h"

#include <Preferences.h>

#include <mutex>

#include <DeviceCredentials.h>
#include <Noise.h>

namespace
{
  const char kWifiNamespace[] = "wifi";
  const char kDeviceNamespace[] = "device";
  const char kCredentials[] = "credentials";
  // Separate key and hotspot password entries, as earlier builds of this firmware wrote them. load() reads them when
  // there is no credentials record, and saveProvision() removes them.
  const char kLegacyKey[] = "key";
  const char kLegacyHotspotPassword[] = "apPassword";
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
    std::vector<uint8_t> record(prefs.getBytesLength(kCredentials));
    std::string apPassword;
    if (!record.empty() && prefs.getBytes(kCredentials, record.data(), record.size()) == record.size() &&
        decodeDeviceCredentials(record.data(), record.size(), storedKey, apPassword))
    {
      hasStoredKey = true;
      storedHotspotPassword = apPassword.c_str();
    }
    else
    {
      hasStoredKey = prefs.getBytesLength(kLegacyKey) == sizeof(storedKey) &&
                     prefs.getBytes(kLegacyKey, storedKey, sizeof(storedKey)) == sizeof(storedKey);
      storedHotspotPassword = prefs.getString(kLegacyHotspotPassword, "");
    }
    prefs.end();
    noiseSecureZero(record.data(), record.size());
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
    std::vector<uint8_t> record = encodeDeviceCredentials(settings.key, settings.apPassword);
    prefs.begin(kDeviceNamespace, false);
    ok = ok && prefs.putBytes(kCredentials, record.data(), record.size()) == record.size();
    if (ok)
    {
      prefs.remove(kLegacyKey);
      prefs.remove(kLegacyHotspotPassword);
    }
    prefs.end();
    noiseSecureZero(record.data(), record.size());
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
