#pragma once

#include <Arduino.h>

struct Manifest
{
  String version;
  String sha256;
  String path;
};

/** Fetches the server's firmware manifest. Returns false when the request or the JSON fails; missing fields are left empty. */
bool fetchManifest(const String &manifestUrl, Manifest &manifest);

enum class OtaStartResult
{
  Started,
  AlreadyRunning,
  TaskFailed
};

/**
 * Starts downloading and flashing the firmware in a background task and returns without waiting for it.
 * The device restarts after a successful update; progress is reported by getOTAUpdateResult().
 */
OtaStartResult startOTAUpdate(const String &firmwareUrl, const String &expectedSha);

/** 0: idle, 1: in progress, 2: succeeded (the device is about to restart), -1: failed. */
int getOTAUpdateResult();

String getOTAUpdateResultMessage();
