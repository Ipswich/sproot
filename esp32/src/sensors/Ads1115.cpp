#include "Ads1115.h"

#include <I2cDeviceRegistry.h>

#include "sensors/I2cBus.h"

static I2cDeviceRegistry<Adafruit_ADS1115> ads1115Registry(i2cDeviceResponds);

static adsGain_t toAdafruitGain(Ads1115Gain gain)
{
  switch (gain)
  {
  case Ads1115Gain::TwoThirds:
    return GAIN_TWOTHIRDS;
  case Ads1115Gain::Two:
    return GAIN_TWO;
  case Ads1115Gain::Four:
    return GAIN_FOUR;
  case Ads1115Gain::Eight:
    return GAIN_EIGHT;
  case Ads1115Gain::Sixteen:
    return GAIN_SIXTEEN;
  case Ads1115Gain::One:
  default:
    return GAIN_ONE;
  }
}

ReadResult readADS1115(uint8_t address, uint8_t pin, Ads1115Gain gain)
{
  Adafruit_ADS1115 *ads1115 = ads1115Registry.get(address);
  if (ads1115 == nullptr)
  {
    return sensorNotFound("ADS1115", address);
  }

  ads1115->setGain(toAdafruitGain(gain));
  int16_t reading = ads1115->readADC_SingleEnded(pin);
  return ads1115Reading(reading, ads1115->computeVolts(reading));
}
