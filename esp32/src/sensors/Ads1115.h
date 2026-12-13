#pragma once

#include <Adafruit_ADS1X15.h>
#include <ReadingJson.h>

/** Returns the ADS1115 driver for `address`, or nullptr when no ADS1115 starts there. */
Adafruit_ADS1115 *getADS1115(uint8_t address);

ReadingJson readADS1115(uint8_t address, uint8_t pin, adsGain_t gain);
