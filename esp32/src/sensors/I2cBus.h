#pragma once

#include <cstdint>
#include <mutex>

/** Held for each sensor read or output write on the I2C bus, which the sensor task and requests share. */
extern std::mutex i2cBusLock;

/** Returns true when a device acknowledges its address on the I2C bus. */
bool i2cDeviceResponds(uint8_t address);
