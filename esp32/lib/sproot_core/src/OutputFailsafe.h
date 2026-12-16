#pragma once

#include <cstddef>
#include <cstdint>
#include <map>
#include <set>
#include <vector>

/** Matches FAILSAFE_TIMEOUT_MS in common/src/esp32/Protocol.ts. */
constexpr uint32_t kFailsafeTimeoutMs = 60000;

/** MODE1's SLEEP bit. A PCA9685 starts with it set after power-on, and Sproot's driver clears it. */
constexpr uint8_t kPca9685Mode1Sleep = 0x10;

/** Whether a PCA9685's MODE1 register shows it reset since it was set up: it is asleep with every channel off. */
inline bool pca9685HasReset(uint8_t mode1) { return (mode1 & kPca9685Mode1Sleep) != 0; }

struct FailsafeWrite
{
  uint8_t address;
  uint8_t pin;
  uint8_t value;
};

/**
 * Each PCA9685 channel's failsafe value, and when to apply them: once the device has had no message from Sproot
 * for kFailsafeTimeoutMs. Not thread-safe; the caller serializes access.
 */
class OutputFailsafe
{
public:
  explicit OutputFailsafe(uint32_t now) : lastHeardAt_(now) {}

  /** Sets a channel's failsafe value, or with `hold` leaves the channel as it is. Returns true when that changed it. */
  bool set(uint8_t address, uint8_t pin, bool hold, uint8_t value);

  /** Clears every channel's failsafe value, so each holds. Returns true when any value was set. */
  bool clear();

  /** The failsafe values in the form restore() reads, for keeping them across restarts. */
  std::vector<uint8_t> save() const;

  /**
   * Replaces the failsafe values with ones save() wrote. Rejects data it cannot read, keeping none of it, so a
   * damaged record never drives a channel.
   */
  bool restore(const uint8_t *data, size_t length);

  /** Records a message from Sproot, which ends the failsafe. */
  void heard(uint32_t now);

  /**
   * The writes still to make. Empty until the timeout passes; then every channel with a value, until applied()
   * confirms each one.
   */
  std::vector<FailsafeWrite> due(uint32_t now);

  void applied(uint8_t address, uint8_t pin);

  /** Marks every channel on a PCA9685 that reset as due again while the failsafe is engaged. */
  void chipReset(uint8_t address);

  bool engaged() const { return engaged_; }

private:
  static uint16_t key(uint8_t address, uint8_t pin) { return static_cast<uint16_t>(address << 8 | pin); }

  std::map<uint16_t, uint8_t> values_;
  std::set<uint16_t> pending_;
  uint32_t lastHeardAt_;
  bool engaged_ = false;
};
