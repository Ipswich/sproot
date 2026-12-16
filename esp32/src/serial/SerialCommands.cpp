#include "SerialCommands.h"

#include <Arduino.h>

#include <SerialCommand.h>

#include "Version.h"
#include "device/DeviceSettings.h"
#include "utils/DeviceIdentity.h"

namespace
{
  const uint32_t kRestartDelayMs = 500;

  SerialLineReader reader;

  void reply(const std::string &line)
  {
    Serial.println(line.c_str());
    Serial.flush();
  }

  void restartSoon(const char *why)
  {
    Serial.printf("%s; restarting\n", why);
    Serial.flush();
    delay(kRestartDelayMs);
    ESP.restart();
  }

  void handleLine(const std::string &line)
  {
    if (line.compare(0, strlen(kSerialLinePrefix), kSerialLinePrefix) != 0)
    {
      return;
    }
    SerialCommand command = parseSerialCommand(line.data(), line.size());
    if (!command.valid)
    {
      reply(formatSerialError(command.hasId, command.id, command.code, command.message));
      return;
    }

    switch (command.name)
    {
    case SerialCommandName::Identify:
      reply(formatSerialResult(
          command.id, identifyResult(getDeviceHostname().c_str(), VERSION, DeviceSettings::wifiSsid().c_str())));
      return;
    case SerialCommandName::Provision:
      if (command.provision.keepWifi && DeviceSettings::wifiSsid().length() == 0)
      {
        reply(formatSerialError(true, command.id, ProtocolErrorCode::InvalidParams,
                                "no Wi-Fi details are saved, so ssid and pass are required"));
        return;
      }
      if (!DeviceSettings::saveProvision(command.provision))
      {
        reply(formatSerialError(true, command.id, ProtocolErrorCode::DeviceError, "failed to save the settings"));
        return;
      }
      reply(formatSerialResult(command.id, "{}"));
      restartSoon("Provisioned");
      return;
    case SerialCommandName::Reset:
      DeviceSettings::clear();
      reply(formatSerialResult(command.id, "{}"));
      restartSoon("Settings cleared");
      return;
    }
  }
}

void handleSerialCommands()
{
  while (Serial.available() > 0)
  {
    switch (reader.add(static_cast<char>(Serial.read())))
    {
    case SerialLineReader::Result::Line:
      handleLine(reader.line());
      break;
    case SerialLineReader::Result::TooLong:
      reply(formatSerialError(false, 0, ProtocolErrorCode::Malformed, "a serial message must be at most 512 bytes"));
      break;
    case SerialLineReader::Result::Pending:
      break;
    }
  }
}
