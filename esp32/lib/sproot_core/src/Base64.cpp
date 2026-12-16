#include "Base64.h"

namespace
{
  int sextet(char c)
  {
    if (c >= 'A' && c <= 'Z')
    {
      return c - 'A';
    }
    if (c >= 'a' && c <= 'z')
    {
      return c - 'a' + 26;
    }
    if (c >= '0' && c <= '9')
    {
      return c - '0' + 52;
    }
    if (c == '+')
    {
      return 62;
    }
    if (c == '/')
    {
      return 63;
    }
    return -1;
  }
}

bool decodeBase64(const char *text, size_t length, std::vector<uint8_t> &out)
{
  out.clear();
  if (!text || length % 4 != 0)
  {
    return false;
  }
  size_t padding = 0;
  if (length > 0 && text[length - 1] == '=')
  {
    padding = length > 1 && text[length - 2] == '=' ? 2 : 1;
  }
  out.reserve(length / 4 * 3);
  for (size_t i = 0; i < length; i += 4)
  {
    bool last = i + 4 == length;
    int values[4];
    for (size_t j = 0; j < 4; ++j)
    {
      bool isPadding = last && j >= 4 - padding;
      values[j] = isPadding ? 0 : sextet(text[i + j]);
      if (values[j] < 0)
      {
        return false;
      }
    }
    uint32_t group = (static_cast<uint32_t>(values[0]) << 18) | (static_cast<uint32_t>(values[1]) << 12) |
                     (static_cast<uint32_t>(values[2]) << 6) | static_cast<uint32_t>(values[3]);
    out.push_back(static_cast<uint8_t>(group >> 16));
    if (!last || padding < 2)
    {
      out.push_back(static_cast<uint8_t>(group >> 8));
    }
    if (!last || padding < 1)
    {
      out.push_back(static_cast<uint8_t>(group));
    }
  }
  return true;
}
