#pragma once

#include <cstdint>

/** Sets a channel's duty cycle, 0-100%. Returns false when no PCA9685 answers at `address`. */
bool setPCA9685Pin(uint8_t address, uint8_t pin, uint8_t percentage);
