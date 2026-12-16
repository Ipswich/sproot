#include "otaUpdates/otaUpdates.h"

#include <SHA2Builder.h>
#include <Update.h>

#include <FirmwareUpload.h>

#include "servers/DeviceSocket.h"

namespace
{
  const uint32_t kStallTimeoutMs = 20000;
  const uint32_t kRestartReplyTimeoutMs = 2000;
  // AsyncWebSocket sends a frame from the TCP task some time after DeviceSocket hands it over.
  const uint32_t kRestartSendGraceMs = 1000;
  const UBaseType_t kQueueLength = 4;

  struct UpdateRequest
  {
    DeviceRequest request;
    uint32_t session;
  };

  class Sha2Hasher : public Sha256Hasher
  {
  public:
    void reset() override { sha_.begin(); }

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

  QueueHandle_t queue = nullptr;
  Sha2Hasher hasher;
  FirmwareUpload upload(hasher, kStallTimeoutMs);

  std::string failure(uint32_t id, ProtocolErrorCode code, const std::string &message)
  {
    Serial.printf("OTA update: %s\n", message.c_str());
    return formatErrorReply(true, id, code, message);
  }

  std::string begin(const UpdateRequest &item)
  {
    const DeviceRequest &request = item.request;
    bool replaced = false;
    UpdateResult result = upload.begin(item.session, request.size, request.sha256, millis(), replaced);
    if (replaced)
    {
      Update.abort();
      Serial.println("OTA update: replaced an update from a closed session");
    }
    switch (result)
    {
    case UpdateResult::Ok:
      break;
    case UpdateResult::Busy:
      return formatErrorReply(true, request.id, ProtocolErrorCode::Busy, updateResultMessage(result));
    default:
      return failure(request.id, ProtocolErrorCode::InvalidParams, updateResultMessage(result));
    }
    if (!Update.begin(request.size))
    {
      upload.abort();
      return failure(request.id, ProtocolErrorCode::DeviceError,
                     "Not enough space for the update: " + std::string(Update.errorString()));
    }
    Serial.printf("OTA update: receiving %u bytes\n", (unsigned)request.size);
    return formatResultReply(request.id, "{}");
  }

  std::string chunk(const UpdateRequest &item)
  {
    const DeviceRequest &request = item.request;
    UpdateResult result = upload.checkChunk(item.session, request.offset, request.data.size());
    switch (result)
    {
    case UpdateResult::Ok:
      break;
    case UpdateResult::NotStarted:
      return formatErrorReply(true, request.id, ProtocolErrorCode::DeviceError, updateResultMessage(result));
    default:
      return formatErrorReply(true, request.id, ProtocolErrorCode::InvalidParams, updateResultMessage(result));
    }
    if (Update.write(const_cast<uint8_t *>(request.data.data()), request.data.size()) != request.data.size())
    {
      std::string message = "Writing the update failed: " + std::string(Update.errorString());
      Update.abort();
      upload.abort();
      return failure(request.id, ProtocolErrorCode::DeviceError, message);
    }
    upload.addChunk(request.data.data(), request.data.size(), millis());
    return formatResultReply(request.id, updateChunkResult(upload.received()));
  }

  /** Returns the reply, and sets `restart` once the new firmware is ready to boot. */
  std::string end(const UpdateRequest &item, bool &restart)
  {
    const DeviceRequest &request = item.request;
    UpdateResult result = upload.finish(item.session);
    if (result == UpdateResult::NotStarted)
    {
      return formatErrorReply(true, request.id, ProtocolErrorCode::DeviceError, updateResultMessage(result));
    }
    if (result != UpdateResult::Ok)
    {
      Update.abort();
      return failure(request.id, ProtocolErrorCode::DeviceError, updateResultMessage(result));
    }
    if (!Update.end())
    {
      return failure(request.id, ProtocolErrorCode::DeviceError,
                     "Finishing the update failed: " + std::string(Update.errorString()));
    }
    Serial.println("OTA update succeeded; restarting");
    restart = true;
    return formatResultReply(request.id, "{}");
  }

  void updateLoop(void *)
  {
    for (;;)
    {
      UpdateRequest *item = nullptr;
      if (xQueueReceive(queue, &item, pdMS_TO_TICKS(1000)) != pdTRUE)
      {
        if (upload.stalled(millis()))
        {
          Update.abort();
          upload.abort();
          Serial.println("OTA update: abandoned after no chunk arrived for 20 s");
        }
        continue;
      }

      bool restart = false;
      std::string reply;
      switch (item->request.op)
      {
      case DeviceOp::UpdateBegin:
        reply = begin(*item);
        break;
      case DeviceOp::UpdateChunk:
        reply = chunk(*item);
        break;
      default:
        reply = end(*item, restart);
        break;
      }
      DeviceSocket::sendReply(item->session, reply);
      delete item;

      if (restart)
      {
        DeviceSocket::flush(kRestartReplyTimeoutMs);
        delay(kRestartSendGraceMs);
        ESP.restart();
      }
    }
  }
}

void startUpdateTask()
{
  if (queue)
  {
    return;
  }
  queue = xQueueCreate(kQueueLength, sizeof(UpdateRequest *));
  xTaskCreatePinnedToCore(updateLoop, "OTAUpdate", 8192, nullptr, 1, nullptr, 1);
}

bool queueUpdateRequest(const DeviceRequest &request, uint32_t session)
{
  if (!queue)
  {
    return false;
  }
  UpdateRequest *item = new UpdateRequest{request, session};
  if (xQueueSend(queue, &item, 0) != pdTRUE)
  {
    delete item;
    return false;
  }
  return true;
}
