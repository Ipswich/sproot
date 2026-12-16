#pragma once

#include <cstdint>

#include <DeviceProtocol.h>

/** Starts the task that carries out firmware update ops. Call once, before the first session. */
void startUpdateTask();

/**
 * Hands an `updateBegin`, `updateChunk` or `updateEnd` request from `session` to the update task, which writes to
 * flash and queues the reply. Returns false when the task's queue is full.
 */
bool queueUpdateRequest(const DeviceRequest &request, uint32_t session);
