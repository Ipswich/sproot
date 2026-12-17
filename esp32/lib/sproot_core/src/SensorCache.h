#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "DeviceProtocol.h"

/** A request whose reply waits for a sensor's first reading. `session` tells replies to old sessions apart. */
struct WaitingReply
{
  uint32_t session;
  uint32_t id;
};

/**
 * The latest result of each sensor read that Sproot has asked for. A background task reads every sensor asked
 * for within `keepMs` and stores the results; ops answer from here. A request for a sensor with no recent result
 * waits for the next read. Not thread-safe; the caller serializes access.
 */
class SensorCache
{
public:
  enum class Lookup
  {
    /** `result` holds the latest result. */
    Ready,
    /** The request waits for the next read. */
    Waiting,
    /** Too many sensors or waiting requests; the request is not recorded. */
    Full
  };

  SensorCache(size_t maxEntries, size_t maxWaitingPerEntry, uint32_t keepMs, uint32_t maxAgeMs)
      : maxEntries_(maxEntries), maxWaiting_(maxWaitingPerEntry), keepMs_(keepMs), maxAgeMs_(maxAgeMs)
  {
  }

  /** True for the ops answered from the cache. */
  static bool isCachedOp(DeviceOp op);

  Lookup lookup(const DeviceRequest &request, uint32_t session, uint32_t now, ReadResult &result);

  /** Drops sensors not asked for within `keepMs` and returns the reads to make, in the order first asked for. */
  std::vector<DeviceRequest> due(uint32_t now);

  /** Stores a read's result and returns the requests that were waiting for it. */
  std::vector<WaitingReply> store(const DeviceRequest &read, const ReadResult &result, uint32_t now);

  /** Forgets waiting requests, for when their session ends. */
  void clearWaiting();

  size_t size() const { return entries_.size(); }

private:
  struct Entry
  {
    std::string key;
    DeviceRequest read;
    bool hasResult = false;
    ReadResult result;
    uint32_t readAt = 0;
    uint32_t askedAt = 0;
    std::vector<WaitingReply> waiting;
  };

  static std::string keyFor(const DeviceRequest &request);
  Entry *find(const std::string &key);

  size_t maxEntries_;
  size_t maxWaiting_;
  uint32_t keepMs_;
  uint32_t maxAgeMs_;
  std::vector<Entry> entries_;
};
