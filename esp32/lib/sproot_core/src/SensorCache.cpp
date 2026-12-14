#include "SensorCache.h"

#include "Ds18b20Address.h"

bool SensorCache::isCachedOp(DeviceOp op)
{
  switch (op)
  {
  case DeviceOp::Ds18b20Addresses:
  case DeviceOp::Ds18b20Read:
  case DeviceOp::Bme280Read:
  case DeviceOp::Ads1115Read:
    return true;
  default:
    return false;
  }
}

std::string SensorCache::keyFor(const DeviceRequest &request)
{
  std::string key = deviceOpName(request.op);
  switch (request.op)
  {
  case DeviceOp::Ds18b20Read:
  {
    char address[17];
    formatDs18b20Address(request.rom, address);
    key += std::string(":") + address;
    break;
  }
  case DeviceOp::Bme280Read:
    key += ":" + std::to_string(request.address);
    break;
  case DeviceOp::Ads1115Read:
    key += ":" + std::to_string(request.address) + ":" + std::to_string(request.pin) + ":" +
           ads1115GainName(request.gain);
    break;
  default:
    break;
  }
  return key;
}

SensorCache::Entry *SensorCache::find(const std::string &key)
{
  for (Entry &entry : entries_)
  {
    if (entry.key == key)
    {
      return &entry;
    }
  }
  return nullptr;
}

SensorCache::Lookup SensorCache::lookup(const DeviceRequest &request, uint32_t session, uint32_t now,
                                        ReadResult &result)
{
  std::string key = keyFor(request);
  Entry *entry = find(key);
  if (!entry)
  {
    if (entries_.size() >= maxEntries_)
    {
      return Lookup::Full;
    }
    entries_.emplace_back();
    entry = &entries_.back();
    entry->key = key;
    entry->read = request;
  }
  entry->askedAt = now;

  if (entry->hasResult && now - entry->readAt <= maxAgeMs_)
  {
    result = entry->result;
    return Lookup::Ready;
  }
  if (entry->waiting.size() >= maxWaiting_)
  {
    return Lookup::Full;
  }
  entry->waiting.push_back({session, request.id});
  return Lookup::Waiting;
}

std::vector<DeviceRequest> SensorCache::due(uint32_t now)
{
  std::vector<DeviceRequest> reads;
  for (size_t i = 0; i < entries_.size();)
  {
    Entry &entry = entries_[i];
    if (now - entry.askedAt > keepMs_ && entry.waiting.empty())
    {
      entries_.erase(entries_.begin() + static_cast<long>(i));
      continue;
    }
    reads.push_back(entry.read);
    ++i;
  }
  return reads;
}

std::vector<WaitingReply> SensorCache::store(const DeviceRequest &read, const ReadResult &result, uint32_t now)
{
  Entry *entry = find(keyFor(read));
  if (!entry)
  {
    return {};
  }
  entry->hasResult = true;
  entry->result = result;
  entry->readAt = now;
  std::vector<WaitingReply> waiting;
  waiting.swap(entry->waiting);
  return waiting;
}

void SensorCache::clearWaiting()
{
  for (Entry &entry : entries_)
  {
    entry.waiting.clear();
  }
}
