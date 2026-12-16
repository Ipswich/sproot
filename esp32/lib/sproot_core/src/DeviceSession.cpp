#include "DeviceSession.h"

#include <cstring>

namespace
{
  SessionStep closeWith(SessionCloseReason reason)
  {
    SessionStep step;
    step.action = SessionStep::Action::Close;
    step.reason = reason;
    return step;
  }
}

const char *sessionCloseReasonText(SessionCloseReason reason)
{
  switch (reason)
  {
  case SessionCloseReason::NoDeviceKey:
    return "the device has no key; provision it over USB";
  case SessionCloseReason::HandshakeFailed:
    return "handshake failed: wrong key or protocol version";
  case SessionCloseReason::DecryptFailed:
    return "a message failed to decrypt";
  case SessionCloseReason::MessageTooLarge:
    return "message too large";
  case SessionCloseReason::UnsupportedFrame:
    return "only single-frame binary messages are supported";
  case SessionCloseReason::Replaced:
    return "replaced by a newer session";
  case SessionCloseReason::TimedOut:
    return "no message within the session timeout";
  case SessionCloseReason::SendFailed:
    return "a send failed";
  case SessionCloseReason::ReplyTooLarge:
    return "a reply was too large to send";
  case SessionCloseReason::NotConfirmed:
    return "no valid request within the confirmation timeout";
  case SessionCloseReason::Evicted:
    return "closed to make room for a newer connection";
  case SessionCloseReason::Internal:
    return "internal error";
  }
  return "internal error";
}

uint16_t sessionCloseCode(SessionCloseReason reason)
{
  switch (reason)
  {
  case SessionCloseReason::NoDeviceKey:
  case SessionCloseReason::HandshakeFailed:
  case SessionCloseReason::DecryptFailed:
  case SessionCloseReason::NotConfirmed:
    return 1008;
  case SessionCloseReason::Evicted:
    return 1013;
  case SessionCloseReason::MessageTooLarge:
    return 1009;
  case SessionCloseReason::UnsupportedFrame:
    return 1003;
  case SessionCloseReason::Replaced:
    return 1000;
  case SessionCloseReason::TimedOut:
    return 1001;
  case SessionCloseReason::SendFailed:
  case SessionCloseReason::ReplyTooLarge:
  case SessionCloseReason::Internal:
    return 1011;
  }
  return 1011;
}

SessionStep DeviceSession::receive(const uint8_t *data, size_t length, const uint8_t *key,
                                   const NoiseKeypair &ephemeral, DeviceOps &ops, uint32_t now,
                                   std::vector<uint8_t> &out)
{
  lastReceivedAt_ = now;
  if (length > kMaxDeviceMessage)
  {
    return closeWith(SessionCloseReason::MessageTooLarge);
  }
  if (!established_)
  {
    return handshake(data, length, key, ephemeral, out);
  }

  std::vector<uint8_t> plain(length);
  size_t plainLength = 0;
  if (!receive_.decrypt(nullptr, 0, data, length, plain.data(), plainLength))
  {
    return closeWith(SessionCloseReason::DecryptFailed);
  }
  if (!confirmed_)
  {
    confirmed_ = true;
    ops.sessionConfirmed();
  }

  std::string reply;
  if (!dispatchDeviceRequest(reinterpret_cast<const char *>(plain.data()), plainLength, ops, reply))
  {
    return SessionStep();
  }
  if (!encrypt(reply, out))
  {
    return closeWith(SessionCloseReason::ReplyTooLarge);
  }
  SessionStep step;
  step.action = SessionStep::Action::Send;
  return step;
}

SessionStep DeviceSession::handshake(const uint8_t *data, size_t length, const uint8_t *key,
                                     const NoiseKeypair &ephemeral, std::vector<uint8_t> &out)
{
  if (key == nullptr)
  {
    return closeWith(SessionCloseReason::NoDeviceKey);
  }
  NoiseHandshake handshake(crypto_, false, key, reinterpret_cast<const uint8_t *>(kNoisePrologue),
                           std::strlen(kNoisePrologue), &ephemeral);
  std::vector<uint8_t> payload(length);
  size_t payloadLength = 0;
  if (handshake.readMessage(data, length, payload.data(), payload.size(), payloadLength) != NoiseError::None)
  {
    return closeWith(SessionCloseReason::HandshakeFailed);
  }
  out.resize(32 + NOISE_TAG_LEN);
  size_t outLength = 0;
  if (handshake.writeMessage(nullptr, 0, out.data(), out.size(), outLength) != NoiseError::None ||
      !handshake.split(send_, receive_))
  {
    return closeWith(SessionCloseReason::HandshakeFailed);
  }
  out.resize(outLength);
  established_ = true;
  SessionStep step;
  step.action = SessionStep::Action::Send;
  step.established = true;
  return step;
}

bool DeviceSession::encrypt(const std::string &plaintext, std::vector<uint8_t> &out)
{
  if (!established_ || plaintext.size() + NOISE_TAG_LEN > kMaxDeviceMessage)
  {
    return false;
  }
  out.resize(plaintext.size() + NOISE_TAG_LEN);
  size_t outLength = 0;
  if (!send_.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>(plaintext.data()), plaintext.size(), out.data(),
                     outLength))
  {
    return false;
  }
  out.resize(outLength);
  return true;
}
