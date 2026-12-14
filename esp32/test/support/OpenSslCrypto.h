#pragma once

#include <cstring>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <vector>

#include <Noise.h>

/** NoiseCrypto on OpenSSL, for native tests. Counts live AEAD keys so tests can check none leak. */
class OpenSslCrypto : public NoiseCrypto
{
public:
  int liveKeys = 0;
  bool failKeygen = false;

  bool generateKeypair(NoiseKeypair &keypair) override
  {
    if (failKeygen)
    {
      return false;
    }
    EVP_PKEY *key = nullptr;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_X25519, nullptr);
    bool ok = EVP_PKEY_keygen_init(ctx) == 1 && EVP_PKEY_keygen(ctx, &key) == 1;
    size_t len = 32;
    ok = ok && EVP_PKEY_get_raw_private_key(key, keypair.priv, &len) == 1;
    len = 32;
    ok = ok && EVP_PKEY_get_raw_public_key(key, keypair.pub, &len) == 1;
    EVP_PKEY_free(key);
    EVP_PKEY_CTX_free(ctx);
    return ok;
  }

  bool publicKey(const uint8_t priv[32], uint8_t pub[32]) override
  {
    EVP_PKEY *key = EVP_PKEY_new_raw_private_key(EVP_PKEY_X25519, nullptr, priv, 32);
    size_t len = 32;
    bool ok = key && EVP_PKEY_get_raw_public_key(key, pub, &len) == 1;
    EVP_PKEY_free(key);
    return ok;
  }

  bool dh(const uint8_t priv[32], const uint8_t pub[32], uint8_t out[32]) override
  {
    EVP_PKEY *mine = EVP_PKEY_new_raw_private_key(EVP_PKEY_X25519, nullptr, priv, 32);
    EVP_PKEY *theirs = EVP_PKEY_new_raw_public_key(EVP_PKEY_X25519, nullptr, pub, 32);
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new(mine, nullptr);
    size_t len = 32;
    bool ok = EVP_PKEY_derive_init(ctx) == 1 && EVP_PKEY_derive_set_peer(ctx, theirs) == 1 &&
              EVP_PKEY_derive(ctx, out, &len) == 1;
    EVP_PKEY_CTX_free(ctx);
    EVP_PKEY_free(mine);
    EVP_PKEY_free(theirs);
    return ok;
  }

  bool sha256(const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen, uint8_t out[32]) override
  {
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    bool ok = EVP_DigestInit_ex(ctx, EVP_sha256(), nullptr) == 1 && EVP_DigestUpdate(ctx, a, aLen) == 1 &&
              EVP_DigestUpdate(ctx, b, bLen) == 1 && EVP_DigestFinal_ex(ctx, out, nullptr) == 1;
    EVP_MD_CTX_free(ctx);
    return ok;
  }

  bool hmacSha256(const uint8_t key[32], const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen,
                  uint8_t out[32]) override
  {
    std::vector<uint8_t> data;
    if (aLen)
    {
      data.insert(data.end(), a, a + aLen);
    }
    if (bLen)
    {
      data.insert(data.end(), b, b + bLen);
    }
    unsigned int len = 32;
    static const uint8_t empty = 0;
    return HMAC(EVP_sha256(), key, 32, data.empty() ? &empty : data.data(), data.size(), out, &len) != nullptr;
  }

  bool aeadImportKey(const uint8_t key[32], NoiseAeadKey &handle) override
  {
    uint8_t *copy = new uint8_t[32];
    std::memcpy(copy, key, 32);
    handle = reinterpret_cast<NoiseAeadKey>(copy);
    liveKeys++;
    return true;
  }

  void aeadDestroyKey(NoiseAeadKey handle) override
  {
    delete[] reinterpret_cast<uint8_t *>(handle);
    liveKeys--;
  }

  bool aeadEncrypt(NoiseAeadKey handle, const uint8_t nonce[12], const uint8_t *ad, size_t adLen, const uint8_t *in,
                   size_t inLen, uint8_t *out) override
  {
    const uint8_t *key = reinterpret_cast<const uint8_t *>(handle);
    EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
    int len = 0;
    bool ok = EVP_EncryptInit_ex(ctx, EVP_aes_256_gcm(), nullptr, key, nonce) == 1 &&
              (adLen == 0 || EVP_EncryptUpdate(ctx, nullptr, &len, ad, (int)adLen) == 1) &&
              (inLen == 0 || EVP_EncryptUpdate(ctx, out, &len, in, (int)inLen) == 1) &&
              EVP_EncryptFinal_ex(ctx, out + inLen, &len) == 1 &&
              EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, 16, out + inLen) == 1;
    EVP_CIPHER_CTX_free(ctx);
    return ok;
  }

  bool aeadDecrypt(NoiseAeadKey handle, const uint8_t nonce[12], const uint8_t *ad, size_t adLen, const uint8_t *in,
                   size_t inLen, uint8_t *out) override
  {
    const uint8_t *key = reinterpret_cast<const uint8_t *>(handle);
    size_t bodyLen = inLen - 16;
    EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
    int len = 0;
    uint8_t scratch[16];
    bool ok = EVP_DecryptInit_ex(ctx, EVP_aes_256_gcm(), nullptr, key, nonce) == 1 &&
              (adLen == 0 || EVP_DecryptUpdate(ctx, nullptr, &len, ad, (int)adLen) == 1) &&
              (bodyLen == 0 || EVP_DecryptUpdate(ctx, out, &len, in, (int)bodyLen) == 1) &&
              EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_TAG, 16, const_cast<uint8_t *>(in + bodyLen)) == 1 &&
              EVP_DecryptFinal_ex(ctx, bodyLen ? out + bodyLen : scratch, &len) == 1;
    EVP_CIPHER_CTX_free(ctx);
    return ok;
  }
};
