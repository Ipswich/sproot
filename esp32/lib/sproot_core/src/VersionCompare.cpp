#include "VersionCompare.h"

#include <cctype>
#include <cstdlib>

namespace
{
  struct SemVer
  {
    long major = 0;
    long minor = 0;
    long patch = 0;
  };

  const char *parsePart(const char *text, long &out)
  {
    char *end;
    long value = std::strtol(text, &end, 10);
    if (end != text)
    {
      out = value;
    }
    return *end == '.' ? end + 1 : end;
  }

  SemVer parseVersion(const char *text)
  {
    SemVer version;
    while (*text && std::isspace(static_cast<unsigned char>(*text)))
    {
      ++text;
    }
    if (*text == 'v' || *text == 'V')
    {
      ++text;
    }
    text = parsePart(text, version.major);
    text = parsePart(text, version.minor);
    parsePart(text, version.patch);
    return version;
  }
}

bool isNewerVersion(const char *latest, const char *current)
{
  if (!latest || !current)
  {
    return false;
  }

  SemVer l = parseVersion(latest);
  SemVer c = parseVersion(current);

  if (l.major != c.major)
  {
    return l.major > c.major;
  }
  if (l.minor != c.minor)
  {
    return l.minor > c.minor;
  }
  return l.patch > c.patch;
}
