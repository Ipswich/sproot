#include "Noise.h"

#include <cstring>

static const char PROTOCOL_NAME[] = "Noise_NNpsk0_25519_AESGCM_SHA256";

void noiseSecureZero(void *p, size_t n)
{
  volatile uint8_t *v = static_cast<volatile uint8_t *>(p);
  while (n--)
  {
    *v++ = 0;
  }
}

bool NoiseCipherState::initializeKey(NoiseCrypto &crypto, const uint8_t key[32])
{
  clear();
  NoiseAeadKey handle = 0;
  if (!crypto.aeadImportKey(key, handle))
  {
    return false;
  }
  crypto_ = &crypto;
  key_ = handle;
  return true;
}

void NoiseCipherState::clear()
{
  if (key_ != 0 && crypto_ != nullptr)
  {
    crypto_->aeadDestroyKey(key_);
  }
  key_ = 0;
  crypto_ = nullptr;
  n_ = 0;
}

// AESGCM nonces are 4 zero bytes followed by the counter, big-endian.
void NoiseCipherState::nonce(uint8_t out[12]) const
{
  std::memset(out, 0, 4);
  for (int i = 0; i < 8; i++)
  {
    out[4 + i] = static_cast<uint8_t>(n_ >> (56 - 8 * i));
  }
}

bool NoiseCipherState::encrypt(const uint8_t *ad, size_t adLen, const uint8_t *in, size_t inLen, uint8_t *out,
                               size_t &outLen)
{
  if (!hasKey())
  {
    if (inLen > 0)
    {
      std::memmove(out, in, inLen);
    }
    outLen = inLen;
    return true;
  }
  if (n_ == UINT64_MAX)
  {
    return false;
  }
  uint8_t iv[12];
  nonce(iv);
  if (!crypto_->aeadEncrypt(key_, iv, ad, adLen, in, inLen, out))
  {
    return false;
  }
  n_++;
  outLen = inLen + NOISE_TAG_LEN;
  return true;
}

bool NoiseCipherState::decrypt(const uint8_t *ad, size_t adLen, const uint8_t *in, size_t inLen, uint8_t *out,
                               size_t &outLen)
{
  if (!hasKey())
  {
    if (inLen > 0)
    {
      std::memmove(out, in, inLen);
    }
    outLen = inLen;
    return true;
  }
  if (inLen < NOISE_TAG_LEN || n_ == UINT64_MAX)
  {
    return false;
  }
  uint8_t iv[12];
  nonce(iv);
  if (!crypto_->aeadDecrypt(key_, iv, ad, adLen, in, inLen, out))
  {
    return false;
  }
  n_++;
  outLen = inLen - NOISE_TAG_LEN;
  return true;
}

NoiseHandshake::NoiseHandshake(NoiseCrypto &crypto, bool initiator, const uint8_t psk[32], const uint8_t *prologue,
                               size_t prologueLen, const NoiseKeypair *ephemeral)
    : crypto_(crypto), initiator_(initiator)
{
  std::memcpy(psk_, psk, 32);
  // The protocol name is exactly 32 bytes, so it is used as h directly, without hashing or padding.
  static_assert(sizeof(PROTOCOL_NAME) - 1 == 32, "protocol name must be 32 bytes");
  std::memcpy(h_, PROTOCOL_NAME, 32);
  std::memcpy(ck_, h_, 32);
  bool ok = mixHash(prologue, prologueLen);
  if (ephemeral)
  {
    e_ = *ephemeral;
  }
  else
  {
    ok = ok && crypto_.generateKeypair(e_);
  }
  failed_ = !ok;
}

NoiseHandshake::~NoiseHandshake() { wipe(); }

void NoiseHandshake::wipe()
{
  noiseSecureZero(psk_, sizeof(psk_));
  noiseSecureZero(ck_, sizeof(ck_));
  noiseSecureZero(&e_, sizeof(e_));
  cs_.clear();
}

bool NoiseHandshake::mixHash(const uint8_t *data, size_t len) { return crypto_.sha256(h_, 32, data, len, h_); }

bool NoiseHandshake::hkdf(const uint8_t *ikm, size_t len, uint8_t *out1, uint8_t *out2, uint8_t *out3)
{
  uint8_t temp[32];
  const uint8_t one = 1, two = 2, three = 3;
  bool ok = crypto_.hmacSha256(ck_, ikm, len, nullptr, 0, temp) &&
            crypto_.hmacSha256(temp, &one, 1, nullptr, 0, out1) &&
            crypto_.hmacSha256(temp, out1, 32, &two, 1, out2) &&
            (out3 == nullptr || crypto_.hmacSha256(temp, out2, 32, &three, 1, out3));
  noiseSecureZero(temp, sizeof(temp));
  return ok;
}

bool NoiseHandshake::mixKey(const uint8_t *ikm, size_t len)
{
  uint8_t ck[32], k[32];
  bool ok = hkdf(ikm, len, ck, k, nullptr);
  if (ok)
  {
    std::memcpy(ck_, ck, 32);
    ok = cs_.initializeKey(crypto_, k);
  }
  noiseSecureZero(ck, sizeof(ck));
  noiseSecureZero(k, sizeof(k));
  return ok;
}

bool NoiseHandshake::mixKeyAndHash(const uint8_t *ikm, size_t len)
{
  uint8_t ck[32], th[32], k[32];
  bool ok = hkdf(ikm, len, ck, th, k);
  if (ok)
  {
    std::memcpy(ck_, ck, 32);
    ok = mixHash(th, 32) && cs_.initializeKey(crypto_, k);
  }
  noiseSecureZero(ck, sizeof(ck));
  noiseSecureZero(k, sizeof(k));
  return ok;
}

// With a psk in the pattern, every `e` token is also mixed into the key.
bool NoiseHandshake::mixE(const uint8_t pub[32]) { return mixHash(pub, 32) && mixKey(pub, 32); }

NoiseError NoiseHandshake::writeMessage(const uint8_t *payload, size_t payloadLen, uint8_t *out, size_t outCap,
                                        size_t &outLen)
{
  if (failed_)
  {
    return NoiseError::Crypto;
  }
  bool myTurn = (step_ == 0 && initiator_) || (step_ == 1 && !initiator_);
  if (!myTurn)
  {
    return NoiseError::WrongTurn;
  }
  if (outCap < 32 + payloadLen + NOISE_TAG_LEN)
  {
    return NoiseError::BufferTooSmall;
  }

  bool ok = true;
  if (step_ == 0)
  {
    ok = mixKeyAndHash(psk_, 32);
  }
  std::memcpy(out, e_.pub, 32);
  ok = ok && mixE(e_.pub);
  if (ok && step_ == 1)
  {
    uint8_t shared[32];
    ok = crypto_.dh(e_.priv, re_, shared) && mixKey(shared, 32);
    noiseSecureZero(shared, sizeof(shared));
  }
  size_t ctLen = 0;
  ok = ok && cs_.encrypt(h_, 32, payload, payloadLen, out + 32, ctLen) && mixHash(out + 32, ctLen);
  if (!ok)
  {
    failed_ = true;
    return NoiseError::Crypto;
  }
  outLen = 32 + ctLen;
  step_++;
  return NoiseError::None;
}

NoiseError NoiseHandshake::readMessage(const uint8_t *message, size_t len, uint8_t *payload, size_t payloadCap,
                                       size_t &payloadLen)
{
  if (failed_)
  {
    return NoiseError::Crypto;
  }
  bool myTurn = (step_ == 0 && !initiator_) || (step_ == 1 && initiator_);
  if (!myTurn)
  {
    return NoiseError::WrongTurn;
  }
  if (len < 32 + NOISE_TAG_LEN)
  {
    return NoiseError::TooShort;
  }
  if (payloadCap < len - 32 - NOISE_TAG_LEN)
  {
    return NoiseError::BufferTooSmall;
  }

  bool ok = true;
  if (step_ == 0)
  {
    ok = mixKeyAndHash(psk_, 32);
  }
  std::memcpy(re_, message, 32);
  ok = ok && mixE(re_);
  if (ok && step_ == 1)
  {
    uint8_t shared[32];
    ok = crypto_.dh(e_.priv, re_, shared) && mixKey(shared, 32);
    noiseSecureZero(shared, sizeof(shared));
  }
  if (!ok)
  {
    failed_ = true;
    return NoiseError::Crypto;
  }
  if (!cs_.decrypt(h_, 32, message + 32, len - 32, payload, payloadLen))
  {
    failed_ = true;
    return NoiseError::Decrypt;
  }
  if (!mixHash(message + 32, len - 32))
  {
    failed_ = true;
    return NoiseError::Crypto;
  }
  step_++;
  return NoiseError::None;
}

bool NoiseHandshake::split(NoiseCipherState &send, NoiseCipherState &receive)
{
  if (!complete())
  {
    return false;
  }
  uint8_t k1[32], k2[32];
  bool ok = hkdf(nullptr, 0, k1, k2, nullptr);
  if (ok)
  {
    ok = initiator_ ? send.initializeKey(crypto_, k1) && receive.initializeKey(crypto_, k2)
                    : send.initializeKey(crypto_, k2) && receive.initializeKey(crypto_, k1);
  }
  noiseSecureZero(k1, sizeof(k1));
  noiseSecureZero(k2, sizeof(k2));
  wipe();
  return ok;
}
