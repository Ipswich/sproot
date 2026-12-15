#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

/**
 * Decodes padded standard base64 into `out`. Returns false, leaving `out` unspecified, for a length that is not a
 * multiple of 4, a character outside the alphabet, or padding anywhere but the last two characters.
 */
bool decodeBase64(const char *text, size_t length, std::vector<uint8_t> &out);
