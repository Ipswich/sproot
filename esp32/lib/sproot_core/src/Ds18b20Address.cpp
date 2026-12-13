#include "Ds18b20Address.h"

#include <cctype>
#include <cstdio>
#include <cstring>

namespace
{
  bool isHexOfLength(const char *text, size_t length)
  {
    if (!text || std::strlen(text) != length)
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

  uint8_t hexValue(char c)
  {
    if (c >= '0' && c <= '9')
    {
      return c - '0';
    }
    return static_cast<uint8_t>(std::tolower(static_cast<unsigned char>(c)) - 'a' + 10);
  }
}

bool isValidDs18b20Address(const char *text)
{
  return isHexOfLength(text, 16) && text[0] == '2' && text[1] == '8';
}

bool parseDs18b20Address(const char *text, uint8_t (&address)[8])
{
  if (!isHexOfLength(text, 16))
  {
    return false;
  }
  for (int i = 0; i < 8; ++i)
  {
    address[i] = static_cast<uint8_t>((hexValue(text[i * 2]) << 4) | hexValue(text[i * 2 + 1]));
  }
  return true;
}

void formatDs18b20Address(const uint8_t (&address)[8], char (&text)[17])
{
  for (int i = 0; i < 8; ++i)
  {
    std::snprintf(text + i * 2, 3, "%02x", address[i]);
  }
}
