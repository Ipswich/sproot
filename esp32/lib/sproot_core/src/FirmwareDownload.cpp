#include "FirmwareDownload.h"

#include <cctype>
#include <cstring>

#include "VersionCompare.h"

FirmwareDownload::FirmwareDownload(Sha256Hasher &hasher, const char *expectedSha256, int32_t contentLength,
                                   uint32_t now, uint32_t stallTimeoutMs)
    : hasher_(hasher), contentLength_(contentLength), lastDataAt_(now), stallTimeoutMs_(stallTimeoutMs)
{
  expectedSha256Valid_ = isSha256Hex(expectedSha256);
  expectedSha256_[0] = '\0';
  if (expectedSha256Valid_)
  {
    std::memcpy(expectedSha256_, expectedSha256, sizeof(expectedSha256_));
  }
}

void FirmwareDownload::addChunk(const uint8_t *data, size_t length, uint32_t now)
{
  if (length == 0)
  {
    return;
  }
  hasher_.add(data, length);
  received_ += length;
  lastDataAt_ = now;
}

bool FirmwareDownload::wantsMoreData() const
{
  return contentLength_ <= 0 || received_ < static_cast<size_t>(contentLength_);
}

bool FirmwareDownload::stalled(uint32_t now) const
{
  return now - lastDataAt_ > stallTimeoutMs_;
}

DownloadResult FirmwareDownload::finish()
{
  if (contentLength_ > 0 && received_ != static_cast<size_t>(contentLength_))
  {
    return DownloadResult::SizeMismatch;
  }
  if (contentLength_ <= 0 && received_ == 0)
  {
    return DownloadResult::SizeMismatch;
  }

  char actual[65];
  hasher_.finishHex(actual);
  if (!expectedSha256Valid_)
  {
    return DownloadResult::ShaMismatch;
  }
  for (size_t i = 0; i < 64; ++i)
  {
    if (std::tolower(static_cast<unsigned char>(actual[i])) !=
        std::tolower(static_cast<unsigned char>(expectedSha256_[i])))
    {
      return DownloadResult::ShaMismatch;
    }
  }
  return DownloadResult::Complete;
}

bool isValidUpdateHost(const char *host)
{
  if (!host)
  {
    return false;
  }
  size_t length = std::strlen(host);
  if (length == 0 || length > 255)
  {
    return false;
  }
  for (size_t i = 0; i < length; ++i)
  {
    unsigned char c = static_cast<unsigned char>(host[i]);
    if (!std::isalnum(c) && c != '.' && c != '-' && c != '_' && c != ':' && c != '[' && c != ']')
    {
      return false;
    }
  }
  return true;
}

bool isSha256Hex(const char *text)
{
  if (!text || std::strlen(text) != 64)
  {
    return false;
  }
  for (size_t i = 0; i < 64; ++i)
  {
    if (!std::isxdigit(static_cast<unsigned char>(text[i])))
    {
      return false;
    }
  }
  return true;
}

ManifestError checkManifest(const char *version, const char *sha256, const char *path, const char *currentVersion)
{
  if (!version || version[0] == '\0')
  {
    return ManifestError::MissingVersion;
  }
  if (!isSha256Hex(sha256))
  {
    return ManifestError::InvalidSha256;
  }
  if (!path || path[0] != '/')
  {
    return ManifestError::InvalidPath;
  }
  for (const char *c = path; *c; ++c)
  {
    if (std::isspace(static_cast<unsigned char>(*c)))
    {
      return ManifestError::InvalidPath;
    }
  }
  if (!isNewerVersion(version, currentVersion))
  {
    return ManifestError::NotNewer;
  }
  return ManifestError::None;
}

const char *manifestErrorMessage(ManifestError error)
{
  switch (error)
  {
  case ManifestError::None:
    return "ok";
  case ManifestError::MissingVersion:
    return "Manifest has no version";
  case ManifestError::InvalidSha256:
    return "Manifest sha256 is not 64 hex characters";
  case ManifestError::InvalidPath:
    return "Manifest path must start with / and contain no spaces";
  case ManifestError::NotNewer:
    return "Device already has the latest firmware";
  }
  return "Invalid manifest";
}
