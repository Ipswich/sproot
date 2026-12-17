#pragma once

#include <cstdint>
#include <vector>

enum class Pca9685Write
{
  Written,
  /** Written after setting the chip up again, since it had reset and every other channel on it is off. */
  WrittenAfterReset,
  NotFound
};

/** Sets a channel's duty cycle, 0-100%. */
Pca9685Write setPCA9685Pin(uint8_t address, uint8_t pin, uint8_t percentage);

/** Sets up again each PCA9685 in use that has reset, and returns their addresses. */
std::vector<uint8_t> setUpResetPCA9685s();
