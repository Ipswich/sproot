#include "FirmwareDownload.h"

#include <cctype>
#include <cstring>

#include "DeviceProtocol.h"

const char *downloadResultMessage(DownloadResult result)
{
  switch (result)
  {
  case DownloadResult::Complete:
    return "Update complete, restarting";
  case DownloadResult::MissingSha256:
    return "The update has no valid SHA-256";
  case DownloadResult::SizeMismatch:
    return "The firmware size does not match the update";
  case DownloadResult::ShaMismatch:
    return "The firmware SHA-256 does not match the update";
  case DownloadResult::Stalled:
    return "The download stalled";
  }
  return "The update failed";
}

FirmwareDownload::FirmwareDownload(Sha256Hasher &hasher, const char *expectedSha256, uint32_t expectedSize,
                                   uint32_t now, uint32_t stallTimeoutMs)
    : hasher_(hasher), expectedSize_(expectedSize), lastDataAt_(now), stallTimeoutMs_(stallTimeoutMs)
{
  expectedSha256Valid_ = isSha256Hex(expectedSha256);
  expectedSha256_[0] = '\0';
  if (expectedSha256Valid_)
  {
    std::memcpy(expectedSha256_, expectedSha256, sizeof(expectedSha256_));
  }
}

DownloadResult FirmwareDownload::begin(int32_t contentLength) const
{
  if (!expectedSha256Valid_)
  {
    return DownloadResult::MissingSha256;
  }
  if (expectedSize_ == 0 || expectedSize_ > kMaxFirmwareBytes)
  {
    return DownloadResult::SizeMismatch;
  }
  if (contentLength > 0 && static_cast<uint32_t>(contentLength) != expectedSize_)
  {
    return DownloadResult::SizeMismatch;
  }
  return DownloadResult::Complete;
}

bool FirmwareDownload::addChunk(const uint8_t *data, size_t length, uint32_t now)
{
  if (length == 0)
  {
    return true;
  }
  if (length > expectedSize_ - received_)
  {
    return false;
  }
  hasher_.add(data, length);
  received_ += static_cast<uint32_t>(length);
  lastDataAt_ = now;
  return true;
}

bool FirmwareDownload::wantsMoreData() const
{
  return received_ < expectedSize_;
}

bool FirmwareDownload::stalled(uint32_t now) const
{
  return now - lastDataAt_ > stallTimeoutMs_;
}

DownloadResult FirmwareDownload::finish()
{
  if (!expectedSha256Valid_)
  {
    return DownloadResult::MissingSha256;
  }
  if (received_ != expectedSize_)
  {
    return DownloadResult::SizeMismatch;
  }

  char actual[65];
  hasher_.finishHex(actual);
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

bool ProgressThrottle::due(uint32_t received, uint32_t size, uint32_t now)
{
  if (sentEnd_)
  {
    return false;
  }
  if (received >= size)
  {
    sentEnd_ = true;
    lastSentAt_ = now;
    sentAny_ = true;
    return true;
  }
  if (!sentAny_ || now - lastSentAt_ >= intervalMs_)
  {
    sentAny_ = true;
    lastSentAt_ = now;
    return true;
  }
  return false;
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
