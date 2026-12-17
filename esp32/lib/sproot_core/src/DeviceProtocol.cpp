#include "DeviceProtocol.h"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstring>

#include "Base64.h"
#include "Ds18b20Address.h"
#include "I2cAddress.h"

namespace
{
  struct OpName
  {
    const char *name;
    DeviceOp op;
  };

  const OpName kOps[] = {
      {"hello", DeviceOp::Hello},
      {"ping", DeviceOp::Ping},
      {"ds18b20Addresses", DeviceOp::Ds18b20Addresses},
      {"ds18b20Read", DeviceOp::Ds18b20Read},
      {"bme280Read", DeviceOp::Bme280Read},
      {"ads1115Read", DeviceOp::Ads1115Read},
      {"pca9685Write", DeviceOp::Pca9685Write},
      {"pca9685Failsafe", DeviceOp::Pca9685Failsafe},
      {"pca9685FailsafeClear", DeviceOp::Pca9685FailsafeClear},
      {"updateBegin", DeviceOp::UpdateBegin},
      {"updateChunk", DeviceOp::UpdateChunk},
      {"updateEnd", DeviceOp::UpdateEnd},
  };

  struct GainName
  {
    const char *name;
    Ads1115Gain gain;
  };

  const GainName kGains[] = {
      {"2/3", Ads1115Gain::TwoThirds}, {"1", Ads1115Gain::One},   {"2", Ads1115Gain::Two},
      {"4", Ads1115Gain::Four},        {"8", Ads1115Gain::Eight}, {"16", Ads1115Gain::Sixteen},
  };

  bool hasMember(JsonObjectConst object, const char *name)
  {
    for (JsonPairConst member : object)
    {
      if (std::strcmp(member.key().c_str(), name) == 0)
      {
        return true;
      }
    }
    return false;
  }

  bool readInteger(JsonVariantConst value, long min, long max, long &out)
  {
    if (!value.is<long>())
    {
      return false;
    }
    out = value.as<long>();
    return out >= min && out <= max;
  }

  bool isHex(const char *text, size_t length)
  {
    if (std::strlen(text) != length)
    {
      return false;
    }
    for (size_t i = 0; i < length; ++i)
    {
      if (!std::isxdigit(static_cast<unsigned char>(text[i])))
      {
        return false;
      }
    }
    return true;
  }

  bool readI2cAddress(JsonVariantConst value, uint8_t min, uint8_t max, uint8_t &out)
  {
    if (!value.is<const char *>())
    {
      return false;
    }
    out = parseI2CHexAddress(value.as<const char *>(), min, max);
    return out != 0;
  }

  /** Returns null when the params are valid, otherwise the invalid_params message. */
  const char *readParams(JsonObjectConst m, DeviceRequest &request)
  {
    long number = 0;
    switch (request.op)
    {
    case DeviceOp::Hello:
    case DeviceOp::Ping:
    case DeviceOp::Ds18b20Addresses:
    case DeviceOp::Pca9685FailsafeClear:
      return nullptr;
    case DeviceOp::Ds18b20Read:
    {
      const char *address = m["address"].is<const char *>() ? m["address"].as<const char *>() : nullptr;
      if (!address || !isValidDs18b20Address(address) || !parseDs18b20Address(address, request.rom))
      {
        return "address must be a DS18B20 ROM code: 16 hex characters starting with 28";
      }
      return nullptr;
    }
    case DeviceOp::Bme280Read:
      if (!readI2cAddress(m["address"], 0x76, 0x77, request.address))
      {
        return "address must be 0x76 or 0x77";
      }
      return nullptr;
    case DeviceOp::Ads1115Read:
      if (!readI2cAddress(m["address"], 0x48, 0x4B, request.address))
      {
        return "address must be 0x48 to 0x4B";
      }
      if (!readInteger(m["pin"], 0, 3, number))
      {
        return "pin must be an integer from 0 to 3";
      }
      request.pin = static_cast<uint8_t>(number);
      request.gain = Ads1115Gain::One;
      if (hasMember(m, "gain") &&
          (!m["gain"].is<const char *>() || !parseAds1115Gain(m["gain"].as<const char *>(), request.gain)))
      {
        return "gain must be one of 2/3, 1, 2, 4, 8, 16";
      }
      return nullptr;
    case DeviceOp::Pca9685Write:
      if (!readI2cAddress(m["address"], 0x40, 0x7F, request.address))
      {
        return "address must be 0x40 to 0x7F";
      }
      if (!readInteger(m["pin"], 0, 15, number))
      {
        return "pin must be an integer from 0 to 15";
      }
      request.pin = static_cast<uint8_t>(number);
      if (!readInteger(m["value"], 0, 100, number))
      {
        return "value must be an integer from 0 to 100";
      }
      request.value = static_cast<uint8_t>(number);
      return nullptr;
    case DeviceOp::Pca9685Failsafe:
      if (!readI2cAddress(m["address"], 0x40, 0x7F, request.address))
      {
        return "address must be 0x40 to 0x7F";
      }
      if (!readInteger(m["pin"], 0, 15, number))
      {
        return "pin must be an integer from 0 to 15";
      }
      request.pin = static_cast<uint8_t>(number);
      if (hasMember(m, "value") && m["value"].isNull())
      {
        request.hold = true;
        return nullptr;
      }
      if (!readInteger(m["value"], 0, 100, number))
      {
        return "value must be null or an integer from 0 to 100";
      }
      request.value = static_cast<uint8_t>(number);
      return nullptr;
    case DeviceOp::UpdateBegin:
      if (!readInteger(m["size"], 1, kMaxFirmwareBytes, number))
      {
        return "size must be an integer from 1 to 1966080";
      }
      request.size = static_cast<uint32_t>(number);
      if (!m["sha256"].is<const char *>() || !isHex(m["sha256"].as<const char *>(), 64))
      {
        return "sha256 must be 64 hex characters";
      }
      std::strncpy(request.sha256, m["sha256"].as<const char *>(), 64);
      request.sha256[64] = '\0';
      return nullptr;
    case DeviceOp::UpdateChunk:
    {
      if (!readInteger(m["offset"], 0, kMaxFirmwareBytes - 1, number))
      {
        return "offset must be an integer from 0 to 1966079";
      }
      request.offset = static_cast<uint32_t>(number);
      JsonVariantConst data = m["data"];
      if (!data.is<const char *>() ||
          !decodeBase64(data.as<const char *>(), std::strlen(data.as<const char *>()), request.data) ||
          request.data.empty() || request.data.size() > kFirmwareChunkBytes)
      {
        return "data must be base64 of 1 to 2048 bytes";
      }
      return nullptr;
    }
    case DeviceOp::UpdateEnd:
      return nullptr;
    }
    return "unknown op";
  }

  ParsedRequest rejection(ParsedRequest parsed, ProtocolErrorCode code, const char *message)
  {
    parsed.valid = false;
    parsed.code = code;
    parsed.message = message;
    return parsed;
  }

  std::string formatFixed(float value, int decimals)
  {
    char text[32];
    std::snprintf(text, sizeof(text), "%.*f", decimals, static_cast<double>(value));
    return text;
  }
}

const char *protocolErrorCodeName(ProtocolErrorCode code)
{
  switch (code)
  {
  case ProtocolErrorCode::Malformed:
    return "malformed";
  case ProtocolErrorCode::UnsupportedVersion:
    return "unsupported_version";
  case ProtocolErrorCode::UnknownOp:
    return "unknown_op";
  case ProtocolErrorCode::InvalidParams:
    return "invalid_params";
  case ProtocolErrorCode::NotFound:
    return "not_found";
  case ProtocolErrorCode::DeviceError:
    return "device_error";
  case ProtocolErrorCode::Busy:
    return "busy";
  }
  return "device_error";
}

const char *deviceOpName(DeviceOp op)
{
  for (const OpName &entry : kOps)
  {
    if (entry.op == op)
    {
      return entry.name;
    }
  }
  return "";
}

bool parseAds1115Gain(const char *text, Ads1115Gain &gain)
{
  if (!text)
  {
    return false;
  }
  for (const GainName &entry : kGains)
  {
    if (std::strcmp(text, entry.name) == 0)
    {
      gain = entry.gain;
      return true;
    }
  }
  return false;
}

const char *ads1115GainName(Ads1115Gain gain)
{
  for (const GainName &entry : kGains)
  {
    if (entry.gain == gain)
    {
      return entry.name;
    }
  }
  return "1";
}

ParsedRequest parseDeviceRequest(const char *text, size_t length)
{
  ParsedRequest parsed;
  JsonDocument doc;
  if (length == 0 || deserializeJson(doc, text, length))
  {
    return rejection(parsed, ProtocolErrorCode::Malformed, "not valid JSON");
  }
  if (!doc.is<JsonObjectConst>())
  {
    return rejection(parsed, ProtocolErrorCode::Malformed, "not a JSON object");
  }
  JsonObjectConst message = doc.as<JsonObjectConst>();

  if (!message["id"].is<uint32_t>())
  {
    return rejection(parsed, ProtocolErrorCode::Malformed, "id must be an integer from 0 to 4294967295");
  }
  parsed.hasId = true;
  parsed.id = message["id"].as<uint32_t>();
  parsed.request.id = parsed.id;

  if (!message["op"].is<const char *>())
  {
    return rejection(parsed, ProtocolErrorCode::Malformed, "op must be a string");
  }
  const char *op = message["op"].as<const char *>();
  bool known = false;
  for (const OpName &entry : kOps)
  {
    if (std::strcmp(op, entry.name) == 0)
    {
      parsed.request.op = entry.op;
      known = true;
    }
  }
  if (!known)
  {
    return rejection(parsed, ProtocolErrorCode::UnknownOp, "unknown op");
  }

  const char *paramsError = readParams(message, parsed.request);
  if (paramsError)
  {
    return rejection(parsed, ProtocolErrorCode::InvalidParams, paramsError);
  }
  parsed.valid = true;
  return parsed;
}

bool dispatchDeviceRequest(const char *text, size_t length, DeviceOps &ops, std::string &reply)
{
  ParsedRequest parsed = parseDeviceRequest(text, length);
  if (!parsed.valid)
  {
    reply = formatErrorReply(parsed.hasId, parsed.id, parsed.code, parsed.message);
    return true;
  }

  JsonDocument doc;
  doc["id"] = parsed.id;
  JsonVariant result = doc["result"].to<JsonObject>();
  OpOutcome outcome = ops.handle(parsed.request, result);
  switch (outcome.kind)
  {
  case OpOutcome::Kind::Deferred:
    return false;
  case OpOutcome::Kind::Failed:
    reply = formatErrorReply(true, parsed.id, outcome.code, outcome.message);
    return true;
  case OpOutcome::Kind::Done:
    break;
  }
  reply.clear();
  serializeJson(doc, reply);
  return true;
}

std::string formatResultReply(uint32_t id, const std::string &resultJson)
{
  return "{\"id\":" + std::to_string(id) + ",\"result\":" + resultJson + "}";
}

std::string formatErrorReply(bool hasId, uint32_t id, ProtocolErrorCode code, const std::string &message)
{
  JsonDocument doc;
  if (hasId)
  {
    doc["id"] = id;
  }
  else
  {
    doc["id"] = nullptr;
  }
  doc["error"]["code"] = protocolErrorCodeName(code);
  doc["error"]["message"] = message;
  std::string text;
  serializeJson(doc, text);
  return text;
}

std::string formatReadReply(uint32_t id, const ReadResult &result)
{
  return result.ok ? formatResultReply(id, result.text) : formatErrorReply(true, id, result.code, result.text);
}

std::string updateChunkResult(uint32_t received)
{
  return "{\"received\":" + std::to_string(received) + "}";
}

ReadResult sensorNotFound(const char *device, uint8_t address)
{
  char message[64];
  std::snprintf(message, sizeof(message), "%s not found at address 0x%02x", device, address);
  return ReadResult::failure(ProtocolErrorCode::NotFound, message);
}

ReadResult ads1115Reading(int16_t raw, float voltage)
{
  if (!std::isfinite(voltage))
  {
    return ReadResult::failure(ProtocolErrorCode::DeviceError, "ADS1115 returned an invalid reading");
  }
  return ReadResult::success("{\"readings\":{\"raw\":" + std::to_string(raw) + ",\"voltage\":" + formatFixed(voltage, 4) +
                             "}}");
}

ReadResult bme280Reading(float temperatureC, float humidityPercent, float pressureHpa)
{
  if (!std::isfinite(temperatureC) || !std::isfinite(humidityPercent) || !std::isfinite(pressureHpa))
  {
    return ReadResult::failure(ProtocolErrorCode::DeviceError, "BME280 returned an invalid reading");
  }
  return ReadResult::success("{\"readings\":{\"temperature\":" + formatFixed(temperatureC, 2) +
                             ",\"humidity\":" + formatFixed(humidityPercent, 2) +
                             ",\"pressure\":" + formatFixed(pressureHpa, 2) + "}}");
}

ReadResult ds18b20Reading(const uint8_t (&rom)[8], float temperatureC)
{
  char address[17];
  formatDs18b20Address(rom, address);
  if (temperatureC == kDs18b20DisconnectedC)
  {
    return ReadResult::failure(ProtocolErrorCode::NotFound,
                               std::string("DS18B20 not connected at address ") + address);
  }
  if (!std::isfinite(temperatureC))
  {
    return ReadResult::failure(ProtocolErrorCode::DeviceError, "DS18B20 returned an invalid reading");
  }
  return ReadResult::success(std::string("{\"address\":\"") + address +
                             "\",\"temperature\":" + formatFixed(temperatureC, 2) + "}");
}

ReadResult ds18b20Addresses(const std::vector<Ds18b20Rom> &roms)
{
  std::string json = "{\"addresses\":[";
  for (size_t i = 0; i < roms.size(); ++i)
  {
    char address[17];
    formatDs18b20Address(roms[i].bytes, address);
    if (i > 0)
    {
      json += ",";
    }
    json += std::string("\"") + address + "\"";
  }
  json += "]}";
  return ReadResult::success(json);
}

std::string pca9685WriteResult(uint8_t address, uint8_t pin, uint8_t value)
{
  char json[64];
  std::snprintf(json, sizeof(json), "{\"address\":\"0x%02x\",\"pin\":%u,\"value\":%u}", address,
                static_cast<unsigned>(pin), static_cast<unsigned>(value));
  return json;
}

std::string pca9685FailsafeResult(uint8_t address, uint8_t pin, bool hold, uint8_t value)
{
  if (!hold)
  {
    return pca9685WriteResult(address, pin, value);
  }
  char json[64];
  std::snprintf(json, sizeof(json), "{\"address\":\"0x%02x\",\"pin\":%u,\"value\":null}", address,
                static_cast<unsigned>(pin));
  return json;
}

std::string outputsResetEvent(uint8_t address)
{
  char json[48];
  std::snprintf(json, sizeof(json), "{\"event\":\"outputsReset\",\"address\":\"0x%02x\"}", address);
  return json;
}
