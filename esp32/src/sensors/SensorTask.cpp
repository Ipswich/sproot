#include "sensors/SensorTask.h"

#include <Arduino.h>

#include <mutex>
#include <vector>

#include <DeviceProtocol.h>

#include "sensors/Ads1115.h"
#include "sensors/Bme280.h"
#include "sensors/Ds18b20.h"
#include "sensors/I2cBus.h"
#include "servers/DeviceSocket.h"

namespace
{
  const uint32_t kReadIntervalMs = 1000;

  TaskHandle_t sensorTask = nullptr;

  ReadResult readI2c(const DeviceRequest &read)
  {
    std::lock_guard<std::mutex> guard(i2cBusLock);
    if (read.op == DeviceOp::Bme280Read)
    {
      return readBME280(read.address);
    }
    return readADS1115(read.address, read.pin, read.gain);
  }

  void readAll()
  {
    std::vector<DeviceRequest> reads = DeviceSocket::dueSensorReads();
    bool anyDs18b20 = false;
    for (const DeviceRequest &read : reads)
    {
      if (read.op == DeviceOp::Ds18b20Addresses)
      {
        DeviceSocket::storeSensorRead(read, scanDS18B20Addresses());
      }
      anyDs18b20 = anyDs18b20 || read.op == DeviceOp::Ds18b20Read;
    }
    if (anyDs18b20)
    {
      requestDS18B20Temperatures();
    }

    for (const DeviceRequest &read : reads)
    {
      switch (read.op)
      {
      case DeviceOp::Ds18b20Read:
        DeviceSocket::storeSensorRead(read, readDS18B20(read.rom));
        break;
      case DeviceOp::Bme280Read:
      case DeviceOp::Ads1115Read:
        DeviceSocket::storeSensorRead(read, readI2c(read));
        break;
      default:
        break;
      }
    }
  }

  void sensorLoop(void *)
  {
    ds18b20.begin();
    for (;;)
    {
      readAll();
      ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(kReadIntervalMs));
    }
  }
}

void startSensorTask()
{
  if (!sensorTask)
  {
    xTaskCreate(sensorLoop, "sensors", 6144, nullptr, 1, &sensorTask);
  }
}

void notifySensorTask()
{
  if (sensorTask)
  {
    xTaskNotifyGive(sensorTask);
  }
}
