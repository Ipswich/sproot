#include "Pca9685.h"

#include <map>
#include <mutex>

#include <Adafruit_PWMServoDriver.h>
#include <Wire.h>

#include "sensors/I2cBus.h"

static std::map<uint8_t, Adafruit_PWMServoDriver *> pca9685Registry;

/** Returns the driver for `address`, starting one if needed, or nullptr when no PCA9685 answers there. */
static Adafruit_PWMServoDriver *getPCA9685(uint8_t address)
{
  auto existing = pca9685Registry.find(address);
  if (existing != pca9685Registry.end())
  {
    if (i2cDeviceResponds(address))
    {
      return existing->second;
    }
    delete existing->second;
    pca9685Registry.erase(existing);
  }

  Adafruit_PWMServoDriver *pca9685 = new Adafruit_PWMServoDriver(address);
  if (!pca9685->begin())
  {
    delete pca9685;
    return nullptr;
  }
  pca9685->setPWMFreq(800);
  pca9685Registry[address] = pca9685;
  return pca9685;
}

bool setPCA9685Pin(uint8_t address, uint8_t pin, uint8_t percentage)
{
  std::lock_guard<std::mutex> guard(i2cBusLock);
  Adafruit_PWMServoDriver *pca9685 = getPCA9685(address);
  if (pca9685 == nullptr)
  {
    return false;
  }
  pca9685->setPin(pin, map(percentage, 0, 100, 0, 4095));
  return true;
}
