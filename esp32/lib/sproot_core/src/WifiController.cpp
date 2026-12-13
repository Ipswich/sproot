#include "WifiController.h"

WifiController::WifiController(WifiTimings timings) : timings_(timings) {}

void WifiController::start(ServerMode mode, bool hasCredentials)
{
  mode_ = mode;
  hasCredentials_ = hasCredentials;
  state_ = WifiConnectState::Idle;
  immediateConnectRequested_ = false;
  lastCheckAt_ = 0;
  stateChangedAt_ = 0;
  mdnsRunning_ = false;
  mdnsAttemptAt_ = 0;
}

void WifiController::credentialsSaved()
{
  hasCredentials_ = true;
  immediateConnectRequested_ = true;
}

void WifiController::mdnsResult(uint32_t now, bool running)
{
  mdnsRunning_ = running;
  mdnsAttemptAt_ = now;
}

WifiAction WifiController::tick(uint32_t now, bool stationConnected)
{
  return mode_ == ServerMode::SoftAP ? tickSoftAP(now, stationConnected) : tickNormal(now, stationConnected);
}

WifiAction WifiController::tickSoftAP(uint32_t now, bool stationConnected)
{
  switch (state_)
  {
  case WifiConnectState::Idle:
  {
    bool immediate = immediateConnectRequested_;
    immediateConnectRequested_ = false;
    if (!immediate && now - lastCheckAt_ <= timings_.checkIntervalMs)
    {
      return WifiAction::None;
    }
    lastCheckAt_ = now;
    if (!hasCredentials_)
    {
      return WifiAction::None;
    }
    stateChangedAt_ = now;
    state_ = WifiConnectState::Connecting;
    return WifiAction::BeginConnect;
  }

  case WifiConnectState::Connecting:
    if (stationConnected)
    {
      stateChangedAt_ = now;
      state_ = WifiConnectState::ConnectedGrace;
    }
    else if (now - stateChangedAt_ > timings_.connectTimeoutMs)
    {
      stateChangedAt_ = now;
      lastCheckAt_ = now;
      state_ = WifiConnectState::Failed;
    }
    return WifiAction::None;

  case WifiConnectState::ConnectedGrace:
    if (now - stateChangedAt_ > timings_.connectedGraceMs)
    {
      mode_ = ServerMode::Normal;
      mdnsRunning_ = false;
      mdnsAttemptAt_ = now;
      return WifiAction::SwitchToNormal;
    }
    return WifiAction::None;

  case WifiConnectState::Failed:
    if (now - stateChangedAt_ > timings_.checkIntervalMs)
    {
      state_ = WifiConnectState::Idle;
    }
    return WifiAction::None;
  }
  return WifiAction::None;
}

WifiAction WifiController::tickNormal(uint32_t now, bool stationConnected)
{
  if (now - lastCheckAt_ > timings_.checkIntervalMs)
  {
    lastCheckAt_ = now;
    if (!stationConnected)
    {
      mode_ = ServerMode::SoftAP;
      state_ = WifiConnectState::Idle;
      return WifiAction::SwitchToSoftAP;
    }
  }

  if (!mdnsRunning_ && stationConnected && now - mdnsAttemptAt_ > timings_.mdnsRetryIntervalMs)
  {
    mdnsAttemptAt_ = now;
    return WifiAction::StartMdns;
  }
  return WifiAction::None;
}

const char *connectionStatusName(WifiConnectState state)
{
  switch (state)
  {
  case WifiConnectState::Idle:
    return "idle";
  case WifiConnectState::Connecting:
    return "connecting";
  case WifiConnectState::ConnectedGrace:
    return "connected";
  case WifiConnectState::Failed:
    return "failed";
  }
  return "failed";
}
