#pragma once

#include <cstdint>
#include <string>

enum class OtaStartResult
{
  Started,
  AlreadyRunning,
  TaskFailed
};

/**
 * Starts a background task that downloads the firmware at `url`, checks it against `size` and `sha256`, flashes it
 * and restarts. Returns without waiting. Progress and the result go to Sproot as `updateProgress` and
 * `updateFinished` events.
 */
OtaStartResult startOTAUpdate(const std::string &url, uint32_t size, const char *sha256);
