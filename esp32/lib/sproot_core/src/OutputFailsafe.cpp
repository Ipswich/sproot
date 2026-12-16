#include "OutputFailsafe.h"

namespace
{
  const uint8_t kSaveFormat = 1;
  const size_t kSavedChannelBytes = 3;
}

bool OutputFailsafe::set(uint8_t address, uint8_t pin, bool hold, uint8_t value)
{
  uint16_t channel = key(address, pin);
  if (hold)
  {
    pending_.erase(channel);
    return values_.erase(channel) > 0;
  }
  auto existing = values_.find(channel);
  bool changed = existing == values_.end() || existing->second != value;
  values_[channel] = value;
  if (engaged_)
  {
    pending_.insert(channel);
  }
  return changed;
}

bool OutputFailsafe::clear()
{
  bool changed = !values_.empty();
  values_.clear();
  pending_.clear();
  return changed;
}

std::vector<uint8_t> OutputFailsafe::save() const
{
  std::vector<uint8_t> data;
  data.reserve(1 + values_.size() * kSavedChannelBytes);
  data.push_back(kSaveFormat);
  for (const auto &entry : values_)
  {
    data.push_back(static_cast<uint8_t>(entry.first >> 8));
    data.push_back(static_cast<uint8_t>(entry.first & 0xff));
    data.push_back(entry.second);
  }
  return data;
}

bool OutputFailsafe::restore(const uint8_t *data, size_t length)
{
  if (data == nullptr || length == 0 || data[0] != kSaveFormat || (length - 1) % kSavedChannelBytes != 0)
  {
    return false;
  }
  std::map<uint16_t, uint8_t> values;
  for (size_t i = 1; i < length; i += kSavedChannelBytes)
  {
    uint8_t address = data[i], pin = data[i + 1], value = data[i + 2];
    if (address < 0x40 || address > 0x7f || pin > 15 || value > 100)
    {
      return false;
    }
    values[key(address, pin)] = value;
  }
  values_ = values;
  pending_.clear();
  if (engaged_)
  {
    for (const auto &entry : values_)
    {
      pending_.insert(entry.first);
    }
  }
  return true;
}

void OutputFailsafe::heard(uint32_t now)
{
  lastHeardAt_ = now;
  engaged_ = false;
  pending_.clear();
}

std::vector<FailsafeWrite> OutputFailsafe::due(uint32_t now)
{
  if (!engaged_ && now - lastHeardAt_ >= kFailsafeTimeoutMs)
  {
    engaged_ = true;
    for (const auto &entry : values_)
    {
      pending_.insert(entry.first);
    }
  }
  std::vector<FailsafeWrite> writes;
  for (uint16_t channel : pending_)
  {
    writes.push_back({static_cast<uint8_t>(channel >> 8), static_cast<uint8_t>(channel & 0xff), values_[channel]});
  }
  return writes;
}

void OutputFailsafe::applied(uint8_t address, uint8_t pin) { pending_.erase(key(address, pin)); }

void OutputFailsafe::chipReset(uint8_t address)
{
  if (!engaged_)
  {
    return;
  }
  for (const auto &entry : values_)
  {
    if (entry.first >> 8 == address)
    {
      pending_.insert(entry.first);
    }
  }
}
