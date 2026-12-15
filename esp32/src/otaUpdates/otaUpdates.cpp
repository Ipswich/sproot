#include "otaUpdates/otaUpdates.h"

#include <atomic>

#include <HTTPClient.h>
#include <SHA2Builder.h>
#include <Update.h>

#include <DeviceProtocol.h>
#include <FirmwareDownload.h>

#include "servers/DeviceSocket.h"

static const uint32_t kHttpTimeoutMs = 5000;
static const uint32_t kDownloadStallTimeoutMs = 15000;
static const uint32_t kProgressIntervalMs = 1000;
static const uint32_t kFinishedEventTimeoutMs = 2000;

static std::atomic<bool> updateRunning(false);

struct OtaParams
{
  std::string url;
  uint32_t size;
  char sha256[65];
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

static void sendFinished(bool success, const std::string &message)
{
  Serial.printf("OTA update %s: %s\n", success ? "succeeded" : "failed", message.c_str());
  DeviceSocket::sendEvent(formatUpdateFinishedEvent(success, message));
}

/** Downloads, checks and flashes the image. Returns the failure message, or an empty string on success. */
static std::string runUpdate(const OtaParams &params)
{
  HTTPClient http;
  http.setConnectTimeout(kHttpTimeoutMs);
  http.setTimeout(kHttpTimeoutMs);
  if (!http.begin(params.url.c_str()))
  {
    return "Could not open the firmware URL";
  }
  if (params.url.rfind("https://", 0) == 0)
  {
    // The image is checked against the SHA-256 from the authenticated request, so the server's certificate is not.
    http.setInsecure();
  }
  int httpCode = http.GET();
  if (httpCode != HTTP_CODE_OK)
  {
    std::string reason = httpCode > 0 ? "HTTP " + std::to_string(httpCode)
                                      : std::string(HTTPClient::errorToString(httpCode).c_str());
    http.end();
    return "Firmware download failed: " + reason;
  }

  Sha2Hasher hasher;
  FirmwareDownload download(hasher, params.sha256, params.size, millis(), kDownloadStallTimeoutMs);
  DownloadResult check = download.begin(http.getSize());
  if (check != DownloadResult::Complete)
  {
    http.end();
    return downloadResultMessage(check);
  }
  if (!Update.begin(params.size))
  {
    http.end();
    return "Not enough space for the update: " + std::string(Update.errorString());
  }

  ProgressThrottle progress(kProgressIntervalMs);
  if (progress.due(0, params.size, millis()))
  {
    DeviceSocket::sendEvent(formatUpdateProgressEvent(0, params.size));
  }

  NetworkClient *stream = http.getStreamPtr();
  uint8_t buf[1024];
  DownloadResult failure = DownloadResult::Complete;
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
        failure = DownloadResult::Stalled;
        break;
      }
      delay(1);
      continue;
    }

    size_t length = stream->readBytes(buf, min(sizeof(buf), available));
    if (!download.addChunk(buf, length, millis()))
    {
      failure = DownloadResult::SizeMismatch;
      break;
    }
    if (length > 0 && Update.write(buf, length) != length)
    {
      std::string message = "Writing the update failed: " + std::string(Update.errorString());
      Update.abort();
      http.end();
      return message;
    }
    if (progress.due(download.received(), download.size(), millis()))
    {
      DeviceSocket::sendEvent(formatUpdateProgressEvent(download.received(), download.size()));
    }
  }
  http.end();

  DownloadResult result = failure != DownloadResult::Complete ? failure : download.finish();
  if (result != DownloadResult::Complete)
  {
    Update.abort();
    return downloadResultMessage(result);
  }
  if (!Update.end())
  {
    return "Finishing the update failed: " + std::string(Update.errorString());
  }
  return "";
}

static void otaTask(void *param)
{
  OtaParams *params = static_cast<OtaParams *>(param);
  std::string failure = runUpdate(*params);
  delete params;

  if (failure.empty())
  {
    sendFinished(true, downloadResultMessage(DownloadResult::Complete));
    DeviceSocket::flushEvents(kFinishedEventTimeoutMs);
    ESP.restart();
  }
  sendFinished(false, failure);
  updateRunning = false;
  vTaskDelete(NULL);
}

OtaStartResult startOTAUpdate(const std::string &url, uint32_t size, const char *sha256)
{
  bool expected = false;
  if (!updateRunning.compare_exchange_strong(expected, true))
  {
    return OtaStartResult::AlreadyRunning;
  }

  OtaParams *params = new OtaParams{url, size, {}};
  strlcpy(params->sha256, sha256, sizeof(params->sha256));
  if (xTaskCreatePinnedToCore(otaTask, "OTAUpdate", 8192, params, 1, NULL, 1) != pdPASS)
  {
    delete params;
    updateRunning = false;
    return OtaStartResult::TaskFailed;
  }
  return OtaStartResult::Started;
}
