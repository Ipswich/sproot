#include "Ads1115.h"

#include <I2cDeviceRegistry.h>

#include "sensors/I2cBus.h"

static I2cDeviceRegistry<Adafruit_ADS1115> ads1115Registry(i2cDeviceResponds);

Adafruit_ADS1115 *getADS1115(uint8_t address)
{
  return ads1115Registry.get(address);
}

ReadingJson readADS1115(uint8_t address, uint8_t pin, adsGain_t gain)
{
  Adafruit_ADS1115 *ads1115 = getADS1115(address);
  if (ads1115 == nullptr)
  {
    return sensorNotFoundJson("ADS1115", address);
  }

  ads1115->setGain(gain);
  int16_t reading = ads1115->readADC_SingleEnded(pin);
  return ads1115ReadingJson(reading, ads1115->computeVolts(reading));
}
