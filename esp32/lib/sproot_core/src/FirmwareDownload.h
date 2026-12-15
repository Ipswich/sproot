#pragma once

#include <cstddef>
#include <cstdint>

/** Computes a SHA-256 digest over the bytes passed to `add`. */
class Sha256Hasher
{
public:
  virtual ~Sha256Hasher() {}
  virtual void add(const uint8_t *data, size_t length) = 0;
  /** Writes the digest as 64 hex characters followed by a terminating null. */
  virtual void finishHex(char (&hex)[65]) = 0;
};

enum class DownloadResult
{
  Complete,
  MissingSha256,
  SizeMismatch,
  ShaMismatch,
  Stalled
};

/** A message for an `updateFinished` event, such as "SHA-256 mismatch". */
const char *downloadResultMessage(DownloadResult result);

/**
 * Checks a firmware download against the size and SHA-256 the `update` op named: counts and hashes the bytes
 * received, notices when data stops arriving, and checks the result before the device switches to the new image.
 * Times are `millis()` values, compared as unsigned 32-bit differences so they stay correct when `millis()` wraps.
 */
class FirmwareDownload
{
public:
  FirmwareDownload(Sha256Hasher &hasher, const char *expectedSha256, uint32_t expectedSize, uint32_t now,
                   uint32_t stallTimeoutMs);

  /**
   * Checks the download can start: a 64-character hex SHA-256, a size from 1 to kMaxFirmwareBytes, and a
   * `contentLength` equal to that size when the server sent one. A `contentLength` of 0 or less means it did not.
   */
  DownloadResult begin(int32_t contentLength) const;

  /** Hashes a chunk. Returns false, without hashing it, when it would take the download past the expected size. */
  bool addChunk(const uint8_t *data, size_t length, uint32_t now);

  /** True until the expected size has arrived. */
  bool wantsMoreData() const;

  /** True when no data has arrived for longer than the stall timeout. */
  bool stalled(uint32_t now) const;

  /** Checks the received size, then the SHA-256, ignoring case. */
  DownloadResult finish();

  uint32_t received() const { return received_; }
  uint32_t size() const { return expectedSize_; }

private:
  Sha256Hasher &hasher_;
  char expectedSha256_[65];
  bool expectedSha256Valid_;
  uint32_t expectedSize_;
  uint32_t received_ = 0;
  uint32_t lastDataAt_;
  uint32_t stallTimeoutMs_;
};

/** Decides when to send an `updateProgress` event: at the start, at most once per interval, and at the end. */
class ProgressThrottle
{
public:
  explicit ProgressThrottle(uint32_t intervalMs) : intervalMs_(intervalMs) {}

  bool due(uint32_t received, uint32_t size, uint32_t now);

private:
  uint32_t intervalMs_;
  bool sentAny_ = false;
  bool sentEnd_ = false;
  uint32_t lastSentAt_ = 0;
};

/** Returns true for exactly 64 hex characters, upper or lower case. */
bool isSha256Hex(const char *text);
