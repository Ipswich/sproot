#include "otaUpdates/otaUpdates.h"

#include <atomic>

#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <SHA2Builder.h>
#include <Update.h>

#include <FirmwareDownload.h>

#include "Version.h"

static const uint32_t kHttpTimeoutMs = 5000;
static const uint32_t kDownloadStallTimeoutMs = 15000;
static const uint32_t kRestartDelayMs = 1000;

static std::atomic<int> otaUpdateResult(0);
static char otaUpdateResultMessage[96] = "";
static portMUX_TYPE otaMessageLock = portMUX_INITIALIZER_UNLOCKED;

struct OtaParams
{
  String host;
};

struct Manifest
{
  String version;
  String sha256;
  String path;
};

class Sha2Hasher : public Sha256Hasher
{
public:
  Sha2Hasher() { sha_.begin(); }

  void add(const uint8_t *data, size_t length) override { sha_.add(data, length); }

  void finishHex(char (&hex)[65]) override
  {
    sha_.calculate();
    memset(hex, 0, sizeof(hex));
    strlcpy(hex, sha_.toString().c_str(), sizeof(hex));
  }

private:
  SHA2Builder sha_{SHA2_256_HASH_SIZE};
};

static void setOTAUpdateResult(int resultCode, const String &resultMessage)
{
  portENTER_CRITICAL(&otaMessageLock);
  strlcpy(otaUpdateResultMessage, resultMessage.c_str(), sizeof(otaUpdateResultMessage));
  portEXIT_CRITICAL(&otaMessageLock);
  otaUpdateResult = resultCode;
}

int getOTAUpdateResult()
{
  return otaUpdateResult;
}

String getOTAUpdateResultMessage()
{
  char message[sizeof(otaUpdateResultMessage)];
  portENTER_CRITICAL(&otaMessageLock);
  memcpy(message, otaUpdateResultMessage, sizeof(message));
  portEXIT_CRITICAL(&otaMessageLock);
  return String(message);
}

static bool fetchManifest(const String &manifestUrl, Manifest &manifest)
{
  HTTPClient client;
  client.setConnectTimeout(kHttpTimeoutMs);
  client.setTimeout(kHttpTimeoutMs);
  client.begin(manifestUrl);
  int code = client.GET();
  if (code != HTTP_CODE_OK)
  {
    Serial.printf("Failed to fetch manifest, code: %d\n", code);
    client.end();
    return false;
  }

  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, client.getString());
  client.end();
  if (error)
  {
    Serial.println("Failed to parse manifest JSON");
    return false;
  }

  JsonVariantConst data = doc["content"]["data"];
  manifest.version = data["version"] | "";
  manifest.sha256 = data["sha256"] | "";
  manifest.path = data["path"] | "";
  return true;
}

static void failUpdate(HTTPClient &http, bool abortFlash, const String &message)
{
  Serial.println("OTA update failed: " + message);
  if (abortFlash)
  {
    Update.abort();
  }
  http.end();
  setOTAUpdateResult(-1, message);
}

static void runUpdate(const String &firmwareUrl, const String &expectedSha)
{
  HTTPClient http;
  http.setConnectTimeout(kHttpTimeoutMs);
  http.setTimeout(kHttpTimeoutMs);
  http.begin(firmwareUrl);
  int httpCode = http.GET();
  if (httpCode != HTTP_CODE_OK)
  {
    failUpdate(http, false, "Failed to download firmware, HTTP code: " + String(httpCode));
    return;
  }

  int contentLength = http.getSize();
  if (!Update.begin(contentLength > 0 ? (size_t)contentLength : UPDATE_SIZE_UNKNOWN))
  {
    failUpdate(http, false, "Not enough space to begin OTA");
    return;
  }

  Sha2Hasher hasher;
  FirmwareDownload download(hasher, expectedSha.c_str(), contentLength, millis(), kDownloadStallTimeoutMs);
  NetworkClient *stream = http.getStreamPtr();
  uint8_t buf[512];

  while (download.wantsMoreData())
  {
    size_t available = stream->available();
    if (available == 0)
    {
      if (!http.connected())
      {
        break;
      }
      if (download.stalled(millis()))
      {
        failUpdate(http, true, "Download stalled: no data for " + String(kDownloadStallTimeoutMs / 1000) + " s");
        return;
      }
      delay(1);
      continue;
    }

    size_t len = stream->readBytes(buf, min(sizeof(buf), available));
    if (len > 0 && Update.write(buf, len) != len)
    {
      failUpdate(http, true, "OTA write failed. Error: " + String(Update.getError()));
      return;
    }
    download.addChunk(buf, len, millis());
  }

  switch (download.finish())
  {
  case DownloadResult::SizeMismatch:
    failUpdate(http, true,
               "Incomplete download: got " + String((unsigned)download.received()) + " of " + String(contentLength) +
                   " bytes");
    return;
  case DownloadResult::ShaMismatch:
    failUpdate(http, true, "SHA256 mismatch");
    return;
  case DownloadResult::Complete:
    break;
  }

  if (!Update.end())
  {
    failUpdate(http, false, "OTA update failed. Error: " + String(Update.getError()));
    return;
  }

  http.end();
  Serial.println("OTA update succeeded; restarting");
  setOTAUpdateResult(2, "OTA successful");
  delay(kRestartDelayMs);
  ESP.restart();
}

static void checkAndRunUpdate(const String &host)
{
  setOTAUpdateResult(1, "Fetching manifest");
  Manifest manifest;
  if (!fetchManifest("http://" + host + "/api/v2/subcontrollers/firmware/esp32/manifest", manifest))
  {
    setOTAUpdateResult(-1, "Failed to fetch manifest");
    return;
  }

  ManifestError manifestError =
      checkManifest(manifest.version.c_str(), manifest.sha256.c_str(), manifest.path.c_str(), VERSION);
  if (manifestError != ManifestError::None)
  {
    setOTAUpdateResult(-1, manifestErrorMessage(manifestError));
    return;
  }

  setOTAUpdateResult(1, "Downloading " + manifest.version);
  runUpdate("http://" + host + manifest.path, manifest.sha256);
}

static void otaTask(void *param)
{
  OtaParams *params = static_cast<OtaParams *>(param);
  checkAndRunUpdate(params->host);
  delete params;
  vTaskDelete(NULL);
}

OtaStartResult startOTAUpdate(const String &host)
{
  int previous = otaUpdateResult;
  if (previous == 1 || previous == 2 || !otaUpdateResult.compare_exchange_strong(previous, 1))
  {
    return OtaStartResult::AlreadyRunning;
  }
  setOTAUpdateResult(1, "Starting update");

  OtaParams *params = new OtaParams{host};
  if (xTaskCreatePinnedToCore(otaTask, "OTAUpdate", 8192, params, 1, NULL, 1) != pdPASS)
  {
    delete params;
    setOTAUpdateResult(-1, "Failed to start the OTA update task");
    return OtaStartResult::TaskFailed;
  }
  return OtaStartResult::Started;
}
