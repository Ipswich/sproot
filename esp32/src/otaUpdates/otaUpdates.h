#pragma once

#include <HTTPClient.h>
#include <Update.h>
#include <ArduinoJson.h>
#include <SHA2Builder.h>

struct Manifest
{
  String version;
  String sha256;
  String path;
};

String performOTAUpdate(const String firmwareUrl, const String &expectedSha, const String manifestVersion);
Manifest fetchManifest(const char *manifestUrl);

