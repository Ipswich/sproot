#pragma once

#include <Arduino.h>

enum class OtaStartResult
{
  Started,
  AlreadyRunning,
  TaskFailed
};

/**
 * Starts a background task that fetches the firmware manifest from `host`, checks it, then downloads and flashes
 * the firmware. Returns without waiting for any of it. The device restarts after a successful update; progress and
 * failures are reported by getOTAUpdateResult() and getOTAUpdateResultMessage().
 */
OtaStartResult startOTAUpdate(const String &host);

/** 0: idle, 1: in progress, 2: succeeded (the device is about to restart), -1: failed. */
int getOTAUpdateResult();

String getOTAUpdateResultMessage();
