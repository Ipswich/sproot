#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

/** An open connection, as admission sees it. */
struct OpenConnection
{
  uint32_t clientId;
  /** The peer's IPv4 address. */
  uint32_t remoteIp;
  bool confirmed;
};

struct AdmissionPlan
{
  bool admit = false;
  /** Connections to close before the new one is added. */
  std::vector<uint32_t> close;
};

/**
 * Decides whether a new connection from `remoteIp` gets a slot, given `open` in the order the connections opened.
 * A peer keeps at most one unconfirmed connection, so its newer attempt closes its older one. When every slot is
 * still taken, the oldest unconfirmed connection makes room. A confirmed session is never closed, and the new
 * connection is refused only when no unconfirmed connection is left to close.
 */
AdmissionPlan planAdmission(const std::vector<OpenConnection> &open, uint32_t remoteIp, size_t maxConnections);
