#include "I2cAddress.h"

#include <cctype>
#include <cstdlib>

uint8_t parseI2CHexAddress(const char *text, uint8_t min, uint8_t max)
{
  if (!text)
  {
    return 0;
  }

  const char *digits = text;
  if (digits[0] == '0' && (digits[1] == 'x' || digits[1] == 'X'))
  {
    digits += 2;
  }
  if (*digits == '\0')
  {
    return 0;
  }
  for (const char *c = digits; *c; ++c)
  {
    if (!std::isxdigit(static_cast<unsigned char>(*c)))
    {
      return 0;
    }
  }

  unsigned long address = std::strtoul(digits, nullptr, 16);
  if (address < min || address > max)
  {
    return 0;
  }
  return static_cast<uint8_t>(address);
}
