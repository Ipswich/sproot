#pragma once

#include <cstddef>
#include <cstdint>

/** Computes a SHA-256 digest over the bytes passed to `add`. */
class Sha256Hasher
{
public:
  virtual ~Sha256Hasher() {}
  /** Starts a new digest. */
  virtual void reset() = 0;
  virtual void add(const uint8_t *data, size_t length) = 0;
  /** Writes the digest as 64 hex characters followed by a terminating null. */
  virtual void finishHex(char (&hex)[65]) = 0;
};

enum class UpdateResult
{
  Ok,
  Busy,
  NotStarted,
  WrongOffset,
  MissingSha256,
  SizeMismatch,
  ShaMismatch
};

/** A message for an error reply, such as "The firmware SHA-256 does not match the update". */
const char *updateResultMessage(UpdateResult result);

/**
 * Receives a firmware image in chunks over one session and checks it against the size and SHA-256 that
 * `updateBegin` named, before the device switches to it. Times are `millis()` values, compared as unsigned 32-bit
 * differences so they stay correct when `millis()` wraps.
 */
class FirmwareUpload
{
public:
  FirmwareUpload(Sha256Hasher &hasher, uint32_t stallTimeoutMs);

  /**
   * Starts an update of `size` bytes for `session`. Busy while the same session has one running. An update from
   * another session is replaced, since the device serves one session at a time; `replaced` reports it so the caller
   * can abandon the partly written image.
   */
  UpdateResult begin(uint32_t session, uint32_t size, const char *sha256, uint32_t now, bool &replaced);

  /** Checks that a chunk of `length` bytes at `offset` continues this session's update and fits its size. */
  UpdateResult checkChunk(uint32_t session, uint32_t offset, size_t length) const;

  /** Hashes a chunk that checkChunk accepted and that the caller has written. */
  void addChunk(const uint8_t *data, size_t length, uint32_t now);

  /** Checks the received size, then the SHA-256, ignoring case. Ends the update whatever the result. */
  UpdateResult finish(uint32_t session);

  /** True when an update is running and no chunk has arrived for longer than the stall timeout. */
  bool stalled(uint32_t now) const;

  void abort();

  bool active() const { return active_; }
  uint32_t received() const { return received_; }
  uint32_t size() const { return size_; }

private:
  Sha256Hasher &hasher_;
  uint32_t stallTimeoutMs_;
  bool active_ = false;
  uint32_t session_ = 0;
  uint32_t size_ = 0;
  uint32_t received_ = 0;
  uint32_t lastDataAt_ = 0;
  char sha256_[65] = {};
};

/** Returns true for exactly 64 hex characters, upper or lower case. */
bool isSha256Hex(const char *text);
