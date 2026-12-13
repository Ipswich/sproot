#pragma once

#include <cstdint>

enum class PathError
{
  None,
  MissingPin,
  InvalidAddress,
  InvalidPin
};

struct DevicePin
{
  PathError error;
  uint8_t address;
  uint8_t pin;
};

/** Parses "/api/outputs/pca9685/{address}/{pin}": address 0x40-0x7F, pin 0-15. */
DevicePin parsePca9685Path(const char *url);

/** Parses "/api/sensors/ads1115/{address}/{pin}": address 0x48-0x4B, pin 0-3. */
DevicePin parseAds1115Path(const char *url);

enum class Ads1115Gain
{
  TwoThirds,
  One,
  Two,
  Four,
  Eight,
  Sixteen
};

/** Parses the ADS1115 "gain" query value ("2/3", "1", "2", "4", "8" or "16"). Returns false for anything else. */
bool parseAds1115Gain(const char *text, Ads1115Gain &gain);

/** Returns true when `percentage` is a valid PCA9685 duty cycle, 0-100. */
bool isValidPca9685Percentage(int percentage);
