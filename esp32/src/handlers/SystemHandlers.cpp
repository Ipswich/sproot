#include "handlers/SystemHandlers.h"
#include "otaUpdates/otaUpdates.h"
#include "Version.h"

#include <FirmwareDownload.h>
#include <VersionCompare.h>

#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>
#include <Preferences.h>

void handlePairPost(AsyncWebServerRequest *request)
{
  String token;
  if (request->hasParam("token", true))
    token = request->getParam("token", true)->value();

  if (token == "my-secure-token")
  {
    request->send(200, "application/json", "{\"status\":\"paired\"}");
    Serial.println("Device paired successfully");
  }
  else
  {
    request->send(403, "application/json", "{\"status\":\"forbidden\"}");
    Serial.println("Invalid pairing token");
  }
}

// This handler should take the token that this ESP32 is regestered with from the app,
// and verify it - if valid, it should clear all stored preferences (Wifi, app pairing, etc)
void handleResetPost(AsyncWebServerRequest *request)
{
  // Clear stored preferences
  Preferences prefs;
  prefs.begin("app", false);
  String token = prefs.getString("secureToken", "");
  if (request->header("Authorization") != "Bearer " + token)
  {
    request->send(403, "application/json", "{\"status\":\"forbidden\"}");
    Serial.println("Unauthorized OTA update attempt");
    return;
  }

  prefs.clear();
  prefs.end();

  request->send(204, "application/json", "{\"status\":\"preferences cleared\"}");
  Serial.println("Device reset to factory settings");
  ESP.restart();
}

void handleTriggerOTAUpdatePost(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total)
{
  // Body may arrive split across multiple chunks; accumulate per-request (keyed off the request
  // object, not a function-local static) and only act once the full body has been received.
  if (index == 0) {
    request->_tempObject = new String();
    request->onDisconnect([request]() {
      delete static_cast<String *>(request->_tempObject);
      request->_tempObject = nullptr;
    });
  }
  String *body = static_cast<String *>(request->_tempObject);
  body->concat(reinterpret_cast<const char *>(data), len);

  if (index + len != total) {
    return;
  }

  Preferences prefs;
  prefs.begin("app", false);
  String token = prefs.getString("secureToken", "");
  prefs.end();

  // Parse JSON body accumulated above.
  // Requires ArduinoJson (include <ArduinoJson.h> at top of the file)
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, *body);
  delete body;
  request->_tempObject = nullptr;
  if (err) {
    request->send(400, "application/json", "{\"status\":\"invalid json\"}");
    return;
  }

  const char *host_c = doc["host"];
  if (!host_c || host_c[0] == '\0') {
    request->send(400, "application/json", "{\"status\":\"missing host\"}");
    return;
  }

  String host = String(host_c);

  // if (request->header("Authorization") != "Bearer " + token)
  // {
  //   request->send(403, "application/json", "{\"status\":\"forbidden\"}");
  //   Serial.println("Unauthorized OTA update attempt");
  //   return;
  // }

  String manifestUrl = "http://" + host + "/api/v2/subcontrollers/firmware/esp32/manifest";
  Manifest manifest;
  if (!fetchManifest(manifestUrl, manifest))
  {
    request->send(502, "application/json", "{\"status\": \"Failed to fetch manifest\"}");
    return;
  }

  ManifestError manifestError = checkManifest(manifest.version.c_str(), manifest.sha256.c_str(), manifest.path.c_str());
  if (manifestError != ManifestError::None)
  {
    request->send(502, "application/json", "{\"status\": \"" + String(manifestErrorMessage(manifestError)) + "\"}");
    return;
  }

  if (!isNewerVersion(manifest.version.c_str(), VERSION))
  {
    request->send(400, "application/json", "{\"status\": \"Device already has the latest firmware.\"}");
    return;
  }

  String firmwareUrl = "http://" + host + manifest.path;
  switch (startOTAUpdate(firmwareUrl, manifest.sha256))
  {
  case OtaStartResult::Started:
    request->send(202, "application/json", "{\"status\": \"started\"}");
    return;
  case OtaStartResult::AlreadyRunning:
    request->send(409, "application/json", "{\"status\": \"An update is already in progress\"}");
    return;
  case OtaStartResult::TaskFailed:
    request->send(500, "application/json", "{\"status\": \"Failed to start the update\"}");
    return;
  }
}

void handleOTAUpdateStatusGet(AsyncWebServerRequest *request)
{
  JsonDocument doc;
  doc["result"] = getOTAUpdateResult();
  doc["message"] = getOTAUpdateResultMessage();
  String json;
  serializeJson(doc, json);
  request->send(200, "application/json", json);
}
