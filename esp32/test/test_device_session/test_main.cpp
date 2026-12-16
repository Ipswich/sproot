#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include <DeviceSession.h>

#include "../support/OpenSslCrypto.h"

static OpenSslCrypto crypto;
static const uint8_t kKey[32] = {0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb,
                                 0xcc, 0xdd, 0xee, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06,
                                 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10};

class EchoOps : public DeviceOps
{
public:
  int calls = 0;
  int confirmations = 0;
  /** The number of requests handled when the session was confirmed, or -1 before then. */
  int callsAtConfirmation = -1;
  bool defer = false;

  void sessionConfirmed() override
  {
    confirmations++;
    callsAtConfirmation = calls;
  }

  OpOutcome handle(const DeviceRequest &request, JsonVariant result) override
  {
    calls++;
    if (defer)
    {
      return OpOutcome::deferred();
    }
    result["op"] = deviceOpName(request.op);
    return OpOutcome::done();
  }
};

/** Sproot's side: the initiator, as the server runs it. */
struct Initiator
{
  NoiseHandshake handshake;
  NoiseCipherState send, receive;

  explicit Initiator(const uint8_t *key, const char *prologue = kNoisePrologue)
      : handshake(crypto, true, key, reinterpret_cast<const uint8_t *>(prologue), std::strlen(prologue))
  {
  }

  std::vector<uint8_t> first()
  {
    std::vector<uint8_t> out(48);
    size_t length = 0;
    TEST_ASSERT_TRUE(handshake.writeMessage(nullptr, 0, out.data(), out.size(), length) == NoiseError::None);
    out.resize(length);
    return out;
  }

  void finish(const std::vector<uint8_t> &reply)
  {
    uint8_t payload[64];
    size_t length = 0;
    TEST_ASSERT_TRUE(handshake.readMessage(reply.data(), reply.size(), payload, sizeof(payload), length) ==
                     NoiseError::None);
    TEST_ASSERT_EQUAL(0, length);
    TEST_ASSERT_TRUE(handshake.split(send, receive));
  }

  std::vector<uint8_t> encrypt(const std::string &text)
  {
    std::vector<uint8_t> out(text.size() + NOISE_TAG_LEN);
    size_t length = 0;
    TEST_ASSERT_TRUE(
        send.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>(text.data()), text.size(), out.data(), length));
    out.resize(length);
    return out;
  }

  std::string decrypt(const std::vector<uint8_t> &data)
  {
    std::vector<uint8_t> out(data.size());
    size_t length = 0;
    TEST_ASSERT_TRUE(receive.decrypt(nullptr, 0, data.data(), data.size(), out.data(), length));
    return std::string(reinterpret_cast<const char *>(out.data()), length);
  }
};

static NoiseKeypair ephemeral;

void setUp() { crypto.generateKeypair(ephemeral); }
void tearDown() { TEST_ASSERT_EQUAL_INT_MESSAGE(0, crypto.liveKeys, "an AEAD key was not destroyed"); }

static void establish(DeviceSession &session, Initiator &initiator, EchoOps &ops)
{
  std::vector<uint8_t> first = initiator.first(), out;
  SessionStep step = session.receive(first.data(), first.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Send);
  TEST_ASSERT_TRUE(step.established);
  TEST_ASSERT_TRUE(session.established());
  TEST_ASSERT_EQUAL_HEX8_ARRAY(ephemeral.pub, out.data(), 32);
  initiator.finish(out);
}

void test_handshake_then_request_and_reply()
{
  {
    DeviceSession session(crypto, 0);
    Initiator initiator(kKey);
    EchoOps ops;
    establish(session, initiator, ops);

    std::vector<uint8_t> request = initiator.encrypt("{\"id\":7,\"op\":\"ping\"}"), out;
    SessionStep step = session.receive(request.data(), request.size(), kKey, ephemeral, ops, 100, out);
    TEST_ASSERT_TRUE(step.action == SessionStep::Action::Send);
    TEST_ASSERT_FALSE(step.established);
    TEST_ASSERT_EQUAL_STRING("{\"id\":7,\"result\":{\"op\":\"ping\"}}", initiator.decrypt(out).c_str());
    TEST_ASSERT_EQUAL(1, ops.calls);
  }
}

void test_an_invalid_request_gets_an_error_reply()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":8,\"op\":\"reboot\"}"), out;
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_EQUAL_STRING("{\"id\":8,\"error\":{\"code\":\"unknown_op\",\"message\":\"unknown op\"}}",
                           initiator.decrypt(out).c_str());
  TEST_ASSERT_EQUAL(0, ops.calls);
  TEST_ASSERT_TRUE_MESSAGE(session.confirmed(), "a request that decrypts confirms the session even when invalid");
  TEST_ASSERT_EQUAL(1, ops.confirmations);
}

void test_a_deferred_reply_sends_nothing_then_encrypts_later()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  ops.defer = true;
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":9,\"op\":\"ds18b20Addresses\"}"), out;
  SessionStep step = session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Nothing);

  std::vector<uint8_t> later;
  TEST_ASSERT_TRUE(session.encrypt("{\"id\":9,\"result\":{\"addresses\":[]}}", later));
  TEST_ASSERT_EQUAL_STRING("{\"id\":9,\"result\":{\"addresses\":[]}}", initiator.decrypt(later).c_str());
}

void test_a_device_with_no_key_refuses_every_handshake()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  std::vector<uint8_t> first = initiator.first(), out;
  SessionStep step = session.receive(first.data(), first.size(), nullptr, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Close);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::NoDeviceKey);
  TEST_ASSERT_FALSE(session.established());
}

void test_a_wrong_key_fails_the_handshake()
{
  uint8_t wrongKey[32] = {9};
  DeviceSession session(crypto, 0);
  Initiator initiator(wrongKey);
  EchoOps ops;
  std::vector<uint8_t> first = initiator.first(), out;
  SessionStep step = session.receive(first.data(), first.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Close);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::HandshakeFailed);
  TEST_ASSERT_FALSE(session.established());
}

void test_another_protocol_version_fails_the_handshake()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey, "sproot/2");
  EchoOps ops;
  std::vector<uint8_t> first = initiator.first(), out;
  SessionStep step = session.receive(first.data(), first.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::HandshakeFailed);
}

void test_a_request_before_the_handshake_fails_it()
{
  DeviceSession session(crypto, 0);
  EchoOps ops;
  std::string plain = "{\"id\":1,\"op\":\"ping\",\"padding\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}";
  std::vector<uint8_t> out;
  SessionStep step = session.receive(reinterpret_cast<const uint8_t *>(plain.data()), plain.size(), kKey, ephemeral,
                                     ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Close);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::HandshakeFailed);
  TEST_ASSERT_EQUAL(0, ops.calls);

  DeviceSession shortSession(crypto, 0);
  step = shortSession.receive(reinterpret_cast<const uint8_t *>("{}"), 2, kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::HandshakeFailed);
}

void test_a_message_that_fails_to_decrypt_closes_the_session()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":1,\"op\":\"ping\"}"), out;
  request[0] ^= 1;
  SessionStep step = session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Close);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::DecryptFailed);
  TEST_ASSERT_EQUAL(0, ops.calls);
  TEST_ASSERT_FALSE(session.confirmed());
  TEST_ASSERT_EQUAL(0, ops.confirmations);
}

void test_the_handshake_alone_does_not_confirm_the_session()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  TEST_ASSERT_FALSE(session.confirmed());
  TEST_ASSERT_EQUAL(0, ops.confirmations);
}

void test_the_first_request_confirms_the_session_before_it_is_handled()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);

  std::vector<uint8_t> request = initiator.encrypt("{\"id\":1,\"op\":\"hello\"}"), out;
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(session.confirmed());
  TEST_ASSERT_EQUAL(1, ops.confirmations);
  TEST_ASSERT_EQUAL_MESSAGE(0, ops.callsAtConfirmation, "the session is confirmed before its first request runs");
  TEST_ASSERT_EQUAL(1, ops.calls);

  request = initiator.encrypt("{\"id\":2,\"op\":\"ping\"}");
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_EQUAL_MESSAGE(1, ops.confirmations, "a session is confirmed only once");
  TEST_ASSERT_EQUAL(2, ops.calls);
}

void test_a_deferred_first_request_still_confirms_the_session()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  ops.defer = true;
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":1,\"op\":\"ds18b20Addresses\"}"), out;
  SessionStep step = session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.action == SessionStep::Action::Nothing);
  TEST_ASSERT_TRUE(session.confirmed());
  TEST_ASSERT_EQUAL(0, ops.callsAtConfirmation);
}

void test_a_replayed_first_handshake_message_never_confirms()
{
  Initiator sproot(kKey);
  std::vector<uint8_t> first = sproot.first();

  DeviceSession genuine(crypto, 0);
  EchoOps genuineOps;
  std::vector<uint8_t> reply;
  genuine.receive(first.data(), first.size(), kKey, ephemeral, genuineOps, 0, reply);
  sproot.finish(reply);
  std::vector<uint8_t> hello = sproot.encrypt("{\"id\":1,\"op\":\"hello\"}"), out;
  genuine.receive(hello.data(), hello.size(), kKey, ephemeral, genuineOps, 0, out);
  TEST_ASSERT_TRUE(genuine.confirmed());

  // An eavesdropper replays the recorded first message on a new connection. The device answers with a fresh
  // ephemeral key, as it does after every handshake.
  NoiseKeypair nextEphemeral;
  crypto.generateKeypair(nextEphemeral);
  DeviceSession replayed(crypto, 0);
  EchoOps replayedOps;
  SessionStep step = replayed.receive(first.data(), first.size(), kKey, nextEphemeral, replayedOps, 0, out);
  TEST_ASSERT_TRUE_MESSAGE(step.established, "NNpsk0's first message carries no freshness, so the replay completes");
  TEST_ASSERT_FALSE(replayed.confirmed());

  // Without the initiator's ephemeral key it cannot encrypt for this session: replaying a message from the genuine
  // session, or sending anything else, fails to decrypt and confirms nothing.
  step = replayed.receive(hello.data(), hello.size(), kKey, nextEphemeral, replayedOps, 0, out);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::DecryptFailed);
  TEST_ASSERT_FALSE(replayed.confirmed());
  TEST_ASSERT_EQUAL(0, replayedOps.confirmations);
  TEST_ASSERT_EQUAL(0, replayedOps.calls);
}

void test_a_replayed_request_closes_the_session()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":1,\"op\":\"ping\"}"), out;
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  SessionStep step = session.receive(request.data(), request.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::DecryptFailed);
}

void test_a_message_over_the_limit_closes_the_session()
{
  DeviceSession session(crypto, 0);
  EchoOps ops;
  std::vector<uint8_t> big(kMaxDeviceMessage + 1), out;
  SessionStep step = session.receive(big.data(), big.size(), kKey, ephemeral, ops, 0, out);
  TEST_ASSERT_TRUE(step.reason == SessionCloseReason::MessageTooLarge);
}

void test_encrypt_refuses_before_the_handshake_and_over_the_limit()
{
  DeviceSession session(crypto, 0);
  std::vector<uint8_t> out;
  TEST_ASSERT_FALSE(session.encrypt("{}", out));

  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  TEST_ASSERT_TRUE(session.encrypt(std::string(kMaxDeviceMessage - NOISE_TAG_LEN, 'x'), out));
  TEST_ASSERT_FALSE(session.encrypt(std::string(kMaxDeviceMessage - NOISE_TAG_LEN + 1, 'x'), out));
}

void test_an_empty_event_encrypts()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  std::vector<uint8_t> out;
  TEST_ASSERT_TRUE(session.encrypt("", out));
  TEST_ASSERT_EQUAL(NOISE_TAG_LEN, out.size());
  TEST_ASSERT_EQUAL_STRING("", initiator.decrypt(out).c_str());
}

void test_an_unconfirmed_session_times_out_five_seconds_after_it_opens()
{
  DeviceSession session(crypto, 1000);
  TEST_ASSERT_FALSE(session.timedOut(1000 + kConfirmTimeoutMs - 1));
  TEST_ASSERT_TRUE(session.timedOut(1000 + kConfirmTimeoutMs));
  TEST_ASSERT_TRUE(session.timeoutReason() == SessionCloseReason::NotConfirmed);
  TEST_ASSERT_FALSE_MESSAGE(DeviceSession(crypto, 0xFFFFF000u).timedOut(0x100), "millis() wraps around");
}

void test_completing_the_handshake_does_not_extend_the_confirmation_deadline()
{
  DeviceSession session(crypto, 1000);
  Initiator initiator(kKey);
  EchoOps ops;
  std::vector<uint8_t> first = initiator.first(), out;
  session.receive(first.data(), first.size(), kKey, ephemeral, ops, 4000, out);
  TEST_ASSERT_TRUE(session.established());
  TEST_ASSERT_TRUE_MESSAGE(session.timedOut(1000 + kConfirmTimeoutMs),
                           "a replayed handshake must not hold a slot any longer than silence does");
  TEST_ASSERT_TRUE(session.timeoutReason() == SessionCloseReason::NotConfirmed);
}

void test_a_confirmed_session_times_out_20_seconds_after_its_last_message()
{
  DeviceSession session(crypto, 0);
  Initiator initiator(kKey);
  EchoOps ops;
  establish(session, initiator, ops);
  std::vector<uint8_t> request = initiator.encrypt("{\"id\":1,\"op\":\"hello\"}"), out;
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 200, out);
  TEST_ASSERT_TRUE(session.confirmed());

  TEST_ASSERT_FALSE_MESSAGE(session.timedOut(kConfirmTimeoutMs + 1000), "confirmed sessions outlive the deadline");
  TEST_ASSERT_FALSE(session.timedOut(200 + kSessionTimeoutMs - 1));
  TEST_ASSERT_TRUE(session.timedOut(200 + kSessionTimeoutMs));
  TEST_ASSERT_TRUE(session.timeoutReason() == SessionCloseReason::TimedOut);

  request = initiator.encrypt("{\"id\":2,\"op\":\"ping\"}");
  session.receive(request.data(), request.size(), kKey, ephemeral, ops, 15000, out);
  TEST_ASSERT_FALSE(session.timedOut(15000 + kSessionTimeoutMs - 1));
  TEST_ASSERT_TRUE(session.timedOut(15000 + kSessionTimeoutMs));
}

void test_close_reasons_have_text_and_codes()
{
  const SessionCloseReason reasons[] = {
      SessionCloseReason::NoDeviceKey, SessionCloseReason::HandshakeFailed, SessionCloseReason::DecryptFailed,
      SessionCloseReason::MessageTooLarge, SessionCloseReason::UnsupportedFrame, SessionCloseReason::Replaced,
      SessionCloseReason::TimedOut, SessionCloseReason::SendFailed, SessionCloseReason::ReplyTooLarge,
      SessionCloseReason::NotConfirmed, SessionCloseReason::Evicted, SessionCloseReason::Internal};
  for (SessionCloseReason reason : reasons)
  {
    const char *text = sessionCloseReasonText(reason);
    TEST_ASSERT_TRUE(std::strlen(text) > 0);
    TEST_ASSERT_TRUE_MESSAGE(std::strlen(text) <= 123, "a close reason must fit in a close frame");
    TEST_ASSERT_TRUE(sessionCloseCode(reason) >= 1000);
  }
  TEST_ASSERT_EQUAL(1008, sessionCloseCode(SessionCloseReason::HandshakeFailed));
  TEST_ASSERT_EQUAL(1000, sessionCloseCode(SessionCloseReason::Replaced));
  TEST_ASSERT_EQUAL(1001, sessionCloseCode(SessionCloseReason::TimedOut));
  TEST_ASSERT_EQUAL(1008, sessionCloseCode(SessionCloseReason::NotConfirmed));
  TEST_ASSERT_EQUAL(1013, sessionCloseCode(SessionCloseReason::Evicted));
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_handshake_then_request_and_reply);
  RUN_TEST(test_an_invalid_request_gets_an_error_reply);
  RUN_TEST(test_a_deferred_reply_sends_nothing_then_encrypts_later);
  RUN_TEST(test_a_device_with_no_key_refuses_every_handshake);
  RUN_TEST(test_a_wrong_key_fails_the_handshake);
  RUN_TEST(test_another_protocol_version_fails_the_handshake);
  RUN_TEST(test_a_request_before_the_handshake_fails_it);
  RUN_TEST(test_a_message_that_fails_to_decrypt_closes_the_session);
  RUN_TEST(test_the_handshake_alone_does_not_confirm_the_session);
  RUN_TEST(test_the_first_request_confirms_the_session_before_it_is_handled);
  RUN_TEST(test_a_deferred_first_request_still_confirms_the_session);
  RUN_TEST(test_a_replayed_first_handshake_message_never_confirms);
  RUN_TEST(test_a_replayed_request_closes_the_session);
  RUN_TEST(test_a_message_over_the_limit_closes_the_session);
  RUN_TEST(test_encrypt_refuses_before_the_handshake_and_over_the_limit);
  RUN_TEST(test_an_empty_event_encrypts);
  RUN_TEST(test_an_unconfirmed_session_times_out_five_seconds_after_it_opens);
  RUN_TEST(test_completing_the_handshake_does_not_extend_the_confirmation_deadline);
  RUN_TEST(test_a_confirmed_session_times_out_20_seconds_after_its_last_message);
  RUN_TEST(test_close_reasons_have_text_and_codes);
  return UNITY_END();
}
