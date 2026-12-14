#pragma once

#include <Adafruit_BME280.h>
#include <DeviceProtocol.h>

/** Call with the I2C bus lock held. */
ReadResult readBME280(uint8_t address);
