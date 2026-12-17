#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include <DeviceCredentials.h>

void setUp() {}
void tearDown() {}

static void fillKey(uint8_t (&key)[kDeviceKeyBytes], uint8_t start)
{
  for (size_t i = 0; i < kDeviceKeyBytes; ++i)
  {
    key[i] = static_cast<uint8_t>(start + i);
  }
}

void test_a_record_reads_back_the_key_and_password()
{
  uint8_t key[kDeviceKeyBytes];
  fillKey(key, 7);
  std::vector<uint8_t> record = encodeDeviceCredentials(key, "hotspot-pass");

  uint8_t readKey[kDeviceKeyBytes] = {};
  std::string password;
  TEST_ASSERT_TRUE(decodeDeviceCredentials(record.data(), record.size(), readKey, password));
  TEST_ASSERT_EQUAL_UINT8_ARRAY(key, readKey, kDeviceKeyBytes);
  TEST_ASSERT_EQUAL_STRING("hotspot-pass", password.c_str());
}

void test_a_record_holds_the_longest_password()
{
  uint8_t key[kDeviceKeyBytes];
  fillKey(key, 1);
  std::string longest(kMaxHotspotPasswordBytes, 'p');
  std::vector<uint8_t> record = encodeDeviceCredentials(key, longest);

  uint8_t readKey[kDeviceKeyBytes] = {};
  std::string password;
  TEST_ASSERT_TRUE(decodeDeviceCredentials(record.data(), record.size(), readKey, password));
  TEST_ASSERT_EQUAL_STRING(longest.c_str(), password.c_str());
}

static void assertRejectedUnchanged(const std::vector<uint8_t> &record)
{
  uint8_t readKey[kDeviceKeyBytes];
  fillKey(readKey, 200);
  uint8_t before[kDeviceKeyBytes];
  std::memcpy(before, readKey, sizeof(before));
  std::string password = "unchanged";

  TEST_ASSERT_FALSE(decodeDeviceCredentials(record.data(), record.size(), readKey, password));
  TEST_ASSERT_EQUAL_UINT8_ARRAY(before, readKey, kDeviceKeyBytes);
  TEST_ASSERT_EQUAL_STRING("unchanged", password.c_str());
}

void test_a_record_without_a_whole_key_is_rejected()
{
  uint8_t key[kDeviceKeyBytes];
  fillKey(key, 3);
  std::vector<uint8_t> record = encodeDeviceCredentials(key, "");
  record.pop_back();
  assertRejectedUnchanged(record);
  assertRejectedUnchanged({});
}

void test_a_record_with_another_format_is_rejected()
{
  uint8_t key[kDeviceKeyBytes];
  fillKey(key, 3);
  std::vector<uint8_t> record = encodeDeviceCredentials(key, "hotspot-pass");
  record[0] = 2;
  assertRejectedUnchanged(record);
}

void test_a_record_with_a_password_too_long_is_rejected()
{
  uint8_t key[kDeviceKeyBytes];
  fillKey(key, 3);
  assertRejectedUnchanged(encodeDeviceCredentials(key, std::string(kMaxHotspotPasswordBytes + 1, 'p')));
}

void test_null_data_is_rejected()
{
  uint8_t readKey[kDeviceKeyBytes] = {};
  std::string password;
  TEST_ASSERT_FALSE(decodeDeviceCredentials(nullptr, 40, readKey, password));
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_a_record_reads_back_the_key_and_password);
  RUN_TEST(test_a_record_holds_the_longest_password);
  RUN_TEST(test_a_record_without_a_whole_key_is_rejected);
  RUN_TEST(test_a_record_with_another_format_is_rejected);
  RUN_TEST(test_a_record_with_a_password_too_long_is_rejected);
  RUN_TEST(test_null_data_is_rejected);
  return UNITY_END();
}
