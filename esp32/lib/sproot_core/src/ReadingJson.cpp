#include "ReadingJson.h"

#include <cmath>
#include <cstdio>

#include "Ds18b20Address.h"

namespace
{
  ReadingJson errorJson(ReadingStatus status, const char *message)
  {
    ReadingJson result;
    result.status = status;
    snprintf(result.text, sizeof(result.text), "{\"error\":\"%s\"}", message);
    return result;
  }

  ReadingJson invalidReadingJson(const char *device)
  {
    char message[64];
    snprintf(message, sizeof(message), "%s returned an invalid reading", device);
    return errorJson(ReadingStatus::InvalidReading, message);
  }
}

int readingHttpStatus(ReadingStatus status)
{
  switch (status)
  {
  case ReadingStatus::Ok:
    return 200;
  case ReadingStatus::NotFound:
    return 404;
  case ReadingStatus::InvalidReading:
    return 500;
  }
  return 500;
}

ReadingJson sensorNotFoundJson(const char *device, uint8_t address)
{
  char message[64];
  snprintf(message, sizeof(message), "%s not found at address 0x%02x", device, address);
  return errorJson(ReadingStatus::NotFound, message);
}

ReadingJson ads1115ReadingJson(int16_t raw, float voltage)
{
  if (!std::isfinite(voltage))
  {
    return invalidReadingJson("ADS1115");
  }
  ReadingJson result;
  result.status = ReadingStatus::Ok;
  snprintf(result.text, sizeof(result.text), "{\"readings\":{\"raw\":%d,\"voltage\":%.4f}}", raw, voltage);
  return result;
}

ReadingJson bme280ReadingJson(float temperatureC, float humidityPercent, float pressureHpa)
{
  if (!std::isfinite(temperatureC) || !std::isfinite(humidityPercent) || !std::isfinite(pressureHpa))
  {
    return invalidReadingJson("BME280");
  }
  ReadingJson result;
  result.status = ReadingStatus::Ok;
  snprintf(result.text, sizeof(result.text),
           "{\"readings\":{\"temperature\":%.2f,\"humidity\":%.2f,\"pressure\":%.2f}}",
           temperatureC, humidityPercent, pressureHpa);
  return result;
}

ReadingJson ds18b20ReadingJson(const uint8_t (&address)[8], float temperatureC)
{
  if (temperatureC == kDs18b20DisconnectedC)
  {
    return errorJson(ReadingStatus::NotFound, "Sensor not connected at given address");
  }
  if (!std::isfinite(temperatureC))
  {
    return invalidReadingJson("DS18B20");
  }
  char addressText[17];
  formatDs18b20Address(address, addressText);
  ReadingJson result;
  result.status = ReadingStatus::Ok;
  snprintf(result.text, sizeof(result.text), "{\"address\":\"%s\",\"temperature\":%.2f}", addressText, temperatureC);
  return result;
}

std::string ds18b20AddressesJson(const std::vector<Ds18b20Rom> &roms)
{
  std::string json = "{\"addresses\":[";
  for (size_t i = 0; i < roms.size(); ++i)
  {
    char addressText[17];
    formatDs18b20Address(roms[i].bytes, addressText);
    if (i > 0)
    {
      json += ",";
    }
    json += "\"";
    json += addressText;
    json += "\"";
  }
  json += "]}";
  return json;
}
