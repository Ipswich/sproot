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
  SizeMismatch,
  ShaMismatch
};

/**
 * Tracks a firmware download: counts and hashes the bytes received, notices when data stops arriving,
 * and checks the size and SHA-256 once the download ends. Times are `millis()` values, compared as
 * unsigned 32-bit differences so they stay correct when `millis()` wraps.
 */
class FirmwareDownload
{
public:
  /** A `contentLength` of 0 or less means the server did not send one. */
  FirmwareDownload(Sha256Hasher &hasher, const char *expectedSha256, int32_t contentLength, uint32_t now,
                   uint32_t stallTimeoutMs);

  void addChunk(const uint8_t *data, size_t length, uint32_t now);

  /** True until `contentLength` bytes have arrived. Always true when the length is unknown. */
  bool wantsMoreData() const;

  /** True when no data has arrived for longer than the stall timeout. */
  bool stalled(uint32_t now) const;

  /**
   * Checks the received size against the content length, when known, then the SHA-256, ignoring case.
   * An empty download of unknown length is a size mismatch.
   */
  DownloadResult finish();

  size_t received() const { return received_; }

private:
  Sha256Hasher &hasher_;
  char expectedSha256_[65];
  bool expectedSha256Valid_;
  int32_t contentLength_;
  size_t received_ = 0;
  uint32_t lastDataAt_;
  uint32_t stallTimeoutMs_;
};

enum class ManifestError
{
  None,
  MissingVersion,
  InvalidSha256,
  InvalidPath,
  NotNewer
};

/**
 * Checks the fields of the server's firmware manifest: a version higher than `currentVersion`, a 64-character
 * hex SHA-256 and a path starting with "/".
 */
ManifestError checkManifest(const char *version, const char *sha256, const char *path, const char *currentVersion);

const char *manifestErrorMessage(ManifestError error);

/**
 * Returns true for a host to fetch firmware from, as the server sends it from its Host header: a name or IP
 * address with an optional port, such as "sproot.local:3000" or "[fe80::1]:80". At most 255 characters.
 */
bool isValidUpdateHost(const char *host);

/** Returns true for exactly 64 hex characters, upper or lower case. */
bool isSha256Hex(const char *text);
