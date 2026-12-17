#pragma once

#include <cstdint>

/**
 * Puts each PCA9685 channel in its failsafe state when Sproot goes quiet for kFailsafeTimeoutMs, and tells Sproot
 * when a PCA9685 resets so it can write its outputs again.
 */
namespace OutputSafety
{
  /** Restores the failsafe values saved before the last restart. Call once at boot, after DeviceSettings::load(). */
  void begin();

  /** Records a message from Sproot, which restarts the failsafe timeout. */
  void heardFromSproot();

  /** Sets a channel's failsafe value, or with `hold` leaves the channel as it is. tick() saves the change to NVS. */
  void setFailsafe(uint8_t address, uint8_t pin, bool hold, uint8_t value);

  /** Clears every channel's failsafe value. tick() saves the change to NVS. */
  void clearFailsafe();

  /** Sends `outputsReset` for a PCA9685 that reset, and applies its failsafe values again if they are in force. */
  void chipReset(uint8_t address);

  /** Saves changed failsafe values, checks for PCA9685 resets and applies failsafe values that are due. Call from loop(). */
  void tick();
}
