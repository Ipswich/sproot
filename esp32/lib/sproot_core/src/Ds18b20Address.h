#pragma once

#include <cstdint>

/** Returns true for a 16-character hex ROM code with the DS18B20 family code 0x28 ("28..."). */
bool isValidDs18b20Address(const char *text);

/** Converts a 16-character hex ROM code into its 8 bytes. Returns false if `text` is not 16 hex characters. */
bool parseDs18b20Address(const char *text, uint8_t (&address)[8]);

/** Writes the 8 ROM bytes as 16 lowercase hex characters followed by a terminating null. */
void formatDs18b20Address(const uint8_t (&address)[8], char (&text)[17]);
