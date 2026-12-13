#include "Bme280.h"

#include <I2cDeviceRegistry.h>

#include "sensors/I2cBus.h"

static I2cDeviceRegistry<Adafruit_BME280> bme280Registry(i2cDeviceResponds);

Adafruit_BME280 *getBME280(uint8_t address)
{
  return bme280Registry.get(address);
}

ReadingJson readBME280(uint8_t address)
{
  Adafruit_BME280 *bme280 = getBME280(address);
  if (bme280 == nullptr)
  {
    return sensorNotFoundJson("BME280", address);
  }

  float temperature = bme280->readTemperature();
  float humidity = bme280->readHumidity();
  float pressureHpa = bme280->readPressure() / 100.0F;
  return bme280ReadingJson(temperature, humidity, pressureHpa);
}
