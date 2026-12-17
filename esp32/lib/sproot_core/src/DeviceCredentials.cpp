#include "DeviceCredentials.h"

#include <cstring>

namespace
{
  const uint8_t kRecordFormat = 1;
  const size_t kHeaderBytes = 1 + kDeviceKeyBytes;
}

std::vector<uint8_t> encodeDeviceCredentials(const uint8_t (&key)[kDeviceKeyBytes], const std::string &apPassword)
{
  std::vector<uint8_t> record;
  record.reserve(kHeaderBytes + apPassword.size());
  record.push_back(kRecordFormat);
  record.insert(record.end(), key, key + kDeviceKeyBytes);
  record.insert(record.end(), apPassword.begin(), apPassword.end());
  return record;
}

bool decodeDeviceCredentials(const uint8_t *data, size_t length, uint8_t (&key)[kDeviceKeyBytes],
                             std::string &apPassword)
{
  if (data == nullptr || length < kHeaderBytes || length > kHeaderBytes + kMaxHotspotPasswordBytes ||
      data[0] != kRecordFormat)
  {
    return false;
  }
  std::memcpy(key, data + 1, kDeviceKeyBytes);
  apPassword.assign(reinterpret_cast<const char *>(data + kHeaderBytes), length - kHeaderBytes);
  return true;
}
