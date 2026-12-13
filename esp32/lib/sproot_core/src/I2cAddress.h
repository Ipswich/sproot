#pragma once

#include <cstdint>

/**
 * Parses a hexadecimal I2C address such as "0x48" or "48" and returns it if it lies within [min, max].
 * Returns 0 for anything else, since 0 is the general call address and never a valid device address.
 */
uint8_t parseI2CHexAddress(const char *text, uint8_t min, uint8_t max);
