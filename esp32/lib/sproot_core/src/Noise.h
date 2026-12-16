#pragma once

#include <cstddef>
#include <cstdint>

constexpr size_t NOISE_KEY_LEN = 32;
constexpr size_t NOISE_TAG_LEN = 16;
constexpr size_t NOISE_MAX_MESSAGE = 65535;

/** A handle to an AES-256-GCM key held by a NoiseCrypto implementation. 0 is never a valid handle. */
typedef uintptr_t NoiseAeadKey;

struct NoiseKeypair
{
  uint8_t priv[32];
  uint8_t pub[32];
};

/** Primitives for Noise_NNpsk0_25519_AESGCM_SHA256. Every key and hash is 32 bytes; AEAD tags are 16. */
class NoiseCrypto
{
public:
  virtual ~NoiseCrypto() {}
  virtual bool generateKeypair(NoiseKeypair &keypair) = 0;
  virtual bool publicKey(const uint8_t priv[32], uint8_t pub[32]) = 0;
  virtual bool dh(const uint8_t priv[32], const uint8_t pub[32], uint8_t out[32]) = 0;
  /** SHA-256 over `a` followed by `b`. */
  virtual bool sha256(const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen, uint8_t out[32]) = 0;
  /** HMAC-SHA256 with a 32-byte key over `a` followed by `b`. */
  virtual bool hmacSha256(const uint8_t key[32], const uint8_t *a, size_t aLen, const uint8_t *b, size_t bLen,
                          uint8_t out[32]) = 0;
  /** Imports an AES-256-GCM key, which stays usable until `aeadDestroyKey`. */
  virtual bool aeadImportKey(const uint8_t key[32], NoiseAeadKey &handle) = 0;
  virtual void aeadDestroyKey(NoiseAeadKey handle) = 0;
  /** Writes `inLen + 16` bytes: the ciphertext, then the tag. */
  virtual bool aeadEncrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen,
                           const uint8_t *in, size_t inLen, uint8_t *out) = 0;
  /** `inLen` includes the tag; writes `inLen - 16` bytes. Fails when the tag does not verify. */
  virtual bool aeadDecrypt(NoiseAeadKey key, const uint8_t nonce[12], const uint8_t *ad, size_t adLen,
                           const uint8_t *in, size_t inLen, uint8_t *out) = 0;
};

/** A Noise CipherState. The key is imported into the crypto once, when it is set. */
class NoiseCipherState
{
public:
  NoiseCipherState() {}
  ~NoiseCipherState() { clear(); }
  NoiseCipherState(const NoiseCipherState &) = delete;
  NoiseCipherState &operator=(const NoiseCipherState &) = delete;

  bool initializeKey(NoiseCrypto &crypto, const uint8_t key[32]);
  void clear();
  bool hasKey() const { return key_ != 0; }
  /** Without a key, copies the plaintext. `out` needs `inLen + 16` bytes. */
  bool encrypt(const uint8_t *ad, size_t adLen, const uint8_t *in, size_t inLen, uint8_t *out, size_t &outLen);
  /** A failed decrypt leaves the counter where it was. */
  bool decrypt(const uint8_t *ad, size_t adLen, const uint8_t *in, size_t inLen, uint8_t *out, size_t &outLen);

private:
  void nonce(uint8_t out[12]) const;
  NoiseCrypto *crypto_ = nullptr;
  NoiseAeadKey key_ = 0;
  uint64_t n_ = 0;
};

enum class NoiseError
{
  None,
  WrongTurn,
  TooShort,
  BufferTooSmall,
  Crypto,
  Decrypt
};

/** NNpsk0: `-> psk, e` then `<- e, ee`. */
class NoiseHandshake
{
public:
  /** Generates an ephemeral key pair when `ephemeral` is null. */
  NoiseHandshake(NoiseCrypto &crypto, bool initiator, const uint8_t psk[32], const uint8_t *prologue,
                 size_t prologueLen, const NoiseKeypair *ephemeral = nullptr);
  ~NoiseHandshake();
  NoiseHandshake(const NoiseHandshake &) = delete;
  NoiseHandshake &operator=(const NoiseHandshake &) = delete;

  NoiseError writeMessage(const uint8_t *payload, size_t payloadLen, uint8_t *out, size_t outCap, size_t &outLen);
  NoiseError readMessage(const uint8_t *message, size_t len, uint8_t *payload, size_t payloadCap, size_t &payloadLen);

  bool complete() const { return step_ == 2; }
  bool failed() const { return failed_; }
  const uint8_t *handshakeHash() const { return h_; }

  /** Valid once complete. Clears the handshake's secrets. */
  bool split(NoiseCipherState &send, NoiseCipherState &receive);

private:
  bool mixHash(const uint8_t *data, size_t len);
  bool mixKey(const uint8_t *ikm, size_t len);
  bool mixKeyAndHash(const uint8_t *ikm, size_t len);
  bool hkdf(const uint8_t *ikm, size_t len, uint8_t *out1, uint8_t *out2, uint8_t *out3);
  bool mixE(const uint8_t pub[32]);
  void wipe();

  NoiseCrypto &crypto_;
  bool initiator_;
  uint8_t psk_[32];
  uint8_t ck_[32];
  uint8_t h_[32];
  NoiseKeypair e_;
  uint8_t re_[32];
  NoiseCipherState cs_;
  int step_ = 0;
  bool failed_ = false;
};

/** Overwrites memory in a way the compiler cannot remove. */
void noiseSecureZero(void *p, size_t n);
