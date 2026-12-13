#pragma once

#include <Adafruit_BME280.h>
#include <ReadingJson.h>

/** Returns the BME280 driver for `address`, or nullptr when no BME280 starts there. */
Adafruit_BME280 *getBME280(uint8_t address);

ReadingJson readBME280(uint8_t address);
