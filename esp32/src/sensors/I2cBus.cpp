#include "sensors/I2cBus.h"

#include <Wire.h>

bool i2cDeviceResponds(uint8_t address)
{
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}
