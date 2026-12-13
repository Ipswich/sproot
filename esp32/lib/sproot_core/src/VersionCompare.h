#pragma once

/**
 * Returns true when `latest` is a higher semantic version than `current`.
 * Accepts an optional leading "v" and missing minor or patch parts, which count as 0.
 */
bool isNewerVersion(const char *latest, const char *current);
