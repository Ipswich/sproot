#pragma once

#include <cstdint>
#include <string>
#include <vector>

enum class ReadingStatus
{
  Ok,
  NotFound,
  InvalidReading
};

/** A sensor endpoint's response: the JSON body and what kind of result it holds. */
struct ReadingJson
{
  ReadingStatus status;
  char text[160];
};

/** The HTTP status for a reading: 200 when Ok, 404 when NotFound, 500 when InvalidReading. */
int readingHttpStatus(ReadingStatus status);

/** `{"error":"<device> not found at address 0x<address>"}` with status NotFound. */
ReadingJson sensorNotFoundJson(const char *device, uint8_t address);

/** `{"readings":{"raw":<raw>,"voltage":<voltage>}}`, or an InvalidReading error when the voltage is not finite. */
ReadingJson ads1115ReadingJson(int16_t raw, float voltage);

/** `{"readings":{"temperature":..,"humidity":..,"pressure":..}}`, or an InvalidReading error when any value is not finite. */
ReadingJson bme280ReadingJson(float temperatureC, float humidityPercent, float pressureHpa);

/** DallasTemperature's getTempC() result when the sensor does not answer. */
constexpr float kDs18b20DisconnectedC = -127.0f;

/**
 * `{"address":"<address>","temperature":<temperature>}`. A NotFound error when the temperature is
 * kDs18b20DisconnectedC, and an InvalidReading error when it is not finite.
 */
ReadingJson ds18b20ReadingJson(const uint8_t (&address)[8], float temperatureC);

struct Ds18b20Rom
{
  uint8_t bytes[8];
};

/** `{"addresses":["28...","28..."]}` listing each ROM code as 16 lowercase hex characters. */
std::string ds18b20AddressesJson(const std::vector<Ds18b20Rom> &roms);
