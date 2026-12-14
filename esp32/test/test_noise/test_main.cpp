#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include <Noise.h>

#include "../support/Fixtures.h"
#include "../support/OpenSslCrypto.h"

static OpenSslCrypto crypto;
static const uint8_t kPsk[32] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
                                 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32};
static const uint8_t kPrologue[] = "sproot/1";

void setUp() {}
void tearDown() { TEST_ASSERT_EQUAL_INT_MESSAGE(0, crypto.liveKeys, "an AEAD key was not destroyed"); }

static JsonDocument aesgcmVector()
{
  JsonDocument doc;
  deserializeJson(doc, readFixture("noise-nnpsk0-vectors.json"));
  for (JsonObjectConst vector : doc.as<JsonArrayConst>())
  {
    if (std::strcmp(vector["protocol_name"] | "", "Noise_NNpsk0_25519_AESGCM_SHA256") == 0)
    {
      JsonDocument found;
      found.set(vector);
      return found;
    }
  }
  return JsonDocument();
}

static NoiseKeypair keypairFromPrivate(const std::vector<uint8_t> &priv)
{
  NoiseKeypair keypair;
  std::memcpy(keypair.priv, priv.data(), 32);
  crypto.publicKey(keypair.priv, keypair.pub);
  return keypair;
}

void test_matches_the_aesgcm_test_vector()
{
  JsonDocument vector = aesgcmVector();
  TEST_ASSERT_FALSE_MESSAGE(vector.isNull(), "the AESGCM vector is missing from the fixtures");

  auto prologue = fromHex(vector["init_prologue"]);
  auto psk = fromHex(vector["init_psks"][0]);
  NoiseKeypair ie = keypairFromPrivate(fromHex(vector["init_ephemeral"]));
  NoiseKeypair re = keypairFromPrivate(fromHex(vector["resp_ephemeral"]));

  NoiseCipherState iSend, iRecv, rSend, rRecv;
  {
    NoiseHandshake init(crypto, true, psk.data(), prologue.data(), prologue.size(), &ie);
    NoiseHandshake resp(crypto, false, psk.data(), prologue.data(), prologue.size(), &re);
    uint8_t out[256], back[256];
    size_t outLen = 0, backLen = 0;

    JsonArrayConst messages = vector["messages"];
    TEST_ASSERT_EQUAL(6, messages.size());
    for (size_t i = 0; i < messages.size(); i++)
    {
      auto payload = fromHex(messages[i]["payload"]);
      auto expected = fromHex(messages[i]["ciphertext"]);
      bool fromInitiator = i % 2 == 0;
      if (i < 2)
      {
        NoiseHandshake &writer = fromInitiator ? init : resp;
        NoiseHandshake &reader = fromInitiator ? resp : init;
        TEST_ASSERT_TRUE(writer.writeMessage(payload.data(), payload.size(), out, sizeof(out), outLen) ==
                         NoiseError::None);
        TEST_ASSERT_TRUE(reader.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::None);
      }
      else
      {
        NoiseCipherState &sender = fromInitiator ? iSend : rSend;
        NoiseCipherState &receiver = fromInitiator ? rRecv : iRecv;
        TEST_ASSERT_TRUE(sender.encrypt(nullptr, 0, payload.data(), payload.size(), out, outLen));
        TEST_ASSERT_TRUE(receiver.decrypt(nullptr, 0, out, outLen, back, backLen));
      }
      TEST_ASSERT_EQUAL(expected.size(), outLen);
      TEST_ASSERT_EQUAL_HEX8_ARRAY(expected.data(), out, outLen);
      TEST_ASSERT_EQUAL(payload.size(), backLen);
      TEST_ASSERT_EQUAL_HEX8_ARRAY(payload.data(), back, backLen);

      if (i == 1)
      {
        TEST_ASSERT_TRUE(init.complete());
        TEST_ASSERT_TRUE(resp.complete());
        auto hash = fromHex(vector["handshake_hash"]);
        TEST_ASSERT_EQUAL_HEX8_ARRAY(hash.data(), init.handshakeHash(), 32);
        TEST_ASSERT_EQUAL_HEX8_ARRAY(hash.data(), resp.handshakeHash(), 32);
        TEST_ASSERT_TRUE(init.split(iSend, iRecv));
        TEST_ASSERT_TRUE(resp.split(rSend, rRecv));
      }
    }
  }
  iSend.clear();
  iRecv.clear();
  rSend.clear();
  rRecv.clear();
}

struct Pair
{
  NoiseCipherState aSend, aRecv, bSend, bRecv;
};

static void handshake(Pair &pair, const uint8_t *initiatorPayload = nullptr, size_t initiatorLen = 0)
{
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  NoiseHandshake b(crypto, false, kPsk, kPrologue, sizeof(kPrologue) - 1);
  uint8_t out[256], back[256];
  size_t outLen = 0, backLen = 0;
  TEST_ASSERT_TRUE(a.writeMessage(initiatorPayload, initiatorLen, out, sizeof(out), outLen) == NoiseError::None);
  TEST_ASSERT_TRUE(b.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::None);
  TEST_ASSERT_TRUE(b.writeMessage(nullptr, 0, out, sizeof(out), outLen) == NoiseError::None);
  TEST_ASSERT_TRUE(a.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::None);
  TEST_ASSERT_EQUAL_HEX8_ARRAY(a.handshakeHash(), b.handshakeHash(), 32);
  TEST_ASSERT_TRUE(a.split(pair.aSend, pair.aRecv));
  TEST_ASSERT_TRUE(b.split(pair.bSend, pair.bRecv));
}

void test_empty_payloads_round_trip()
{
  Pair pair;
  handshake(pair);
  uint8_t out[16], back[1];
  size_t outLen = 0, backLen = 99;
  TEST_ASSERT_TRUE(pair.aSend.encrypt(nullptr, 0, nullptr, 0, out, outLen));
  TEST_ASSERT_EQUAL(16, outLen);
  TEST_ASSERT_TRUE(pair.bRecv.decrypt(nullptr, 0, out, outLen, back, backLen));
  TEST_ASSERT_EQUAL(0, backLen);
}

void test_both_directions_carry_messages()
{
  Pair pair;
  handshake(pair, reinterpret_cast<const uint8_t *>("hi"), 2);
  uint8_t out[64], back[64];
  size_t outLen = 0, backLen = 0;
  TEST_ASSERT_TRUE(pair.bSend.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>("reply"), 5, out, outLen));
  TEST_ASSERT_TRUE(pair.aRecv.decrypt(nullptr, 0, out, outLen, back, backLen));
  TEST_ASSERT_EQUAL_MEMORY("reply", back, 5);
  TEST_ASSERT_FALSE_MESSAGE(pair.bRecv.decrypt(nullptr, 0, out, outLen, back, backLen),
                            "a message decrypts only in the direction it was sent");
}

void test_wrong_key_is_rejected()
{
  uint8_t wrongPsk[32] = {7};
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  NoiseHandshake b(crypto, false, wrongPsk, kPrologue, sizeof(kPrologue) - 1);
  uint8_t out[128], back[128];
  size_t outLen = 0, backLen = 0;
  a.writeMessage(nullptr, 0, out, sizeof(out), outLen);
  TEST_ASSERT_TRUE(b.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::Decrypt);
  TEST_ASSERT_TRUE(b.failed());
  TEST_ASSERT_TRUE(b.writeMessage(nullptr, 0, out, sizeof(out), outLen) == NoiseError::Crypto);
}

void test_wrong_prologue_is_rejected()
{
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  NoiseHandshake b(crypto, false, kPsk, reinterpret_cast<const uint8_t *>("sproot/2"), 8);
  uint8_t out[128], back[128];
  size_t outLen = 0, backLen = 0;
  a.writeMessage(nullptr, 0, out, sizeof(out), outLen);
  TEST_ASSERT_TRUE(b.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::Decrypt);
}

void test_tampered_and_short_messages_are_rejected()
{
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  uint8_t out[128], back[128];
  size_t outLen = 0, backLen = 0;
  a.writeMessage(nullptr, 0, out, sizeof(out), outLen);
  out[outLen - 1] ^= 1;
  NoiseHandshake b(crypto, false, kPsk, kPrologue, sizeof(kPrologue) - 1);
  TEST_ASSERT_TRUE(b.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::Decrypt);
  NoiseHandshake c(crypto, false, kPsk, kPrologue, sizeof(kPrologue) - 1);
  TEST_ASSERT_TRUE(c.readMessage(out, 47, back, sizeof(back), backLen) == NoiseError::TooShort);
}

void test_out_of_turn_reads_and_writes_are_rejected()
{
  uint8_t out[128], back[128];
  size_t outLen = 0, backLen = 0;
  NoiseHandshake initiator(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  TEST_ASSERT_TRUE(initiator.readMessage(out, 64, back, sizeof(back), backLen) == NoiseError::WrongTurn);
  NoiseHandshake responder(crypto, false, kPsk, kPrologue, sizeof(kPrologue) - 1);
  TEST_ASSERT_TRUE(responder.writeMessage(nullptr, 0, out, sizeof(out), outLen) == NoiseError::WrongTurn);
  NoiseCipherState send, receive;
  TEST_ASSERT_FALSE_MESSAGE(responder.split(send, receive), "split before the handshake completes");
}

void test_small_buffers_are_rejected()
{
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  uint8_t out[47];
  size_t outLen = 0;
  TEST_ASSERT_TRUE(a.writeMessage(nullptr, 0, out, sizeof(out), outLen) == NoiseError::BufferTooSmall);
}

void test_failed_key_generation_fails_the_handshake()
{
  crypto.failKeygen = true;
  NoiseHandshake a(crypto, true, kPsk, kPrologue, sizeof(kPrologue) - 1);
  crypto.failKeygen = false;
  uint8_t out[128];
  size_t outLen = 0;
  TEST_ASSERT_TRUE(a.failed());
  TEST_ASSERT_TRUE(a.writeMessage(nullptr, 0, out, sizeof(out), outLen) == NoiseError::Crypto);
}

void test_reordered_and_replayed_messages_are_rejected()
{
  Pair pair;
  handshake(pair);
  uint8_t m1[64], m2[64], back[64];
  size_t l1 = 0, l2 = 0, backLen = 0;
  pair.aSend.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>("one"), 3, m1, l1);
  pair.aSend.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>("two"), 3, m2, l2);
  TEST_ASSERT_FALSE_MESSAGE(pair.bRecv.decrypt(nullptr, 0, m2, l2, back, backLen), "reordered");
  TEST_ASSERT_TRUE_MESSAGE(pair.bRecv.decrypt(nullptr, 0, m1, l1, back, backLen), "counter unchanged by a failure");
  TEST_ASSERT_EQUAL_MEMORY("one", back, 3);
  TEST_ASSERT_FALSE_MESSAGE(pair.bRecv.decrypt(nullptr, 0, m1, l1, back, backLen), "replayed");
  TEST_ASSERT_TRUE(pair.bRecv.decrypt(nullptr, 0, m2, l2, back, backLen));
}

void test_a_transport_message_shorter_than_a_tag_is_rejected()
{
  Pair pair;
  handshake(pair);
  uint8_t data[15] = {}, back[16];
  size_t backLen = 0;
  TEST_ASSERT_FALSE(pair.bRecv.decrypt(nullptr, 0, data, sizeof(data), back, backLen));
}

void test_a_cipher_state_without_a_key_copies()
{
  NoiseCipherState state;
  uint8_t out[8];
  size_t outLen = 0;
  TEST_ASSERT_FALSE(state.hasKey());
  TEST_ASSERT_TRUE(state.encrypt(nullptr, 0, reinterpret_cast<const uint8_t *>("abc"), 3, out, outLen));
  TEST_ASSERT_EQUAL(3, outLen);
  TEST_ASSERT_EQUAL_MEMORY("abc", out, 3);
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_matches_the_aesgcm_test_vector);
  RUN_TEST(test_empty_payloads_round_trip);
  RUN_TEST(test_both_directions_carry_messages);
  RUN_TEST(test_wrong_key_is_rejected);
  RUN_TEST(test_wrong_prologue_is_rejected);
  RUN_TEST(test_tampered_and_short_messages_are_rejected);
  RUN_TEST(test_out_of_turn_reads_and_writes_are_rejected);
  RUN_TEST(test_small_buffers_are_rejected);
  RUN_TEST(test_failed_key_generation_fails_the_handshake);
  RUN_TEST(test_reordered_and_replayed_messages_are_rejected);
  RUN_TEST(test_a_transport_message_shorter_than_a_tag_is_rejected);
  RUN_TEST(test_a_cipher_state_without_a_key_copies);
  return UNITY_END();
}
