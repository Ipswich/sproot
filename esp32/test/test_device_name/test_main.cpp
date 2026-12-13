#include <unity.h>

#include <cstdint>

#include <DeviceName.h>

void setUp() {}
void tearDown() {}

// ESP.getEfuseMac() packs the MAC address 24:6F:28:AB:CD:EF into a uint64 with the first byte lowest.
static const uint64_t kChipId = 0x0000EFCDAB286F24ULL;

void test_suffix_is_the_last_two_mac_bytes()
{
  TEST_ASSERT_EQUAL_HEX16(0xEFCD, deviceIdSuffix(kChipId));
}

void test_hostname()
{
  char hostname[18];
  formatDeviceHostname(kChipId, hostname);
  TEST_ASSERT_EQUAL_STRING("sproot-esp32-EFCD", hostname);
}

void test_hostname_pads_with_zeros()
{
  char hostname[18];
  formatDeviceHostname(0x0000000AFFFFFFFFULL, hostname);
  TEST_ASSERT_EQUAL_STRING("sproot-esp32-000A", hostname);
}

void test_hostname_ignores_bits_above_47()
{
  char hostname[18];
  formatDeviceHostname(0xFFFF123400000000ULL, hostname);
  TEST_ASSERT_EQUAL_STRING("sproot-esp32-1234", hostname);
}

void test_hotspot_ssid_uses_the_hostname_suffix()
{
  char ssid[18];
  formatHotspotSsid(kChipId, ssid);
  TEST_ASSERT_EQUAL_STRING("Sproot-esp32-EFCD", ssid);
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_suffix_is_the_last_two_mac_bytes);
  RUN_TEST(test_hostname);
  RUN_TEST(test_hostname_pads_with_zeros);
  RUN_TEST(test_hostname_ignores_bits_above_47);
  RUN_TEST(test_hotspot_ssid_uses_the_hostname_suffix);
  return UNITY_END();
}
