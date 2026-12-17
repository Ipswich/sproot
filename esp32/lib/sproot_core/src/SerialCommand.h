#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

#include "DeviceProtocol.h"

/** Matches SERIAL_LINE_PREFIX and SERIAL_MAX_LINE_BYTES in common/src/esp32. */
constexpr char kSerialLinePrefix[] = "@sproot ";
constexpr size_t kSerialMaxLineBytes = 512;

enum class SerialCommandName
{
  Identify,
  Provision,
  Reset
};

/** The settings `provision` stores. */
struct ProvisionSettings
{
  /** True when the command sent no `ssid` and `pass`, so the device keeps its saved Wi-Fi details. */
  bool keepWifi = false;
  std::string ssid;
  std::string pass;
  uint8_t key[32] = {};
  std::string apPassword;
};

struct SerialCommand
{
  bool valid = false;
  bool hasId = false;
  uint32_t id = 0;
  ProtocolErrorCode code = ProtocolErrorCode::Malformed;
  const char *message = "";
  SerialCommandName name = SerialCommandName::Identify;
  ProvisionSettings provision;
};

/**
 * Parses one serial line with the same rules as parseSerialCommand in common/src/esp32/ProtocolValidation.ts. One
 * trailing "\n" or "\r\n" is ignored.
 */
SerialCommand parseSerialCommand(const char *line, size_t length);

/** `@sproot {"v":1,"id":..,"result":<resultJson>}` without a line ending. */
std::string formatSerialResult(uint32_t id, const std::string &resultJson);

/** `@sproot {"v":1,"id":<id or null>,"error":{"code":..,"message":..}}` without a line ending. */
std::string formatSerialError(bool hasId, uint32_t id, ProtocolErrorCode code, const std::string &message);

/** The `identify` result object. `ssid` is the saved Wi-Fi network name, or empty when none is saved. */
std::string identifyResult(const char *hostName, const char *version, const char *ssid);

/**
 * Collects serial input into lines. Lines over kSerialMaxLineBytes are still delimited, so the next line starts
 * cleanly, and are reported as too long.
 */
class SerialLineReader
{
public:
  enum class Result
  {
    Pending,
    Line,
    TooLong
  };

  /** Adds one byte. Returns Line with the line in `line()` when `c` ends a line. */
  Result add(char c);
  const std::string &line() const { return line_; }

private:
  std::string line_;
  bool overflowed_ = false;
  bool complete_ = false;
};
