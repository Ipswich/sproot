#pragma once

#include <ESPAsyncWebServer.h>

#include <string>
#include <vector>

#include <DeviceProtocol.h>

/**
 * Sproot's encrypted connection at `ws://<device>/api/ws`: one Noise session at a time, with requests answered
 * through DeviceProtocol. Sensor ops answer from the readings the sensor task caches.
 */
namespace DeviceSocket
{
  /** Registers `/api/ws` on `server`, which owns the handler and deletes it on reset(). */
  void begin(AsyncWebServer &server);

  /** Closes every session, before the server stops or resets. */
  void stop();

  /** Closes sessions with no message within the session timeout. Call from loop(). */
  void tick();

  /** Queues an event for the current session. Events are dropped when no session can take them. */
  void sendEvent(const std::string &json);

  /** Queues a deferred reply for `session`, dropped if that session has closed. */
  void sendReply(uint32_t session, const std::string &json);

  /** Waits until every queued reply and event has been sent or dropped, or until `timeoutMs` passes. */
  void flush(uint32_t timeoutMs);

  /** The sensor reads Sproot has asked for recently, for the sensor task. */
  std::vector<DeviceRequest> dueSensorReads();

  /** Stores a read's result and queues replies to the requests waiting for it. */
  void storeSensorRead(const DeviceRequest &read, const ReadResult &result);
}
