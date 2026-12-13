#include <unity.h>

#include <cstdint>

#include <WifiController.h>

void setUp() {}
void tearDown() {}

// ===== Single transitions =====

void test_soft_ap_without_credentials_never_connects()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  for (uint32_t now = 0; now <= 120000; now += 100)
  {
    TEST_ASSERT_TRUE(wifi.tick(now, false) == WifiAction::None);
  }
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
}

void test_soft_ap_with_credentials_waits_one_interval_before_first_attempt()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, true);
  TEST_ASSERT_TRUE(wifi.tick(10000, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(10001, false) == WifiAction::BeginConnect);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Connecting);
}

void test_saved_credentials_trigger_an_immediate_attempt()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  TEST_ASSERT_TRUE(wifi.tick(500, false) == WifiAction::None);
  wifi.credentialsSaved();
  TEST_ASSERT_TRUE(wifi.tick(600, false) == WifiAction::BeginConnect);
}

void test_immediate_request_is_used_once()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, true);
  wifi.tick(20000, false);
  wifi.tick(20100, false);
  wifi.credentialsSaved();
  TEST_ASSERT_TRUE(wifi.tick(20200, false) == WifiAction::None);
  wifi.tick(35201, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Failed);
  wifi.tick(45202, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
  TEST_ASSERT_TRUE(wifi.tick(45300, false) == WifiAction::BeginConnect);
  wifi.tick(60301, false);
  wifi.tick(70302, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
  TEST_ASSERT_TRUE(wifi.tick(70303, false) == WifiAction::BeginConnect);
}

void test_request_made_while_connecting_waits_until_idle()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  TEST_ASSERT_TRUE(wifi.tick(1000, false) == WifiAction::BeginConnect);
  wifi.credentialsSaved();
  TEST_ASSERT_TRUE(wifi.tick(1100, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Connecting);
}

void test_connection_enters_grace_then_switches_to_normal()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  wifi.tick(1000, false);
  TEST_ASSERT_TRUE(wifi.tick(4000, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::ConnectedGrace);
  TEST_ASSERT_TRUE(wifi.tick(7500, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(7501, true) == WifiAction::SwitchToNormal);
  TEST_ASSERT_TRUE(wifi.mode() == ServerMode::Normal);
}

void test_wifi_dropping_during_grace_still_switches_to_normal_then_back_to_soft_ap()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  wifi.tick(1000, false);
  TEST_ASSERT_TRUE(wifi.tick(4000, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::ConnectedGrace);

  // The station drops during the grace period. The controller does not look at the station until Normal mode.
  TEST_ASSERT_TRUE(wifi.tick(5000, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(7501, false) == WifiAction::SwitchToNormal);
  TEST_ASSERT_TRUE(wifi.mode() == ServerMode::Normal);
  wifi.mdnsResult(7501, false);

  // Normal mode checks the station one interval after the last check, which was the connect attempt at 1000.
  TEST_ASSERT_TRUE(wifi.tick(11000, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(11001, false) == WifiAction::SwitchToSoftAP);
  TEST_ASSERT_TRUE(wifi.mode() == ServerMode::SoftAP);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
}

void test_attempt_times_out_then_fails_then_returns_to_idle()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  wifi.tick(1000, false);
  wifi.tick(16000, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Connecting);
  wifi.tick(16001, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Failed);
  wifi.tick(26001, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Failed);
  wifi.tick(26002, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
}

void test_normal_mode_checks_only_once_per_interval()
{
  WifiController wifi;
  wifi.start(ServerMode::Normal, true);
  TEST_ASSERT_TRUE(wifi.tick(10000, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(10001, false) == WifiAction::SwitchToSoftAP);
}

void test_normal_mode_stays_while_connected()
{
  WifiController wifi;
  wifi.start(ServerMode::Normal, true);
  wifi.mdnsResult(0, true);
  for (uint32_t now = 0; now <= 120000; now += 100)
  {
    TEST_ASSERT_TRUE(wifi.tick(now, true) == WifiAction::None);
  }
  TEST_ASSERT_TRUE(wifi.mode() == ServerMode::Normal);
}

void test_losing_wifi_switches_to_soft_ap_in_idle()
{
  WifiController wifi;
  wifi.start(ServerMode::Normal, true);
  wifi.mdnsResult(0, true);
  TEST_ASSERT_TRUE(wifi.tick(10001, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(20002, false) == WifiAction::SwitchToSoftAP);
  TEST_ASSERT_TRUE(wifi.mode() == ServerMode::SoftAP);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Idle);
}

void test_timers_survive_millis_wraparound()
{
  const uint32_t nearWrap = UINT32_MAX - 2000;
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  TEST_ASSERT_TRUE(wifi.tick(nearWrap, false) == WifiAction::BeginConnect);
  wifi.tick(nearWrap + 1000, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Connecting);
  wifi.tick(nearWrap + 15001, false);
  TEST_ASSERT_TRUE(wifi.state() == WifiConnectState::Failed);
}

void test_failed_mdns_is_retried_each_interval_while_connected()
{
  WifiController wifi;
  wifi.start(ServerMode::Normal, true);
  wifi.mdnsResult(0, false);
  TEST_ASSERT_TRUE(wifi.tick(10000, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(10001, true) == WifiAction::StartMdns);
  wifi.mdnsResult(10050, false);
  TEST_ASSERT_TRUE(wifi.tick(20050, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(20051, true) == WifiAction::StartMdns);
}

void test_mdns_retries_stop_once_it_runs()
{
  WifiController wifi;
  wifi.start(ServerMode::Normal, true);
  wifi.mdnsResult(0, false);
  TEST_ASSERT_TRUE(wifi.tick(10001, true) == WifiAction::StartMdns);
  wifi.mdnsResult(10001, true);
  for (uint32_t now = 10001; now <= 120000; now += 100)
  {
    TEST_ASSERT_TRUE(wifi.tick(now, true) == WifiAction::None);
  }
}

void test_mdns_is_not_retried_while_wifi_is_down()
{
  WifiTimings timings;
  timings.mdnsRetryIntervalMs = 1000;
  WifiController wifi(timings);
  wifi.start(ServerMode::Normal, true);
  wifi.mdnsResult(0, false);
  TEST_ASSERT_TRUE(wifi.tick(1500, false) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(1600, true) == WifiAction::StartMdns);
}

void test_entering_normal_mode_waits_for_mdns_report()
{
  WifiController wifi;
  wifi.start(ServerMode::SoftAP, false);
  wifi.credentialsSaved();
  wifi.tick(1000, false);
  wifi.tick(2000, true);
  TEST_ASSERT_TRUE(wifi.tick(5501, true) == WifiAction::SwitchToNormal);
  wifi.mdnsResult(5501, false);
  TEST_ASSERT_TRUE(wifi.tick(15501, true) == WifiAction::None);
  TEST_ASSERT_TRUE(wifi.tick(15502, true) == WifiAction::StartMdns);
}

void test_connection_status_names()
{
  TEST_ASSERT_EQUAL_STRING("idle", connectionStatusName(WifiConnectState::Idle));
  TEST_ASSERT_EQUAL_STRING("connecting", connectionStatusName(WifiConnectState::Connecting));
  TEST_ASSERT_EQUAL_STRING("connected", connectionStatusName(WifiConnectState::ConnectedGrace));
  TEST_ASSERT_EQUAL_STRING("failed", connectionStatusName(WifiConnectState::Failed));
}

// ===== Scenarios =====

/**
 * Plays the part of the ESP32's Wi-Fi stack around a WifiController, ticking every 100 ms.
 * The station joins the access point `associateMs` after an attempt starts while the access point is up.
 * In Normal mode the station rejoins on its own when the access point returns (the ESP32's auto-reconnect);
 * switching to the hotspot turns the station off until the next BeginConnect.
 */
class Simulation
{
public:
  typedef bool (*AccessPointSchedule)(uint32_t now);

  Simulation(ServerMode startMode, AccessPointSchedule accessPointUp, uint32_t associateMs = 3000)
      : accessPointUp_(accessPointUp), associateMs_(associateMs)
  {
    stationConnected_ = startMode == ServerMode::Normal;
    stationTrying_ = startMode == ServerMode::Normal;
    wifi.start(startMode, true);
    if (startMode == ServerMode::Normal)
    {
      wifi.mdnsResult(now, true);
      mdnsAdvertised = true;
    }
  }

  /** Makes the next `count` attempts to start mDNS fail. */
  void failMdnsStarts(int count) { mdnsFailuresLeft_ = count; }

  void runUntil(uint32_t end)
  {
    while (now < end)
    {
      now += 100;
      updateStation();
      WifiAction action = wifi.tick(now, stationConnected_);
      switch (action)
      {
      case WifiAction::BeginConnect:
        beginConnectCount++;
        stationTrying_ = true;
        stationConnected_ = false;
        trySince_ = now;
        break;
      case WifiAction::SwitchToSoftAP:
        switchToSoftApCount++;
        stationTrying_ = false;
        stationConnected_ = false;
        mdnsAdvertised = false;
        break;
      case WifiAction::SwitchToNormal:
        switchToNormalCount++;
        lastSwitchToNormalAt = now;
        startMdns();
        break;
      case WifiAction::StartMdns:
        startMdnsCount++;
        startMdns();
        break;
      case WifiAction::None:
        break;
      }
    }
  }

  WifiController wifi;
  uint32_t now = 0;
  int beginConnectCount = 0;
  int switchToSoftApCount = 0;
  int switchToNormalCount = 0;
  uint32_t lastSwitchToNormalAt = 0;
  int startMdnsCount = 0;
  bool mdnsAdvertised = false;
  uint32_t mdnsAdvertisedAt = 0;

private:
  void startMdns()
  {
    bool ok = mdnsFailuresLeft_ == 0;
    if (!ok)
    {
      mdnsFailuresLeft_--;
    }
    else if (!mdnsAdvertised)
    {
      mdnsAdvertisedAt = now;
    }
    mdnsAdvertised = ok;
    wifi.mdnsResult(now, ok);
  }

  void updateStation()
  {
    bool up = accessPointUp_(now);
    if (!up)
    {
      stationConnected_ = false;
      accessPointUpSince_ = 0;
      accessPointWasUp_ = false;
      return;
    }
    if (!accessPointWasUp_)
    {
      accessPointWasUp_ = true;
      accessPointUpSince_ = now;
    }
    uint32_t readySince = trySince_ > accessPointUpSince_ ? trySince_ : accessPointUpSince_;
    if (stationTrying_ && !stationConnected_ && now - readySince >= associateMs_)
    {
      stationConnected_ = true;
    }
  }

  AccessPointSchedule accessPointUp_;
  uint32_t associateMs_;
  bool stationConnected_ = false;
  bool stationTrying_ = false;
  bool accessPointWasUp_ = false;
  uint32_t accessPointUpSince_ = 0;
  uint32_t trySince_ = 0;
  int mdnsFailuresLeft_ = 0;
};

static bool accessPointPowerCycledFor60s(uint32_t now)
{
  return now < 30000 || now >= 90000;
}

static bool accessPointBlipsFor3s(uint32_t now)
{
  return now < 31000 || now >= 34000;
}

static bool accessPointGoneAt30s(uint32_t now)
{
  return now < 30000;
}

static bool accessPointNeverUp(uint32_t)
{
  return false;
}

void test_access_point_power_cycle_returns_to_normal_mode()
{
  Simulation sim(ServerMode::Normal, accessPointPowerCycledFor60s);
  sim.runUntil(45000);
  TEST_ASSERT_TRUE(sim.wifi.mode() == ServerMode::SoftAP);
  TEST_ASSERT_EQUAL_INT(1, sim.switchToSoftApCount);

  sim.runUntil(180000);
  TEST_ASSERT_TRUE(sim.wifi.mode() == ServerMode::Normal);
  TEST_ASSERT_EQUAL_INT(1, sim.switchToNormalCount);
  // One retry cycle (15 s timeout + 10 s wait) plus joining (3 s) and the grace period (3.5 s).
  TEST_ASSERT_GREATER_THAN_UINT32(90000, sim.lastSwitchToNormalAt);
  TEST_ASSERT_LESS_THAN_UINT32(90000 + 32000, sim.lastSwitchToNormalAt);
}

void test_mdns_failing_after_power_cycle_is_retried_until_advertised()
{
  Simulation sim(ServerMode::Normal, accessPointPowerCycledFor60s);
  sim.failMdnsStarts(2);
  sim.runUntil(180000);
  TEST_ASSERT_TRUE(sim.wifi.mode() == ServerMode::Normal);
  TEST_ASSERT_TRUE(sim.mdnsAdvertised);
  TEST_ASSERT_EQUAL_INT(2, sim.startMdnsCount);
  // Two failed starts: the one on entering Normal mode and the first retry, then success one interval later.
  TEST_ASSERT_UINT32_WITHIN(200, sim.lastSwitchToNormalAt + 20000, sim.mdnsAdvertisedAt);
}

void test_brief_drop_between_checks_stays_in_normal_mode()
{
  Simulation sim(ServerMode::Normal, accessPointBlipsFor3s);
  sim.runUntil(120000);
  TEST_ASSERT_TRUE(sim.wifi.mode() == ServerMode::Normal);
  TEST_ASSERT_EQUAL_INT(0, sim.switchToSoftApCount);
}

void test_missing_access_point_is_retried_about_every_25_seconds()
{
  Simulation sim(ServerMode::Normal, accessPointGoneAt30s);
  sim.runUntil(330000);
  TEST_ASSERT_TRUE(sim.wifi.mode() == ServerMode::SoftAP);
  TEST_ASSERT_INT_WITHIN(1, 12, sim.beginConnectCount);
}

void test_saved_network_that_never_appears_reports_failed_then_retries()
{
  Simulation sim(ServerMode::SoftAP, accessPointNeverUp);
  sim.wifi.credentialsSaved();
  sim.runUntil(200);
  TEST_ASSERT_TRUE(sim.wifi.state() == WifiConnectState::Connecting);
  sim.runUntil(16000);
  TEST_ASSERT_EQUAL_STRING("failed", connectionStatusName(sim.wifi.state()));
  sim.runUntil(27000);
  TEST_ASSERT_EQUAL_INT(2, sim.beginConnectCount);
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_soft_ap_without_credentials_never_connects);
  RUN_TEST(test_soft_ap_with_credentials_waits_one_interval_before_first_attempt);
  RUN_TEST(test_saved_credentials_trigger_an_immediate_attempt);
  RUN_TEST(test_immediate_request_is_used_once);
  RUN_TEST(test_request_made_while_connecting_waits_until_idle);
  RUN_TEST(test_connection_enters_grace_then_switches_to_normal);
  RUN_TEST(test_wifi_dropping_during_grace_still_switches_to_normal_then_back_to_soft_ap);
  RUN_TEST(test_attempt_times_out_then_fails_then_returns_to_idle);
  RUN_TEST(test_normal_mode_checks_only_once_per_interval);
  RUN_TEST(test_normal_mode_stays_while_connected);
  RUN_TEST(test_losing_wifi_switches_to_soft_ap_in_idle);
  RUN_TEST(test_timers_survive_millis_wraparound);
  RUN_TEST(test_failed_mdns_is_retried_each_interval_while_connected);
  RUN_TEST(test_mdns_retries_stop_once_it_runs);
  RUN_TEST(test_mdns_is_not_retried_while_wifi_is_down);
  RUN_TEST(test_entering_normal_mode_waits_for_mdns_report);
  RUN_TEST(test_connection_status_names);
  RUN_TEST(test_access_point_power_cycle_returns_to_normal_mode);
  RUN_TEST(test_mdns_failing_after_power_cycle_is_retried_until_advertised);
  RUN_TEST(test_brief_drop_between_checks_stays_in_normal_mode);
  RUN_TEST(test_missing_access_point_is_retried_about_every_25_seconds);
  RUN_TEST(test_saved_network_that_never_appears_reports_failed_then_retries);
  return UNITY_END();
}
