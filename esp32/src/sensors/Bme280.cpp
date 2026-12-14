#include "Bme280.h"

#include <I2cDeviceRegistry.h>

#include "sensors/I2cBus.h"

static I2cDeviceRegistry<Adafruit_BME280> bme280Registry(i2cDeviceResponds);

ReadResult readBME280(uint8_t address)
{
  Adafruit_BME280 *bme280 = bme280Registry.get(address);
  if (bme280 == nullptr)
  {
    return sensorNotFound("BME280", address);
  }

  float temperature = bme280->readTemperature();
  float humidity = bme280->readHumidity();
  float pressureHpa = bme280->readPressure() / 100.0F;
  return bme280Reading(temperature, humidity, pressureHpa);
}
