#include "Pca9685.h"

#include <map>
#include <mutex>

#include <Adafruit_PWMServoDriver.h>
#include <OutputFailsafe.h>
#include <Wire.h>

#include "sensors/I2cBus.h"

static std::map<uint8_t, Adafruit_PWMServoDriver *> pca9685Registry;

static bool readMode1(uint8_t address, uint8_t &mode1)
{
  Wire.beginTransmission(address);
  Wire.write(0x00);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(address, static_cast<uint8_t>(1)) != 1)
  {
    return false;
  }
  mode1 = Wire.read();
  return true;
}

static bool setUp(Adafruit_PWMServoDriver *pca9685)
{
  if (!pca9685->begin())
  {
    return false;
  }
  pca9685->setPWMFreq(800);
  return true;
}

/** Returns the driver for `address`, setting the chip up if it is new or has reset, or nullptr when it is missing. */
static Adafruit_PWMServoDriver *getPCA9685(uint8_t address, bool &wasReset)
{
  wasReset = false;
  auto existing = pca9685Registry.find(address);
  if (existing != pca9685Registry.end())
  {
    uint8_t mode1;
    if (!readMode1(address, mode1))
    {
      return nullptr;
    }
    if (pca9685HasReset(mode1))
    {
      if (!setUp(existing->second))
      {
        return nullptr;
      }
      wasReset = true;
    }
    return existing->second;
  }

  Adafruit_PWMServoDriver *pca9685 = new Adafruit_PWMServoDriver(address);
  if (!setUp(pca9685))
  {
    delete pca9685;
    return nullptr;
  }
  pca9685Registry[address] = pca9685;
  return pca9685;
}

Pca9685Write setPCA9685Pin(uint8_t address, uint8_t pin, uint8_t percentage)
{
  std::lock_guard<std::mutex> guard(i2cBusLock);
  bool wasReset;
  Adafruit_PWMServoDriver *pca9685 = getPCA9685(address, wasReset);
  if (pca9685 == nullptr)
  {
    return Pca9685Write::NotFound;
  }
  pca9685->setPin(pin, map(percentage, 0, 100, 0, 4095));
  return wasReset ? Pca9685Write::WrittenAfterReset : Pca9685Write::Written;
}

std::vector<uint8_t> setUpResetPCA9685s()
{
  std::lock_guard<std::mutex> guard(i2cBusLock);
  std::vector<uint8_t> reset;
  for (const auto &entry : pca9685Registry)
  {
    uint8_t mode1;
    if (readMode1(entry.first, mode1) && pca9685HasReset(mode1) && setUp(entry.second))
    {
      reset.push_back(entry.first);
    }
  }
  return reset;
}
