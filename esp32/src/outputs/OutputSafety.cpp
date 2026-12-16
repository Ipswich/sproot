#include "OutputSafety.h"

#include <Arduino.h>

#include <mutex>
#include <vector>

#include <DeviceProtocol.h>
#include <OutputFailsafe.h>

#include "Pca9685.h"
#include "device/DeviceSettings.h"
#include "servers/DeviceSocket.h"

namespace
{
  const uint32_t kTickIntervalMs = 1000;

  // Not held while calling DeviceSocket, which takes its own lock and calls back in here.
  std::mutex lock;
  OutputFailsafe failsafe(0);
  uint32_t lastTickAt = 0;
  bool unsaved = false;

  // NVS writes take milliseconds, so they happen here in loop() rather than in the WebSocket task that sets values.
  void saveIfChanged()
  {
    std::vector<uint8_t> data;
    {
      std::lock_guard<std::mutex> guard(lock);
      if (!unsaved)
      {
        return;
      }
      unsaved = false;
      data = failsafe.save();
    }
    if (!DeviceSettings::saveFailsafe(data))
    {
      Serial.println("failed to save the failsafe values; retrying");
      std::lock_guard<std::mutex> guard(lock);
      unsaved = true;
    }
  }
}

namespace OutputSafety
{
  void begin()
  {
    std::vector<uint8_t> data;
    if (!DeviceSettings::loadFailsafe(data))
    {
      return;
    }
    std::lock_guard<std::mutex> guard(lock);
    if (failsafe.restore(data.data(), data.size()))
    {
      Serial.printf("restored %u failsafe values\n", (unsigned)((data.size() - 1) / 3));
    }
    else
    {
      Serial.println("ignored unreadable saved failsafe values");
    }
  }

  void heardFromSproot()
  {
    std::lock_guard<std::mutex> guard(lock);
    if (failsafe.engaged())
    {
      Serial.println("failsafe ended: Sproot is back");
    }
    failsafe.heard(millis());
  }

  void setFailsafe(uint8_t address, uint8_t pin, bool hold, uint8_t value)
  {
    std::lock_guard<std::mutex> guard(lock);
    if (failsafe.set(address, pin, hold, value))
    {
      unsaved = true;
    }
  }

  void clearFailsafe()
  {
    std::lock_guard<std::mutex> guard(lock);
    if (failsafe.clear())
    {
      unsaved = true;
    }
  }

  void chipReset(uint8_t address)
  {
    {
      std::lock_guard<std::mutex> guard(lock);
      failsafe.chipReset(address);
    }
    Serial.printf("PCA9685 at 0x%02x reset; set it up again\n", address);
    DeviceSocket::sendEvent(outputsResetEvent(address));
  }

  void tick()
  {
    uint32_t now = millis();
    if (now - lastTickAt < kTickIntervalMs)
    {
      return;
    }
    lastTickAt = now;

    saveIfChanged();
    for (uint8_t address : setUpResetPCA9685s())
    {
      chipReset(address);
    }

    std::vector<FailsafeWrite> writes;
    {
      std::lock_guard<std::mutex> guard(lock);
      bool wasEngaged = failsafe.engaged();
      writes = failsafe.due(now);
      if (!wasEngaged && failsafe.engaged())
      {
        Serial.printf("failsafe engaged: no message from Sproot in %u s\n", (unsigned)(kFailsafeTimeoutMs / 1000));
      }
    }
    for (const FailsafeWrite &write : writes)
    {
      Pca9685Write written = setPCA9685Pin(write.address, write.pin, write.value);
      if (written == Pca9685Write::NotFound)
      {
        continue;
      }
      if (written == Pca9685Write::WrittenAfterReset)
      {
        chipReset(write.address);
      }
      std::lock_guard<std::mutex> guard(lock);
      failsafe.applied(write.address, write.pin);
    }
  }
}
