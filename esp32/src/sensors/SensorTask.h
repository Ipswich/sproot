#pragma once

/** Starts the background task that reads every sensor Sproot has asked for and caches the results. */
void startSensorTask();

/** Wakes the sensor task early, when a request waits for a sensor's first reading. */
void notifySensorTask();
