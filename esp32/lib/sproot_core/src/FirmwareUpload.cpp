#include "FirmwareUpload.h"

#include <cctype>
#include <cstring>

#include "DeviceProtocol.h"

const char *updateResultMessage(UpdateResult result)
{
  switch (result)
  {
  case UpdateResult::Ok:
    return "ok";
  case UpdateResult::Busy:
    return "An update is already in progress";
  case UpdateResult::NotStarted:
    return "No update is in progress on this connection";
  case UpdateResult::WrongOffset:
    return "The chunk does not continue the update";
  case UpdateResult::MissingSha256:
    return "The update has no valid SHA-256";
  case UpdateResult::SizeMismatch:
    return "The firmware size does not match the update";
  case UpdateResult::ShaMismatch:
    return "The firmware SHA-256 does not match the update";
  }
  return "The update failed";
}

FirmwareUpload::FirmwareUpload(Sha256Hasher &hasher, uint32_t stallTimeoutMs)
    : hasher_(hasher), stallTimeoutMs_(stallTimeoutMs)
{
}

UpdateResult FirmwareUpload::begin(uint32_t session, uint32_t size, const char *sha256, uint32_t now,
                                   bool &replaced)
{
  replaced = false;
  if (active_ && session_ == session)
  {
    return UpdateResult::Busy;
  }
  if (!isSha256Hex(sha256))
  {
    return UpdateResult::MissingSha256;
  }
  if (size == 0 || size > kMaxFirmwareBytes)
  {
    return UpdateResult::SizeMismatch;
  }
  replaced = active_;
  active_ = true;
  session_ = session;
  size_ = size;
  received_ = 0;
  lastDataAt_ = now;
  std::memcpy(sha256_, sha256, sizeof(sha256_));
  hasher_.reset();
  return UpdateResult::Ok;
}

UpdateResult FirmwareUpload::checkChunk(uint32_t session, uint32_t offset, size_t length) const
{
  if (!active_ || session_ != session)
  {
    return UpdateResult::NotStarted;
  }
  if (offset != received_)
  {
    return UpdateResult::WrongOffset;
  }
  if (length == 0 || length > size_ - received_)
  {
    return UpdateResult::SizeMismatch;
  }
  return UpdateResult::Ok;
}

void FirmwareUpload::addChunk(const uint8_t *data, size_t length, uint32_t now)
{
  hasher_.add(data, length);
  received_ += static_cast<uint32_t>(length);
  lastDataAt_ = now;
}

UpdateResult FirmwareUpload::finish(uint32_t session)
{
  if (!active_ || session_ != session)
  {
    return UpdateResult::NotStarted;
  }
  active_ = false;
  if (received_ != size_)
  {
    return UpdateResult::SizeMismatch;
  }
  char actual[65];
  hasher_.finishHex(actual);
  for (size_t i = 0; i < 64; ++i)
  {
    if (std::tolower(static_cast<unsigned char>(actual[i])) != std::tolower(static_cast<unsigned char>(sha256_[i])))
    {
      return UpdateResult::ShaMismatch;
    }
  }
  return UpdateResult::Ok;
}

bool FirmwareUpload::stalled(uint32_t now) const
{
  return active_ && now - lastDataAt_ > stallTimeoutMs_;
}

void FirmwareUpload::abort()
{
  active_ = false;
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
