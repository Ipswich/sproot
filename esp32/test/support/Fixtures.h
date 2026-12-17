#pragma once

#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include <ArduinoJson.h>

/** Reads a file from common/fixtures/esp32/, shared with the server and common tests. */
inline std::string readFixture(const char *name)
{
  std::ifstream file(std::string(SPROOT_PROTOCOL_FIXTURES_DIR) + "/" + name);
  std::stringstream contents;
  contents << file.rdbuf();
  return contents.str();
}

inline std::vector<uint8_t> fromHex(const char *hex)
{
  std::vector<uint8_t> out(std::string(hex).size() / 2);
  for (size_t i = 0; i < out.size(); i++)
  {
    unsigned value = 0;
    std::sscanf(hex + 2 * i, "%2x", &value);
    out[i] = static_cast<uint8_t>(value);
  }
  return out;
}

/** A fixture case's message as text: `text` as given, or `message` serialized. */
inline std::string caseText(JsonObjectConst testCase)
{
  if (testCase["text"].is<const char *>())
  {
    return testCase["text"].as<const char *>();
  }
  std::string text;
  serializeJson(testCase["message"], text);
  return text;
}
