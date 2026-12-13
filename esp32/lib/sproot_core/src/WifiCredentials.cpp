#include "WifiCredentials.h"

#include <cstring>

WifiCredentialsError checkWifiCredentials(const char *ssid, const char *password)
{
  size_t ssidLength = ssid ? std::strlen(ssid) : 0;
  if (ssidLength == 0)
  {
    return WifiCredentialsError::SsidMissing;
  }
  if (ssidLength > 32)
  {
    return WifiCredentialsError::SsidTooLong;
  }

  size_t passwordLength = password ? std::strlen(password) : 0;
  if (passwordLength > 0 && passwordLength < 8)
  {
    return WifiCredentialsError::PasswordTooShort;
  }
  if (passwordLength > 63)
  {
    return WifiCredentialsError::PasswordTooLong;
  }
  return WifiCredentialsError::None;
}

const char *wifiCredentialsErrorMessage(WifiCredentialsError error)
{
  switch (error)
  {
  case WifiCredentialsError::None:
    return "ok";
  case WifiCredentialsError::SsidMissing:
    return "SSID is required";
  case WifiCredentialsError::SsidTooLong:
    return "SSID must be at most 32 bytes";
  case WifiCredentialsError::PasswordTooShort:
    return "Password must be at least 8 characters, or empty for an open network";
  case WifiCredentialsError::PasswordTooLong:
    return "Password must be at most 63 characters";
  }
  return "Invalid credentials";
}
