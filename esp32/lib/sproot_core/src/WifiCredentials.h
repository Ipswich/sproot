#pragma once

enum class WifiCredentialsError
{
  None,
  SsidMissing,
  SsidTooLong,
  PasswordTooShort,
  PasswordTooLong
};

/**
 * Checks credentials entered on the setup hotspot: an SSID of 1-32 bytes, and a password that is either
 * empty (an open network) or 8-63 characters (a WPA passphrase).
 */
WifiCredentialsError checkWifiCredentials(const char *ssid, const char *password);

/** A message for the setup page explaining the error. */
const char *wifiCredentialsErrorMessage(WifiCredentialsError error);
