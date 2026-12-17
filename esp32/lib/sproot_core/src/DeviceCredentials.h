#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

constexpr size_t kDeviceKeyBytes = 32;
constexpr size_t kMaxHotspotPasswordBytes = 63;

/**
 * The device key and hotspot password as one record, so a single NVS write stores both or neither: a device never
 * holds a new key with an old password.
 */
std::vector<uint8_t> encodeDeviceCredentials(const uint8_t (&key)[kDeviceKeyBytes], const std::string &apPassword);

/** Reads a record encodeDeviceCredentials() wrote. Returns false, leaving the outputs unchanged, for any other data. */
bool decodeDeviceCredentials(const uint8_t *data, size_t length, uint8_t (&key)[kDeviceKeyBytes],
                             std::string &apPassword);
