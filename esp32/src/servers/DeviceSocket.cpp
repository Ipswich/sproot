#include "DeviceSocket.h"

#include <psa/crypto.h>

#include <deque>
#include <memory>
#include <mutex>

#include <DeviceSession.h>
#include <SensorCache.h>

#include "Version.h"
#include "crypto/PsaCrypto.h"
#include "device/DeviceSettings.h"
#include "outputs/Pca9685.h"
#include "sensors/SensorTask.h"
#include "utils/DeviceIdentity.h"

namespace
{
  const char kPath[] = "/api/ws";
  const size_t kMaxConnections = 3;
  const size_t kMaxQueuedEvents = 16;
  const uint32_t kReplySendTimeoutMs = 5000;
  const uint32_t kSenderIntervalMs = 20;

  const size_t kMaxCachedSensors = 32;
  const size_t kMaxWaitingPerSensor = 8;
  const uint32_t kKeepSensorMs = 5 * 60 * 1000;
  const uint32_t kMaxReadingAgeMs = 10000;

  enum class CryptoState
  {
    Testing,
    Ok,
    Failed
  };

  struct Connection
  {
    uint32_t clientId;
    uint32_t generation;
    std::unique_ptr<DeviceSession> session;
    std::vector<uint8_t> buffer;
    uint32_t openedAt;
  };

  struct Outbound
  {
    uint32_t generation;
    bool reply;
    std::string text;
    uint32_t queuedAt;
  };

  PsaCrypto crypto;
  std::recursive_mutex lock;
  AsyncWebSocket *ws = nullptr;
  std::vector<Connection> connections;
  uint32_t nextGeneration = 1;
  uint32_t activeGeneration = 0;

  volatile CryptoState cryptoState = CryptoState::Testing;
  NoiseKeypair nextEphemeral;
  bool ephemeralReady = false;

  SensorCache sensorCache(kMaxCachedSensors, kMaxWaitingPerSensor, kKeepSensorMs, kMaxReadingAgeMs);
  std::deque<Outbound> outbound;

  TaskHandle_t keygenTask = nullptr;
  TaskHandle_t senderTask = nullptr;

  Connection *findConnection(uint32_t clientId)
  {
    for (Connection &connection : connections)
    {
      if (connection.clientId == clientId)
      {
        return &connection;
      }
    }
    return nullptr;
  }

  Connection *activeConnection()
  {
    for (Connection &connection : connections)
    {
      if (activeGeneration != 0 && connection.generation == activeGeneration)
      {
        return &connection;
      }
    }
    return nullptr;
  }

  void forget(uint32_t clientId)
  {
    for (auto it = connections.begin(); it != connections.end(); ++it)
    {
      if (it->clientId == clientId)
      {
        if (it->generation == activeGeneration)
        {
          activeGeneration = 0;
          sensorCache.clearWaiting();
        }
        connections.erase(it);
        return;
      }
    }
  }

  void closeConnection(uint32_t clientId, SessionCloseReason reason)
  {
    Serial.printf("session %u closed: %s\n", (unsigned)clientId, sessionCloseReasonText(reason));
    if (ws)
    {
      if (AsyncWebSocketClient *client = ws->client(clientId))
      {
        client->close(sessionCloseCode(reason), sessionCloseReasonText(reason));
      }
    }
    forget(clientId);
  }

  class Ops : public DeviceOps
  {
  public:
    uint32_t generation = 0;

    OpOutcome handle(const DeviceRequest &request, JsonVariant result) override
    {
      if (SensorCache::isCachedOp(request.op))
      {
        return readFromCache(request, result);
      }
      switch (request.op)
      {
      case DeviceOp::Hello:
        result["version"] = VERSION;
        result["protocol"] = kProtocolVersion;
        result["hostName"] = getDeviceHostname();
        return OpOutcome::done();
      case DeviceOp::Ping:
        return OpOutcome::done();
      case DeviceOp::Pca9685Write:
      {
        if (!setPCA9685Pin(request.address, request.pin, request.value))
        {
          char message[48];
          snprintf(message, sizeof(message), "PCA9685 not found at address 0x%02x", request.address);
          return OpOutcome::failed(ProtocolErrorCode::NotFound, message);
        }
        result.set(serialized(pca9685WriteResult(request.address, request.pin, request.value)));
        return OpOutcome::done();
      }
      case DeviceOp::Update:
        return OpOutcome::failed(ProtocolErrorCode::DeviceError, "update is not available in this firmware");
      default:
        return OpOutcome::failed(ProtocolErrorCode::UnknownOp, "unknown op");
      }
    }

  private:
    OpOutcome readFromCache(const DeviceRequest &request, JsonVariant result)
    {
      ReadResult cached;
      switch (sensorCache.lookup(request, generation, millis(), cached))
      {
      case SensorCache::Lookup::Ready:
        if (!cached.ok)
        {
          return OpOutcome::failed(cached.code, cached.text);
        }
        result.set(serialized(cached.text));
        return OpOutcome::done();
      case SensorCache::Lookup::Waiting:
        notifySensorTask();
        return OpOutcome::deferred();
      case SensorCache::Lookup::Full:
        break;
      }
      return OpOutcome::failed(ProtocolErrorCode::Busy, "too many sensor reads are waiting");
    }
  } ops;

  /** Copies the pre-generated ephemeral key pair, generating one here when the background task has not. */
  bool peekEphemeral(NoiseKeypair &keypair)
  {
    if (!ephemeralReady)
    {
      if (!crypto.generateKeypair(nextEphemeral))
      {
        return false;
      }
      ephemeralReady = true;
    }
    keypair = nextEphemeral;
    return true;
  }

  void onEstablished(Connection &connection, uint32_t startedAt)
  {
    ephemeralReady = false;
    noiseSecureZero(&nextEphemeral, sizeof(nextEphemeral));
    if (keygenTask)
    {
      xTaskNotifyGive(keygenTask);
    }

    uint32_t clientId = connection.clientId;
    activeGeneration = connection.generation;
    sensorCache.clearWaiting();
    std::vector<uint32_t> others;
    for (const Connection &other : connections)
    {
      if (other.clientId != clientId)
      {
        others.push_back(other.clientId);
      }
    }
    for (uint32_t other : others)
    {
      closeConnection(other, SessionCloseReason::Replaced);
    }
    Serial.printf("session %u established in %u ms\n", (unsigned)clientId, (unsigned)(millis() - startedAt));
  }

  void handleMessage(AsyncWebSocketClient *client, Connection &connection)
  {
    uint32_t startedAt = millis();
    uint32_t clientId = connection.clientId;
    NoiseKeypair ephemeral;
    if (!connection.session->established())
    {
      if (cryptoState != CryptoState::Ok || !peekEphemeral(ephemeral))
      {
        closeConnection(clientId, SessionCloseReason::Internal);
        return;
      }
    }

    uint8_t key[32];
    bool hasKey = DeviceSettings::deviceKey(key);
    ops.generation = connection.generation;
    std::vector<uint8_t> message;
    message.swap(connection.buffer);
    std::vector<uint8_t> out;
    SessionStep step = connection.session->receive(message.data(), message.size(), hasKey ? key : nullptr,
                                                   ephemeral, ops, millis(), out);
    noiseSecureZero(key, sizeof(key));
    noiseSecureZero(&ephemeral, sizeof(ephemeral));

    switch (step.action)
    {
    case SessionStep::Action::Close:
      closeConnection(clientId, step.reason);
      return;
    case SessionStep::Action::Nothing:
      return;
    case SessionStep::Action::Send:
      break;
    }
    if (!client->binary(out.data(), out.size()))
    {
      closeConnection(clientId, SessionCloseReason::SendFailed);
      return;
    }
    if (step.established)
    {
      onEstablished(connection, startedAt);
    }
  }

  void handleData(AsyncWebSocketClient *client, Connection &connection, AwsFrameInfo *info, uint8_t *data,
                  size_t length)
  {
    if (info->len > kMaxDeviceMessage)
    {
      closeConnection(connection.clientId, SessionCloseReason::MessageTooLarge);
      return;
    }
    if (info->opcode != WS_BINARY || info->num != 0 || !info->final)
    {
      closeConnection(connection.clientId, SessionCloseReason::UnsupportedFrame);
      return;
    }
    if (info->index == 0)
    {
      connection.buffer.clear();
    }
    connection.buffer.insert(connection.buffer.end(), data, data + length);
    if (info->index + length == info->len)
    {
      handleMessage(client, connection);
    }
  }

  void onEvent(AsyncWebSocket *, AsyncWebSocketClient *client, AwsEventType type, void *arg, uint8_t *data,
               size_t length)
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    if (!ws)
    {
      return;
    }
    switch (type)
    {
    case WS_EVT_CONNECT:
      client->setCloseClientOnQueueFull(false);
      if (connections.size() >= kMaxConnections)
      {
        Serial.printf("session %u refused: too many connections\n", (unsigned)client->id());
        client->close(1013, "too many connections");
        return;
      }
      connections.push_back(
          {client->id(), nextGeneration++, std::unique_ptr<DeviceSession>(new DeviceSession(crypto, millis())), {},
           millis()});
      return;
    case WS_EVT_DISCONNECT:
      if (findConnection(client->id()))
      {
        Serial.printf("session %u disconnected by the peer or the network\n", (unsigned)client->id());
        forget(client->id());
      }
      return;
    case WS_EVT_DATA:
      if (Connection *connection = findConnection(client->id()))
      {
        handleData(client, *connection, static_cast<AwsFrameInfo *>(arg), data, length);
      }
      return;
    case WS_EVT_ERROR:
      Serial.printf("session %u error\n", (unsigned)client->id());
      return;
    default:
      return;
    }
  }

  void keygenLoop(void *)
  {
    bool passed = psaCryptoSelfTest(crypto);
    Serial.printf("crypto self-test: %s\n", passed ? "PASS" : "FAIL; refusing sessions");
    cryptoState = passed ? CryptoState::Ok : CryptoState::Failed;

    for (;;)
    {
      bool needed;
      {
        std::lock_guard<std::recursive_mutex> guard(lock);
        needed = !ephemeralReady;
      }
      if (needed && cryptoState == CryptoState::Ok)
      {
        NoiseKeypair keypair;
        if (crypto.generateKeypair(keypair))
        {
          std::lock_guard<std::recursive_mutex> guard(lock);
          if (!ephemeralReady)
          {
            nextEphemeral = keypair;
            ephemeralReady = true;
          }
        }
        else
        {
          Serial.println("failed to generate an ephemeral key; retrying");
        }
        noiseSecureZero(&keypair, sizeof(keypair));
      }
      ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(needed ? 1000 : 60000));
    }
  }

  /** Sends queued replies and events. Returns false when the front item has to wait for room to send. */
  bool sendNext()
  {
    Outbound &item = outbound.front();
    Connection *connection = activeConnection();
    AsyncWebSocketClient *client = connection && ws ? ws->client(connection->clientId) : nullptr;
    if (!client || item.generation != activeGeneration)
    {
      outbound.pop_front();
      return true;
    }
    if (!client->canSend())
    {
      if (!item.reply)
      {
        outbound.pop_front();
        return true;
      }
      if (millis() - item.queuedAt > kReplySendTimeoutMs)
      {
        outbound.pop_front();
        closeConnection(connection->clientId, SessionCloseReason::SendFailed);
        return true;
      }
      return false;
    }
    std::vector<uint8_t> frame;
    std::string text;
    text.swap(item.text);
    outbound.pop_front();
    if (!connection->session->encrypt(text, frame))
    {
      closeConnection(connection->clientId, SessionCloseReason::ReplyTooLarge);
    }
    else if (!client->binary(frame.data(), frame.size()))
    {
      closeConnection(connection->clientId, SessionCloseReason::SendFailed);
    }
    return true;
  }

  void senderLoop(void *)
  {
    for (;;)
    {
      ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(kSenderIntervalMs));
      std::lock_guard<std::recursive_mutex> guard(lock);
      while (!outbound.empty() && sendNext())
      {
      }
    }
  }

  void queue(uint32_t generation, bool reply, const std::string &text)
  {
    outbound.push_back({generation, reply, text, millis()});
    if (senderTask)
    {
      xTaskNotifyGive(senderTask);
    }
  }
}

namespace DeviceSocket
{
  void begin(AsyncWebServer &server)
  {
    if (!keygenTask)
    {
      psa_crypto_init();
      xTaskCreate(keygenLoop, "noiseKeygen", 6144, nullptr, 1, &keygenTask);
      xTaskCreate(senderLoop, "deviceSender", 6144, nullptr, 2, &senderTask);
      startSensorTask();
    }

    std::lock_guard<std::recursive_mutex> guard(lock);
    connections.clear();
    activeGeneration = 0;
    outbound.clear();
    sensorCache.clearWaiting();
    ws = new AsyncWebSocket(kPath);
    ws->onEvent(onEvent);
    server.addHandler(ws);
  }

  void stop()
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    if (!ws)
    {
      return;
    }
    for (const Connection &connection : connections)
    {
      Serial.printf("session %u closed: the device is leaving normal mode\n", (unsigned)connection.clientId);
    }
    ws->closeAll(1001, "the device is leaving normal mode");
    connections.clear();
    activeGeneration = 0;
    outbound.clear();
    sensorCache.clearWaiting();
    ws = nullptr;
  }

  void tick()
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    if (!ws)
    {
      return;
    }
    uint32_t now = millis();
    std::vector<uint32_t> timedOut;
    for (const Connection &connection : connections)
    {
      if (connection.session->timedOut(now))
      {
        timedOut.push_back(connection.clientId);
      }
    }
    for (uint32_t clientId : timedOut)
    {
      closeConnection(clientId, SessionCloseReason::TimedOut);
    }
    ws->cleanupClients(kMaxConnections + 1);
  }

  void sendEvent(const std::string &json)
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    size_t events = 0;
    for (const Outbound &item : outbound)
    {
      events += item.reply ? 0 : 1;
    }
    if (activeGeneration != 0 && events < kMaxQueuedEvents)
    {
      queue(activeGeneration, false, json);
    }
  }

  std::vector<DeviceRequest> dueSensorReads()
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    return sensorCache.due(millis());
  }

  void storeSensorRead(const DeviceRequest &read, const ReadResult &result)
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    for (const WaitingReply &waiting : sensorCache.store(read, result, millis()))
    {
      queue(waiting.session, true, formatReadReply(waiting.id, result));
    }
  }
}
