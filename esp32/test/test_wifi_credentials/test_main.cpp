#include <unity.h>

#include <string>

#include <WifiCredentials.h>

void setUp() {}
void tearDown() {}

static std::string repeat(char c, size_t count)
{
  return std::string(count, c);
}

// ===== SSID =====

void test_accepts_ssid_of_1_to_32_bytes()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("a", "") == WifiCredentialsError::None);
  TEST_ASSERT_TRUE(checkWifiCredentials(repeat('s', 32).c_str(), "") == WifiCredentialsError::None);
}

void test_rejects_missing_ssid()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("", "password") == WifiCredentialsError::SsidMissing);
  TEST_ASSERT_TRUE(checkWifiCredentials(nullptr, "password") == WifiCredentialsError::SsidMissing);
}

void test_rejects_ssid_of_33_bytes()
{
  TEST_ASSERT_TRUE(checkWifiCredentials(repeat('s', 33).c_str(), "") == WifiCredentialsError::SsidTooLong);
}

void test_ssid_limit_counts_bytes_not_characters()
{
  // Eleven euro signs, each three bytes in UTF-8: 33 bytes in all.
  std::string euros;
  for (int i = 0; i < 11; ++i)
  {
    euros += "\xE2\x82\xAC";
  }
  TEST_ASSERT_TRUE(checkWifiCredentials(euros.c_str(), "") == WifiCredentialsError::SsidTooLong);
  TEST_ASSERT_TRUE(checkWifiCredentials(euros.substr(3).c_str(), "") == WifiCredentialsError::None);
}

// ===== Password =====

void test_accepts_empty_password_for_open_networks()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("home", "") == WifiCredentialsError::None);
  TEST_ASSERT_TRUE(checkWifiCredentials("home", nullptr) == WifiCredentialsError::None);
}

void test_accepts_password_of_8_to_63_characters()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("home", repeat('p', 8).c_str()) == WifiCredentialsError::None);
  TEST_ASSERT_TRUE(checkWifiCredentials("home", repeat('p', 63).c_str()) == WifiCredentialsError::None);
}

void test_rejects_password_of_1_to_7_characters()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("home", "p") == WifiCredentialsError::PasswordTooShort);
  TEST_ASSERT_TRUE(checkWifiCredentials("home", repeat('p', 7).c_str()) == WifiCredentialsError::PasswordTooShort);
}

void test_rejects_password_of_64_characters()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("home", repeat('p', 64).c_str()) == WifiCredentialsError::PasswordTooLong);
}

void test_ssid_is_checked_before_password()
{
  TEST_ASSERT_TRUE(checkWifiCredentials("", "p") == WifiCredentialsError::SsidMissing);
}

// ===== Messages =====

void test_error_messages()
{
  TEST_ASSERT_EQUAL_STRING("SSID is required", wifiCredentialsErrorMessage(WifiCredentialsError::SsidMissing));
  TEST_ASSERT_EQUAL_STRING("SSID must be at most 32 bytes",
                           wifiCredentialsErrorMessage(WifiCredentialsError::SsidTooLong));
  TEST_ASSERT_EQUAL_STRING("Password must be at least 8 characters, or empty for an open network",
                           wifiCredentialsErrorMessage(WifiCredentialsError::PasswordTooShort));
  TEST_ASSERT_EQUAL_STRING("Password must be at most 63 characters",
                           wifiCredentialsErrorMessage(WifiCredentialsError::PasswordTooLong));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_accepts_ssid_of_1_to_32_bytes);
  RUN_TEST(test_rejects_missing_ssid);
  RUN_TEST(test_rejects_ssid_of_33_bytes);
  RUN_TEST(test_ssid_limit_counts_bytes_not_characters);
  RUN_TEST(test_accepts_empty_password_for_open_networks);
  RUN_TEST(test_accepts_password_of_8_to_63_characters);
  RUN_TEST(test_rejects_password_of_1_to_7_characters);
  RUN_TEST(test_rejects_password_of_64_characters);
  RUN_TEST(test_ssid_is_checked_before_password);
  RUN_TEST(test_error_messages);
  return UNITY_END();
}
