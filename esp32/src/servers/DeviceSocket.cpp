#include "DeviceSocket.h"

#include <psa/crypto.h>

#include <deque>
#include <memory>
#include <mutex>

#include <DeviceSession.h>
#include <SensorCache.h>
#include <SessionAdmission.h>

#include "Version.h"
#include "crypto/PsaCrypto.h"
#include "device/DeviceSettings.h"
#include "otaUpdates/otaUpdates.h"
#include "outputs/OutputSafety.h"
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
    uint32_t remoteIp;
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

  struct PendingClose
  {
    uint32_t clientId;
    SessionCloseReason reason;
  };

  PsaCrypto crypto;

  // Lock order: sendLock, then the WebSocket library's own locks or `lock`. `lock` guards this file's state and is
  // never held while calling into AsyncWebSocket, because the library calls onEvent while holding its client list
  // lock. sendLock is held from encrypting a frame until it is queued, so frames go out in nonce order.
  std::recursive_mutex sendLock;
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

  /** Forgets a session and records it to close once `lock` is released. */
  void markClosed(std::vector<PendingClose> &closes, uint32_t clientId, SessionCloseReason reason)
  {
    Serial.printf("session %u closed: %s\n", (unsigned)clientId, sessionCloseReasonText(reason));
    forget(clientId);
    closes.push_back({clientId, reason});
  }

  /** Sends the close frames. Called without `lock`. */
  void sendCloses(AsyncWebSocket *socket, const std::vector<PendingClose> &closes)
  {
    if (!socket)
    {
      return;
    }
    for (const PendingClose &close : closes)
    {
      socket->close(close.clientId, sessionCloseCode(close.reason), sessionCloseReasonText(close.reason));
    }
  }

  /** Makes `generation` the session that receives events and deferred replies, and drops the old session's waits. */
  void activate(uint32_t generation)
  {
    activeGeneration = generation;
    sensorCache.clearWaiting();
  }

  class Ops : public DeviceOps
  {
  public:
    uint32_t generation = 0;
    bool confirmedNow = false;

    void sessionConfirmed() override
    {
      confirmedNow = true;
      activate(generation);
    }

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
        Pca9685Write written = setPCA9685Pin(request.address, request.pin, request.value);
        if (written == Pca9685Write::NotFound)
        {
          char message[48];
          snprintf(message, sizeof(message), "PCA9685 not found at address 0x%02x", request.address);
          return OpOutcome::failed(ProtocolErrorCode::NotFound, message);
        }
        if (written == Pca9685Write::WrittenAfterReset)
        {
          OutputSafety::chipReset(request.address);
        }
        result.set(serialized(pca9685WriteResult(request.address, request.pin, request.value)));
        return OpOutcome::done();
      }
      case DeviceOp::Pca9685Failsafe:
        OutputSafety::setFailsafe(request.address, request.pin, request.hold, request.value);
        result.set(serialized(pca9685FailsafeResult(request.address, request.pin, request.hold, request.value)));
        return OpOutcome::done();
      case DeviceOp::Pca9685FailsafeClear:
        OutputSafety::clearFailsafe();
        return OpOutcome::done();
      case DeviceOp::UpdateBegin:
      case DeviceOp::UpdateChunk:
      case DeviceOp::UpdateEnd:
        if (!queueUpdateRequest(request, generation))
        {
          return OpOutcome::failed(ProtocolErrorCode::Busy, "Too many update requests are waiting");
        }
        return OpOutcome::deferred();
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

  /** Discards the ephemeral key pair a handshake used, and has the key generation task make the next one. */
  void rotateEphemeral()
  {
    ephemeralReady = false;
    noiseSecureZero(&nextEphemeral, sizeof(nextEphemeral));
    if (keygenTask)
    {
      xTaskNotifyGive(keygenTask);
    }
  }

  /** Closes every session but `clientId`'s, once its first message shows it is Sproot. */
  void replaceOthers(uint32_t clientId, std::vector<PendingClose> &closes)
  {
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
      markClosed(closes, other, SessionCloseReason::Replaced);
    }
  }

  /** Runs a complete message through the session. Returns true when `out` holds a frame to send. */
  bool handleMessage(Connection &connection, std::vector<uint8_t> &out, std::vector<PendingClose> &closes)
  {
    uint32_t startedAt = millis();
    uint32_t clientId = connection.clientId;
    NoiseKeypair ephemeral;
    if (!connection.session->established())
    {
      if (cryptoState != CryptoState::Ok || !peekEphemeral(ephemeral))
      {
        markClosed(closes, clientId, SessionCloseReason::Internal);
        return false;
      }
    }

    uint8_t key[32];
    bool hasKey = DeviceSettings::deviceKey(key);
    DeviceSession &session = *connection.session;
    ops.generation = connection.generation;
    ops.confirmedNow = false;
    std::vector<uint8_t> message;
    message.swap(connection.buffer);
    SessionStep step =
        session.receive(message.data(), message.size(), hasKey ? key : nullptr, ephemeral, ops, millis(), out);
    noiseSecureZero(key, sizeof(key));
    noiseSecureZero(&ephemeral, sizeof(ephemeral));

    if (step.established)
    {
      rotateEphemeral();
      Serial.printf("session %u handshake done in %u ms\n", (unsigned)clientId, (unsigned)(millis() - startedAt));
    }
    if (ops.confirmedNow)
    {
      Serial.printf("session %u confirmed\n", (unsigned)clientId);
      replaceOthers(clientId, closes);
    }
    if (step.action != SessionStep::Action::Close && session.confirmed())
    {
      OutputSafety::heardFromSproot();
    }

    switch (step.action)
    {
    case SessionStep::Action::Close:
      markClosed(closes, clientId, step.reason);
      return false;
    case SessionStep::Action::Nothing:
      return false;
    case SessionStep::Action::Send:
      break;
    }
    return true;
  }

  void handleData(AsyncWebSocket *socket, AsyncWebSocketClient *client, AwsFrameInfo *info, uint8_t *data,
                  size_t length)
  {
    std::lock_guard<std::recursive_mutex> sending(sendLock);
    uint32_t clientId = client->id();
    std::vector<PendingClose> closes;
    std::vector<uint8_t> out;
    bool send = false;
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      Connection *connection = socket == ws ? findConnection(clientId) : nullptr;
      if (!connection)
      {
        return;
      }
      if (info->len > kMaxDeviceMessage)
      {
        markClosed(closes, clientId, SessionCloseReason::MessageTooLarge);
      }
      else if (info->opcode != WS_BINARY || info->num != 0 || !info->final)
      {
        markClosed(closes, clientId, SessionCloseReason::UnsupportedFrame);
      }
      else
      {
        if (info->index == 0)
        {
          connection->buffer.clear();
        }
        connection->buffer.insert(connection->buffer.end(), data, data + length);
        if (info->index + length == info->len)
        {
          send = handleMessage(*connection, out, closes);
        }
      }
    }
    if (send && !client->binary(out.data(), out.size()))
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      if (findConnection(clientId))
      {
        markClosed(closes, clientId, SessionCloseReason::SendFailed);
      }
    }
    sendCloses(socket, closes);
  }

  void onEvent(AsyncWebSocket *socket, AsyncWebSocketClient *client, AwsEventType type, void *arg, uint8_t *data,
               size_t length)
  {
    switch (type)
    {
    case WS_EVT_CONNECT:
    {
      client->setCloseClientOnQueueFull(false);
      uint32_t remoteIp = static_cast<uint32_t>(client->remoteIP());
      bool accepted = false;
      std::vector<PendingClose> closes;
      {
        std::lock_guard<std::recursive_mutex> guard(lock);
        if (socket != ws)
        {
          return;
        }
        std::vector<OpenConnection> open;
        for (const Connection &connection : connections)
        {
          open.push_back({connection.clientId, connection.remoteIp, connection.session->confirmed()});
        }
        AdmissionPlan plan = planAdmission(open, remoteIp, kMaxConnections);
        for (uint32_t evicted : plan.close)
        {
          markClosed(closes, evicted, SessionCloseReason::Evicted);
        }
        if (plan.admit)
        {
          connections.push_back({client->id(), remoteIp, nextGeneration++,
                                 std::unique_ptr<DeviceSession>(new DeviceSession(crypto, millis())), {}, millis()});
          accepted = true;
        }
      }
      sendCloses(socket, closes);
      if (!accepted)
      {
        Serial.printf("session %u refused: too many connections\n", (unsigned)client->id());
        client->close(1013, "too many connections");
      }
      return;
    }
    case WS_EVT_DISCONNECT:
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      if (findConnection(client->id()))
      {
        Serial.printf("session %u disconnected by the peer or the network\n", (unsigned)client->id());
        forget(client->id());
      }
      return;
    }
    case WS_EVT_DATA:
      handleData(socket, client, static_cast<AwsFrameInfo *>(arg), data, length);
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

  enum class SendResult
  {
    Sent,
    Wait,
    Empty
  };

  /** Sends the front queued reply or event, or drops it when its session is gone. */
  SendResult sendNext()
  {
    AsyncWebSocket *socket;
    uint32_t clientId;
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      socket = ws;
      if (outbound.empty())
      {
        return SendResult::Empty;
      }
      Connection *connection = activeConnection();
      if (!socket || !connection || outbound.front().generation != activeGeneration)
      {
        outbound.pop_front();
        return SendResult::Sent;
      }
      clientId = connection->clientId;
    }

    bool writable = socket->availableForWrite(clientId);

    std::vector<PendingClose> closes;
    std::vector<uint8_t> frame;
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      Connection *connection = activeConnection();
      if (outbound.empty() || !connection || connection->clientId != clientId)
      {
        return SendResult::Sent;
      }
      Outbound &item = outbound.front();
      if (!writable)
      {
        if (item.reply && millis() - item.queuedAt <= kReplySendTimeoutMs)
        {
          return SendResult::Wait;
        }
        bool reply = item.reply;
        outbound.pop_front();
        if (reply)
        {
          markClosed(closes, clientId, SessionCloseReason::SendFailed);
        }
      }
      else
      {
        std::string text;
        text.swap(item.text);
        outbound.pop_front();
        if (!connection->session->encrypt(text, frame))
        {
          markClosed(closes, clientId, SessionCloseReason::ReplyTooLarge);
        }
      }
    }

    if (!frame.empty() && !socket->binary(clientId, frame.data(), frame.size()))
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      if (findConnection(clientId))
      {
        markClosed(closes, clientId, SessionCloseReason::SendFailed);
      }
    }
    sendCloses(socket, closes);
    return SendResult::Sent;
  }

  void senderLoop(void *)
  {
    for (;;)
    {
      ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(kSenderIntervalMs));
      std::lock_guard<std::recursive_mutex> sending(sendLock);
      while (sendNext() == SendResult::Sent)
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
      startUpdateTask();
    }

    AsyncWebSocket *socket = new AsyncWebSocket(kPath);
    socket->onEvent(onEvent);
    {
      std::lock_guard<std::recursive_mutex> sending(sendLock);
      std::lock_guard<std::recursive_mutex> guard(lock);
      connections.clear();
      activeGeneration = 0;
      outbound.clear();
      sensorCache.clearWaiting();
      ws = socket;
    }
    server.addHandler(socket);
  }

  void stop()
  {
    std::lock_guard<std::recursive_mutex> sending(sendLock);
    AsyncWebSocket *socket;
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      socket = ws;
      if (!socket)
      {
        return;
      }
      for (const Connection &connection : connections)
      {
        Serial.printf("session %u closed: the device is leaving normal mode\n", (unsigned)connection.clientId);
      }
      connections.clear();
      activeGeneration = 0;
      outbound.clear();
      sensorCache.clearWaiting();
      ws = nullptr;
    }
    socket->closeAll(1001, "the device is leaving normal mode");
  }

  void tick()
  {
    AsyncWebSocket *socket;
    std::vector<PendingClose> closes;
    {
      std::lock_guard<std::recursive_mutex> guard(lock);
      socket = ws;
      if (!socket)
      {
        return;
      }
      uint32_t now = millis();
      std::vector<PendingClose> timedOut;
      for (const Connection &connection : connections)
      {
        if (connection.session->timedOut(now))
        {
          timedOut.push_back({connection.clientId, connection.session->timeoutReason()});
        }
      }
      for (const PendingClose &close : timedOut)
      {
        markClosed(closes, close.clientId, close.reason);
      }
    }
    sendCloses(socket, closes);
    socket->cleanupClients(kMaxConnections + 1);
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

  void sendReply(uint32_t session, const std::string &json)
  {
    std::lock_guard<std::recursive_mutex> guard(lock);
    queue(session, true, json);
  }

  void flush(uint32_t timeoutMs)
  {
    uint32_t startedAt = millis();
    while (millis() - startedAt < timeoutMs)
    {
      {
        std::lock_guard<std::recursive_mutex> guard(lock);
        if (outbound.empty())
        {
          return;
        }
      }
      delay(kSenderIntervalMs);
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
