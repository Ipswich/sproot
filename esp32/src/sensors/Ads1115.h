#pragma once

#include <Adafruit_ADS1X15.h>
#include <DeviceProtocol.h>

/** Reads one single-ended channel. Call with the I2C bus lock held. */
ReadResult readADS1115(uint8_t address, uint8_t pin, Ads1115Gain gain);
