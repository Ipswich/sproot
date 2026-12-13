#pragma once

#include <cstdint>

/** Returns true when a device acknowledges its address on the I2C bus. */
bool i2cDeviceResponds(uint8_t address);
