#include "SerialCommand.h"

#include <cctype>
#include <cstring>

#include <ArduinoJson.h>

namespace
{
  SerialCommand rejection(SerialCommand command, ProtocolErrorCode code, const char *message)
  {
    command.valid = false;
    command.code = code;
    command.message = message;
    return command;
  }

  bool hexValue(char c, uint8_t &value)
  {
    if (c >= '0' && c <= '9')
    {
      value = static_cast<uint8_t>(c - '0');
    }
    else if (c >= 'a' && c <= 'f')
    {
      value = static_cast<uint8_t>(c - 'a' + 10);
    }
    else if (c >= 'A' && c <= 'F')
    {
      value = static_cast<uint8_t>(c - 'A' + 10);
    }
    else
    {
      return false;
    }
    return true;
  }

  bool parseKey(const char *hex, uint8_t (&key)[32])
  {
    if (std::strlen(hex) != 64)
    {
      return false;
    }
    for (size_t i = 0; i < 32; ++i)
    {
      uint8_t high = 0, low = 0;
      if (!hexValue(hex[2 * i], high) || !hexValue(hex[2 * i + 1], low))
      {
        return false;
      }
      key[i] = static_cast<uint8_t>(high << 4 | low);
    }
    return true;
  }

  bool readString(JsonObjectConst message, const char *name, std::string &out)
  {
    if (!message[name].is<const char *>())
    {
      return false;
    }
    out = message[name].as<const char *>();
    return true;
  }

  /** Returns null when the params are valid, otherwise the invalid_params message. */
  const char *readProvision(JsonObjectConst message, ProvisionSettings &settings)
  {
    bool hasSsid = !message["ssid"].isUnbound();
    bool hasPass = !message["pass"].isUnbound();
    settings.keepWifi = !hasSsid && !hasPass;
    if (!settings.keepWifi)
    {
      if (!hasSsid || !hasPass)
      {
        return "ssid and pass must be sent together";
      }
      if (!readString(message, "ssid", settings.ssid) || settings.ssid.empty() || settings.ssid.size() > 32)
      {
        return "ssid must be 1 to 32 bytes";
      }
      if (!readString(message, "pass", settings.pass) ||
          (!settings.pass.empty() && (settings.pass.size() < 8 || settings.pass.size() > 63)))
      {
        return "pass must be empty or 8 to 63 bytes";
      }
    }
    if (!message["key"].is<const char *>() || !parseKey(message["key"].as<const char *>(), settings.key))
    {
      return "key must be 64 hex characters";
    }
    if (!readString(message, "apPassword", settings.apPassword) || settings.apPassword.size() < 8 ||
        settings.apPassword.size() > 63)
    {
      return "apPassword must be 8 to 63 bytes";
    }
    return nullptr;
  }
}

SerialCommand parseSerialCommand(const char *line, size_t length)
{
  SerialCommand command;
  if (length > 0 && line[length - 1] == '\n')
  {
    --length;
    if (length > 0 && line[length - 1] == '\r')
    {
      --length;
    }
  }
  size_t prefixLength = std::strlen(kSerialLinePrefix);
  if (length < prefixLength || std::strncmp(line, kSerialLinePrefix, prefixLength) != 0)
  {
    return rejection(command, ProtocolErrorCode::Malformed, "a serial message must start with \"@sproot \"");
  }
  if (length > kSerialMaxLineBytes)
  {
    return rejection(command, ProtocolErrorCode::Malformed, "a serial message must be at most 512 bytes");
  }

  JsonDocument doc;
  if (length == prefixLength || deserializeJson(doc, line + prefixLength, length - prefixLength))
  {
    return rejection(command, ProtocolErrorCode::Malformed, "not valid JSON");
  }
  if (!doc.is<JsonObjectConst>())
  {
    return rejection(command, ProtocolErrorCode::Malformed, "not a JSON object");
  }
  JsonObjectConst message = doc.as<JsonObjectConst>();

  if (!message["id"].is<uint32_t>())
  {
    return rejection(command, ProtocolErrorCode::Malformed, "id must be an integer from 0 to 4294967295");
  }
  command.hasId = true;
  command.id = message["id"].as<uint32_t>();

  if (!message["v"].is<long>() || message["v"].as<long>() < 0)
  {
    return rejection(command, ProtocolErrorCode::Malformed, "v must be an integer");
  }
  if (message["v"].as<long>() != kProtocolVersion)
  {
    return rejection(command, ProtocolErrorCode::UnsupportedVersion, "v must be 1");
  }

  if (!message["op"].is<const char *>())
  {
    return rejection(command, ProtocolErrorCode::Malformed, "op must be a string");
  }
  const char *op = message["op"].as<const char *>();
  if (std::strcmp(op, "identify") == 0)
  {
    command.name = SerialCommandName::Identify;
  }
  else if (std::strcmp(op, "provision") == 0)
  {
    command.name = SerialCommandName::Provision;
    const char *error = readProvision(message, command.provision);
    if (error)
    {
      return rejection(command, ProtocolErrorCode::InvalidParams, error);
    }
  }
  else if (std::strcmp(op, "reset") == 0)
  {
    command.name = SerialCommandName::Reset;
  }
  else
  {
    return rejection(command, ProtocolErrorCode::UnknownOp, "unknown command");
  }

  command.valid = true;
  return command;
}

std::string formatSerialResult(uint32_t id, const std::string &resultJson)
{
  return std::string(kSerialLinePrefix) + "{\"v\":" + std::to_string(kProtocolVersion) +
         ",\"id\":" + std::to_string(id) + ",\"result\":" + resultJson + "}";
}

std::string formatSerialError(bool hasId, uint32_t id, ProtocolErrorCode code, const std::string &message)
{
  JsonDocument doc;
  doc["v"] = kProtocolVersion;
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
  std::string json;
  serializeJson(doc, json);
  return kSerialLinePrefix + json;
}

std::string identifyResult(const char *hostName, const char *version, const char *ssid)
{
  JsonDocument doc;
  doc["hostName"] = hostName;
  doc["version"] = version;
  doc["protocol"] = kProtocolVersion;
  doc["ssid"] = ssid;
  std::string text;
  serializeJson(doc, text);
  return text;
}

SerialLineReader::Result SerialLineReader::add(char c)
{
  if (complete_)
  {
    line_.clear();
    complete_ = false;
  }
  if (c == '\n')
  {
    if (overflowed_)
    {
      overflowed_ = false;
      line_.clear();
      return Result::TooLong;
    }
    if (!line_.empty() && line_.back() == '\r')
    {
      line_.pop_back();
    }
    complete_ = true;
    return Result::Line;
  }
  if (overflowed_)
  {
    return Result::Pending;
  }
  // One byte over the limit leaves room for the '\r' of a CRLF line ending.
  if (line_.size() > kSerialMaxLineBytes)
  {
    overflowed_ = true;
    line_.clear();
    return Result::Pending;
  }
  line_.push_back(c);
  return Result::Pending;
}
