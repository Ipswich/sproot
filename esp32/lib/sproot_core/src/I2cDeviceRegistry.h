#pragma once

#include <cstdint>
#include <map>

/**
 * Keeps one driver object per I2C address. `get` reuses a driver while its device still answers on the bus,
 * and otherwise creates a new one and starts it with `begin(address)`.
 *
 * `Driver` needs a default constructor and `bool begin(uint8_t address)`, as the Adafruit ADS1115 and BME280
 * drivers have. `responds` checks whether a device acknowledges at an address.
 */
template <typename Driver>
class I2cDeviceRegistry
{
public:
  typedef bool (*Responds)(uint8_t address);

  explicit I2cDeviceRegistry(Responds responds) : responds_(responds) {}

  ~I2cDeviceRegistry()
  {
    for (auto &entry : drivers_)
    {
      delete entry.second;
    }
  }

  I2cDeviceRegistry(const I2cDeviceRegistry &) = delete;
  I2cDeviceRegistry &operator=(const I2cDeviceRegistry &) = delete;

  /** Returns the driver for `address`, or nullptr when no device starts there. */
  Driver *get(uint8_t address)
  {
    auto existing = drivers_.find(address);
    if (existing != drivers_.end())
    {
      if (responds_(address))
      {
        return existing->second;
      }
      delete existing->second;
      drivers_.erase(existing);
    }

    Driver *driver = new Driver();
    if (!driver->begin(address))
    {
      delete driver;
      return nullptr;
    }
    drivers_[address] = driver;
    return driver;
  }

  size_t size() const { return drivers_.size(); }

private:
  Responds responds_;
  std::map<uint8_t, Driver *> drivers_;
};
