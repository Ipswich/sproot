#pragma once

#include <cstdint>

enum class ServerMode
{
  Normal,
  SoftAP
};

enum class WifiConnectState
{
  Idle,
  Connecting,
  ConnectedGrace,
  Failed
};

enum class WifiAction
{
  None,
  BeginConnect,
  SwitchToNormal,
  SwitchToSoftAP,
  StartMdns
};

struct WifiTimings
{
  uint32_t checkIntervalMs = 10000;
  uint32_t connectTimeoutMs = 15000;
  uint32_t connectedGraceMs = 3500;
  uint32_t mdnsRetryIntervalMs = 10000;
};

/**
 * Decides when the device switches between its Wi-Fi network (Normal) and its setup hotspot (SoftAP),
 * and when to retry the saved network. It performs no Wi-Fi calls itself: `tick` returns the action
 * for the caller to carry out.
 *
 * Times are `millis()` values. Differences are taken as unsigned 32-bit values, so they stay correct
 * when `millis()` wraps after about 49 days.
 */
class WifiController
{
public:
  explicit WifiController(WifiTimings timings = WifiTimings());

  void start(ServerMode mode, bool hasCredentials);

  /** Records newly saved credentials and asks for a connection attempt on the next idle tick. */
  void credentialsSaved();

  /**
   * Records whether mDNS is advertising the device after the caller started it, on entering Normal mode or after a
   * StartMdns action. While it is not, `tick` returns StartMdns once per retry interval as long as Wi-Fi is connected.
   */
  void mdnsResult(uint32_t now, bool running);

  WifiAction tick(uint32_t now, bool stationConnected);

  ServerMode mode() const { return mode_; }
  WifiConnectState state() const { return state_; }

private:
  WifiAction tickSoftAP(uint32_t now, bool stationConnected);
  WifiAction tickNormal(uint32_t now, bool stationConnected);

  WifiTimings timings_;
  ServerMode mode_ = ServerMode::SoftAP;
  WifiConnectState state_ = WifiConnectState::Idle;
  bool hasCredentials_ = false;
  bool mdnsRunning_ = false;
  uint32_t mdnsAttemptAt_ = 0;
  volatile bool immediateConnectRequested_ = false;
  uint32_t lastCheckAt_ = 0;
  uint32_t stateChangedAt_ = 0;
};

/** The value reported by the hotspot's /connection-status endpoint for each state. */
const char *connectionStatusName(WifiConnectState state);
