#pragma once

#include <Noise.h>

/** NoiseCrypto on the PSA API of mbedTLS 4 (TF-PSA-Crypto). Call `psa_crypto_init()` first. */
class PsaCrypto : public NoiseCrypto
{
public:
  bool generateKeypair(NoiseKeypair &keypair) override;
  bool publicKey(const uint8_t priv[32], uint8_t pub[32]) override;
  bool dh(const uint8_t priv[32], const uint8_t pub[32], uint8_t out[32]) override;
  bool sha256(const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen, uint8_t out[32]) override;
  bool hmacSha256(const uint8_t key[32], const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen,
                  uint8_t out[32]) override;
  bool aeadImportKey(const uint8_t key[32], NoiseAeadKey &handle) override;
  void aeadDestroyKey(NoiseAeadKey handle) override;
  bool aeadEncrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen, const uint8_t *in,
                   size_t inLen, uint8_t *out) override;
  bool aeadDecrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen, const uint8_t *in,
                   size_t inLen, uint8_t *out) override;
};

/** Runs the Noise test vector and an empty-payload round trip on PSA. Returns false and logs on any mismatch. */
bool psaCryptoSelfTest(PsaCrypto &crypto);
