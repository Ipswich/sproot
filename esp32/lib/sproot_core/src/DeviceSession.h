#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "DeviceProtocol.h"
#include "Noise.h"

/** Why the device ended a session. Each has a log message and a WebSocket close code. */
enum class SessionCloseReason
{
  NoDeviceKey,
  HandshakeFailed,
  DecryptFailed,
  MessageTooLarge,
  UnsupportedFrame,
  Replaced,
  TimedOut,
  SendFailed,
  ReplyTooLarge,
  NotConfirmed,
  Evicted,
  Internal
};

const char *sessionCloseReasonText(SessionCloseReason reason);

/**
 * 1008 (policy violation) for key problems and a session never confirmed, 1009 for size, 1000 when replaced, 1001 on
 * timeout, 1013 (try again later) when evicted, 1011 otherwise.
 */
uint16_t sessionCloseCode(SessionCloseReason reason);

/** The session timeout: a confirmed session with no message for this long is closed. */
constexpr uint32_t kSessionTimeoutMs = 20000;

/**
 * How long a connection may stay open before its session is confirmed. Sproot finishes the handshake in about 300 ms
 * and sends its first request straight after, so only a client without the key reaches this.
 */
constexpr uint32_t kConfirmTimeoutMs = 5000;

/** What the WebSocket layer does after a message arrives. */
struct SessionStep
{
  enum class Action
  {
    /** Send `out` as one binary message. */
    Send,
    /** Send nothing now; the reply was deferred. */
    Nothing,
    /** Close the connection with `reason`. */
    Close
  };

  Action action = Action::Nothing;
  SessionCloseReason reason = SessionCloseReason::Internal;
  /** True when this message completed the handshake, which used the responder's ephemeral key pair. */
  bool established = false;
};

/**
 * The device's side of one WebSocket connection: the Noise responder handshake, then encrypted requests and
 * replies. Not thread-safe; the caller serializes access.
 */
class DeviceSession
{
public:
  DeviceSession(NoiseCrypto &crypto, uint32_t now) : crypto_(crypto), openedAt_(now), lastReceivedAt_(now) {}
  DeviceSession(const DeviceSession &) = delete;
  DeviceSession &operator=(const DeviceSession &) = delete;

  /**
   * Handles one complete binary message. Before the handshake it is the initiator's first handshake message;
   * `key` is the device key, or null when the device has none, and `ephemeral` the responder's key pair.
   * Afterwards it is an encrypted request, which `ops` carries out.
   */
  SessionStep receive(const uint8_t *data, size_t length, const uint8_t *key, const NoiseKeypair &ephemeral,
                      DeviceOps &ops, uint32_t now, std::vector<uint8_t> &out);

  /** Encrypts a reply or event into `out`. Fails before the handshake, or for a message over kMaxDeviceMessage. */
  bool encrypt(const std::string &plaintext, std::vector<uint8_t> &out);

  bool established() const { return established_; }

  /**
   * True once a message after the handshake has decrypted. A recorded first handshake message can be replayed to
   * complete a handshake, but only the initiator that wrote it holds the keys to send the next message.
   */
  bool confirmed() const { return confirmed_; }
  /**
   * True when the session should close: kConfirmTimeoutMs after it opened while unconfirmed, whatever it sent, then
   * kSessionTimeoutMs after its last message.
   */
  bool timedOut(uint32_t now) const
  {
    return confirmed_ ? now - lastReceivedAt_ >= kSessionTimeoutMs : now - openedAt_ >= kConfirmTimeoutMs;
  }

  /** The reason to give when timedOut() is true. */
  SessionCloseReason timeoutReason() const
  {
    return confirmed_ ? SessionCloseReason::TimedOut : SessionCloseReason::NotConfirmed;
  }

private:
  SessionStep handshake(const uint8_t *data, size_t length, const uint8_t *key, const NoiseKeypair &ephemeral,
                        std::vector<uint8_t> &out);

  NoiseCrypto &crypto_;
  NoiseCipherState send_;
  NoiseCipherState receive_;
  bool established_ = false;
  bool confirmed_ = false;
  uint32_t openedAt_;
  uint32_t lastReceivedAt_;
};
