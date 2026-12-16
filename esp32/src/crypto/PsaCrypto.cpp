#include "PsaCrypto.h"

#include <Arduino.h>
#include <psa/crypto.h>

#include <cstring>
#include <vector>

namespace
{
  // The ESP32's GCM driver rejects a null buffer even when its length is 0, so empty inputs get a valid pointer.
  const uint8_t EMPTY_BUFFER[1] = {0};
  const uint8_t *orEmpty(const uint8_t *p) { return p ? p : EMPTY_BUFFER; }

  static_assert(sizeof(mbedtls_svc_key_id_t) <= sizeof(NoiseAeadKey), "a PSA key id must fit in a NoiseAeadKey");

  mbedtls_svc_key_id_t keyId(NoiseAeadKey handle) { return static_cast<mbedtls_svc_key_id_t>(handle); }

  psa_key_attributes_t x25519Attributes()
  {
    psa_key_attributes_t attributes = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_type(&attributes, PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_MONTGOMERY));
    psa_set_key_bits(&attributes, 255);
    psa_set_key_usage_flags(&attributes, PSA_KEY_USAGE_DERIVE | PSA_KEY_USAGE_EXPORT);
    psa_set_key_algorithm(&attributes, PSA_ALG_ECDH);
    return attributes;
  }

  bool importX25519(const uint8_t priv[32], mbedtls_svc_key_id_t &key)
  {
    psa_key_attributes_t attributes = x25519Attributes();
    return psa_import_key(&attributes, priv, 32, &key) == PSA_SUCCESS;
  }

  bool exportPublic(mbedtls_svc_key_id_t key, uint8_t pub[32])
  {
    size_t len = 0;
    return psa_export_public_key(key, pub, 32, &len) == PSA_SUCCESS && len == 32;
  }
}

bool PsaCrypto::generateKeypair(NoiseKeypair &keypair)
{
  psa_key_attributes_t attributes = x25519Attributes();
  mbedtls_svc_key_id_t key = MBEDTLS_SVC_KEY_ID_INIT;
  if (psa_generate_key(&attributes, &key) != PSA_SUCCESS)
  {
    return false;
  }
  size_t len = 0;
  bool ok = psa_export_key(key, keypair.priv, 32, &len) == PSA_SUCCESS && len == 32 && exportPublic(key, keypair.pub);
  psa_destroy_key(key);
  return ok;
}

bool PsaCrypto::publicKey(const uint8_t priv[32], uint8_t pub[32])
{
  mbedtls_svc_key_id_t key = MBEDTLS_SVC_KEY_ID_INIT;
  if (!importX25519(priv, key))
  {
    return false;
  }
  bool ok = exportPublic(key, pub);
  psa_destroy_key(key);
  return ok;
}

bool PsaCrypto::dh(const uint8_t priv[32], const uint8_t pub[32], uint8_t out[32])
{
  mbedtls_svc_key_id_t key = MBEDTLS_SVC_KEY_ID_INIT;
  if (!importX25519(priv, key))
  {
    return false;
  }
  size_t len = 0;
  bool ok = psa_raw_key_agreement(PSA_ALG_ECDH, key, pub, 32, out, 32, &len) == PSA_SUCCESS && len == 32;
  psa_destroy_key(key);
  return ok;
}

bool PsaCrypto::sha256(const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen, uint8_t out[32])
{
  psa_hash_operation_t op = PSA_HASH_OPERATION_INIT;
  size_t len = 0;
  bool ok = psa_hash_setup(&op, PSA_ALG_SHA_256) == PSA_SUCCESS &&
            psa_hash_update(&op, orEmpty(a), aLen) == PSA_SUCCESS &&
            psa_hash_update(&op, orEmpty(b), bLen) == PSA_SUCCESS && psa_hash_finish(&op, out, 32, &len) == PSA_SUCCESS;
  if (!ok)
  {
    psa_hash_abort(&op);
  }
  return ok && len == 32;
}

bool PsaCrypto::hmacSha256(const uint8_t key[32], const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen,
                           uint8_t out[32])
{
  psa_key_attributes_t attributes = PSA_KEY_ATTRIBUTES_INIT;
  psa_set_key_type(&attributes, PSA_KEY_TYPE_HMAC);
  psa_set_key_bits(&attributes, 256);
  psa_set_key_usage_flags(&attributes, PSA_KEY_USAGE_SIGN_MESSAGE);
  psa_set_key_algorithm(&attributes, PSA_ALG_HMAC(PSA_ALG_SHA_256));
  mbedtls_svc_key_id_t id = MBEDTLS_SVC_KEY_ID_INIT;
  if (psa_import_key(&attributes, key, 32, &id) != PSA_SUCCESS)
  {
    return false;
  }
  psa_mac_operation_t op = PSA_MAC_OPERATION_INIT;
  size_t len = 0;
  bool ok = psa_mac_sign_setup(&op, id, PSA_ALG_HMAC(PSA_ALG_SHA_256)) == PSA_SUCCESS &&
            psa_mac_update(&op, orEmpty(a), aLen) == PSA_SUCCESS &&
            psa_mac_update(&op, orEmpty(b), bLen) == PSA_SUCCESS &&
            psa_mac_sign_finish(&op, out, 32, &len) == PSA_SUCCESS;
  if (!ok)
  {
    psa_mac_abort(&op);
  }
  psa_destroy_key(id);
  return ok && len == 32;
}

bool PsaCrypto::aeadImportKey(const uint8_t key[32], NoiseAeadKey &handle)
{
  psa_key_attributes_t attributes = PSA_KEY_ATTRIBUTES_INIT;
  psa_set_key_type(&attributes, PSA_KEY_TYPE_AES);
  psa_set_key_bits(&attributes, 256);
  psa_set_key_usage_flags(&attributes, PSA_KEY_USAGE_ENCRYPT | PSA_KEY_USAGE_DECRYPT);
  psa_set_key_algorithm(&attributes, PSA_ALG_GCM);
  mbedtls_svc_key_id_t id = MBEDTLS_SVC_KEY_ID_INIT;
  if (psa_import_key(&attributes, key, 32, &id) != PSA_SUCCESS)
  {
    return false;
  }
  handle = static_cast<NoiseAeadKey>(id);
  return handle != 0;
}

void PsaCrypto::aeadDestroyKey(NoiseAeadKey handle) { psa_destroy_key(keyId(handle)); }

bool PsaCrypto::aeadEncrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen,
                            const uint8_t *in, size_t inLen, uint8_t *out)
{
  size_t len = 0;
  return psa_aead_encrypt(keyId(key), PSA_ALG_GCM, nonce, 12, orEmpty(ad), adLen, orEmpty(in), inLen, out,
                          inLen + NOISE_TAG_LEN, &len) == PSA_SUCCESS &&
         len == inLen + NOISE_TAG_LEN;
}

bool PsaCrypto::aeadDecrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen,
                            const uint8_t *in, size_t inLen, uint8_t *out)
{
  if (inLen < NOISE_TAG_LEN)
  {
    return false;
  }
  size_t len = 0;
  uint8_t unused[1];
  return psa_aead_decrypt(keyId(key), PSA_ALG_GCM, nonce, 12, orEmpty(ad), adLen, in, inLen,
                          inLen == NOISE_TAG_LEN ? unused : out, inLen - NOISE_TAG_LEN, &len) == PSA_SUCCESS &&
         len == inLen - NOISE_TAG_LEN;
}

namespace
{
  // The cacophony Noise_NNpsk0_25519_AESGCM_SHA256 vector, also in common/fixtures/esp32/noise-nnpsk0-vectors.json.
  struct VectorMessage
  {
    const char *payload;
    const char *ciphertext;
  };

  const char VECTOR_PROLOGUE[] = "4a6f686e2047616c74";
  const char VECTOR_PSK[] = "54686973206973206d7920417573747269616e20706572737065637469766521";
  const char VECTOR_INIT_EPHEMERAL[] = "893e28b9dc6ca8d611ab664754b8ceb7bac5117349a4439a6b0569da977c464a";
  const char VECTOR_RESP_EPHEMERAL[] = "bbdb4cdbd309f1a1f2e1456967fe288cadd6f712d65dc7b7793d5e63da6b375b";
  const char VECTOR_HANDSHAKE_HASH[] = "9f3b1f9afd7767767b5b9d1069844a6154fdbdcc36dfb3e31c0fffc5c973d530";
  const VectorMessage VECTOR_MESSAGES[] = {
      {"4c756477696720766f6e204d69736573",
       "ca35def5ae56cec33dc2036731ab14896bc4c75dbb07a61f879f8e3afa4c79447c37a89fc17813788d30df2d59501d6066f5f8aecc3406"
       "bbd9829f2d24a531b1"},
      {"4d757272617920526f746862617264",
       "95ebc60d2b1fa672c1f46a8aa265ef51bfe38e7ccb39ec5be34069f1448088432f29d79368ef9de4e1ae7a362fb05bf0ad668e026bf571"
       "4554497b3a720461"},
      {"462e20412e20486179656b", "7c01e898a6201f36aecee532e29cd0b7f8ffa29d3366ad0dce39a6"},
      {"4361726c204d656e676572", "a9ff535aace3db6a1da1a7fb00fe2de2622bb373abad9fb42c00e0"},
  };

  std::vector<uint8_t> fromHex(const char *hex)
  {
    std::vector<uint8_t> out(strlen(hex) / 2);
    for (size_t i = 0; i < out.size(); i++)
    {
      char byte[3] = {hex[2 * i], hex[2 * i + 1], 0};
      out[i] = static_cast<uint8_t>(strtoul(byte, nullptr, 16));
    }
    return out;
  }

  bool keypairFromHex(PsaCrypto &crypto, const char *hex, NoiseKeypair &keypair)
  {
    std::vector<uint8_t> priv = fromHex(hex);
    memcpy(keypair.priv, priv.data(), 32);
    return crypto.publicKey(keypair.priv, keypair.pub);
  }

  bool runVector(PsaCrypto &crypto, NoiseCipherState &iSend, NoiseCipherState &rRecv)
  {
    auto prologue = fromHex(VECTOR_PROLOGUE);
    auto psk = fromHex(VECTOR_PSK);
    NoiseKeypair ie, re;
    if (!keypairFromHex(crypto, VECTOR_INIT_EPHEMERAL, ie) || !keypairFromHex(crypto, VECTOR_RESP_EPHEMERAL, re))
    {
      return false;
    }
    NoiseHandshake init(crypto, true, psk.data(), prologue.data(), prologue.size(), &ie);
    NoiseHandshake resp(crypto, false, psk.data(), prologue.data(), prologue.size(), &re);
    NoiseCipherState iRecv, rSend;
    uint8_t out[128], back[128];
    size_t outLen = 0, backLen = 0;
    for (size_t i = 0; i < sizeof(VECTOR_MESSAGES) / sizeof(VECTOR_MESSAGES[0]); i++)
    {
      auto payload = fromHex(VECTOR_MESSAGES[i].payload);
      auto expected = fromHex(VECTOR_MESSAGES[i].ciphertext);
      bool fromInitiator = i % 2 == 0;
      bool ok;
      if (i < 2)
      {
        NoiseHandshake &writer = fromInitiator ? init : resp;
        NoiseHandshake &reader = fromInitiator ? resp : init;
        ok = writer.writeMessage(payload.data(), payload.size(), out, sizeof(out), outLen) == NoiseError::None &&
             reader.readMessage(out, outLen, back, sizeof(back), backLen) == NoiseError::None;
      }
      else
      {
        NoiseCipherState &sender = fromInitiator ? iSend : rSend;
        NoiseCipherState &receiver = fromInitiator ? rRecv : iRecv;
        ok = sender.encrypt(nullptr, 0, payload.data(), payload.size(), out, outLen) &&
             receiver.decrypt(nullptr, 0, out, outLen, back, backLen);
      }
      if (!ok || outLen != expected.size() || memcmp(out, expected.data(), outLen) != 0 ||
          backLen != payload.size() || memcmp(back, payload.data(), backLen) != 0)
      {
        Serial.printf("crypto self-test: vector message %u failed\n", (unsigned)i);
        return false;
      }
      if (i == 1)
      {
        auto hash = fromHex(VECTOR_HANDSHAKE_HASH);
        if (memcmp(init.handshakeHash(), hash.data(), 32) != 0 || !init.split(iSend, iRecv) ||
            !resp.split(rSend, rRecv))
        {
          Serial.println("crypto self-test: handshake hash or split failed");
          return false;
        }
      }
    }
    return true;
  }
}

bool psaCryptoSelfTest(PsaCrypto &crypto)
{
  NoiseCipherState send, receive;
  if (!runVector(crypto, send, receive))
  {
    return false;
  }
  uint8_t out[NOISE_TAG_LEN], back[1];
  size_t outLen = 0, backLen = 1;
  if (!send.encrypt(nullptr, 0, nullptr, 0, out, outLen) || outLen != NOISE_TAG_LEN ||
      !receive.decrypt(nullptr, 0, out, outLen, back, backLen) || backLen != 0)
  {
    Serial.println("crypto self-test: empty payload failed");
    return false;
  }
  return true;
}
