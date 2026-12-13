#include "RequestParsing.h"

#include <cstring>
#include <string>

#include "I2cAddress.h"

namespace
{
  bool parseDecimal(const char *text, unsigned max, uint8_t &out)
  {
    size_t length = std::strlen(text);
    if (length == 0 || length > 3)
    {
      return false;
    }
    unsigned value = 0;
    for (size_t i = 0; i < length; ++i)
    {
      if (text[i] < '0' || text[i] > '9')
      {
        return false;
      }
      value = value * 10 + (text[i] - '0');
    }
    if (value > max)
    {
      return false;
    }
    out = static_cast<uint8_t>(value);
    return true;
  }

  DevicePin parseDevicePinPath(const char *url, const char *prefix, uint8_t minAddress, uint8_t maxAddress, unsigned maxPin)
  {
    DevicePin result{PathError::None, 0, 0};
    size_t prefixLength = std::strlen(prefix);
    if (!url || std::strncmp(url, prefix, prefixLength) != 0)
    {
      result.error = PathError::InvalidAddress;
      return result;
    }

    const char *rest = url + prefixLength;
    const char *slash = std::strchr(rest, '/');
    if (!slash)
    {
      result.error = PathError::MissingPin;
      return result;
    }

    std::string addressText(rest, slash - rest);
    result.address = parseI2CHexAddress(addressText.c_str(), minAddress, maxAddress);
    if (result.address == 0)
    {
      result.error = PathError::InvalidAddress;
      return result;
    }

    if (!parseDecimal(slash + 1, maxPin, result.pin))
    {
      result.error = PathError::InvalidPin;
    }
    return result;
  }
}

DevicePin parsePca9685Path(const char *url)
{
  return parseDevicePinPath(url, "/api/outputs/pca9685/", 0x40, 0x7F, 15);
}

DevicePin parseAds1115Path(const char *url)
{
  return parseDevicePinPath(url, "/api/sensors/ads1115/", 0x48, 0x4B, 3);
}

bool parseAds1115Gain(const char *text, Ads1115Gain &gain)
{
  struct GainName
  {
    const char *name;
    Ads1115Gain gain;
  };
  static const GainName gains[] = {
      {"2/3", Ads1115Gain::TwoThirds},
      {"1", Ads1115Gain::One},
      {"2", Ads1115Gain::Two},
      {"4", Ads1115Gain::Four},
      {"8", Ads1115Gain::Eight},
      {"16", Ads1115Gain::Sixteen},
  };

  if (!text)
  {
    return false;
  }
  for (const GainName &entry : gains)
  {
    if (std::strcmp(text, entry.name) == 0)
    {
      gain = entry.gain;
      return true;
    }
  }
  return false;
}

bool isValidPca9685Percentage(int percentage)
{
  return percentage >= 0 && percentage <= 100;
}
