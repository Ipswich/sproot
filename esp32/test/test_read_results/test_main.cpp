#include <unity.h>

#include <cmath>
#include <cstdint>
#include <vector>

#include <DeviceProtocol.h>

#include "../support/Fixtures.h"

void setUp() {}
void tearDown() {}

static const uint8_t kAddress[8] = {0x28, 0xff, 0x64, 0x1e, 0x0f, 0x00, 0x00, 0x8a};

static void assertFailure(const ReadResult &result, ProtocolErrorCode code, const char *message)
{
  TEST_ASSERT_FALSE(result.ok);
  TEST_ASSERT_EQUAL_STRING(protocolErrorCodeName(code), protocolErrorCodeName(result.code));
  TEST_ASSERT_EQUAL_STRING(message, result.text.c_str());
}

void test_not_found_names_the_device_and_address()
{
  assertFailure(sensorNotFound("ADS1115", 0x4a), ProtocolErrorCode::NotFound, "ADS1115 not found at address 0x4a");
}

void test_ads1115_reading()
{
  ReadResult result = ads1115Reading(16384, 2.048f);
  TEST_ASSERT_TRUE(result.ok);
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"raw\":16384,\"voltage\":2.0480}}", result.text.c_str());
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"raw\":-32768,\"voltage\":-4.0960}}",
                           ads1115Reading(-32768, -4.096f).text.c_str());
}

void test_ads1115_rejects_voltages_that_are_not_finite()
{
  assertFailure(ads1115Reading(0, NAN), ProtocolErrorCode::DeviceError, "ADS1115 returned an invalid reading");
  TEST_ASSERT_FALSE(ads1115Reading(0, INFINITY).ok);
  TEST_ASSERT_FALSE(ads1115Reading(0, -INFINITY).ok);
}

void test_bme280_reading()
{
  ReadResult result = bme280Reading(21.5f, 55.25f, 1013.25f);
  TEST_ASSERT_TRUE(result.ok);
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"temperature\":21.50,\"humidity\":55.25,\"pressure\":1013.25}}",
                           result.text.c_str());
}

void test_bme280_rejects_any_value_that_is_not_finite()
{
  assertFailure(bme280Reading(NAN, 50.0f, 1000.0f), ProtocolErrorCode::DeviceError,
                "BME280 returned an invalid reading");
  TEST_ASSERT_FALSE(bme280Reading(20.0f, NAN, 1000.0f).ok);
  TEST_ASSERT_FALSE(bme280Reading(20.0f, 50.0f, NAN).ok);
  TEST_ASSERT_FALSE(bme280Reading(INFINITY, 50.0f, 1000.0f).ok);
}

void test_ds18b20_reading()
{
  ReadResult result = ds18b20Reading(kAddress, -10.0625f);
  TEST_ASSERT_TRUE(result.ok);
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"28ff641e0f00008a\",\"temperature\":-10.06}", result.text.c_str());
}

void test_ds18b20_disconnected_value_is_not_found()
{
  assertFailure(ds18b20Reading(kAddress, kDs18b20DisconnectedC), ProtocolErrorCode::NotFound,
                "DS18B20 not connected at address 28ff641e0f00008a");
}

void test_ds18b20_rejects_nan()
{
  assertFailure(ds18b20Reading(kAddress, NAN), ProtocolErrorCode::DeviceError, "DS18B20 returned an invalid reading");
}

void test_ds18b20_addresses()
{
  TEST_ASSERT_EQUAL_STRING("{\"addresses\":[]}", ds18b20Addresses({}).text.c_str());
  std::vector<Ds18b20Rom> roms = {
      {{0x28, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07}},
      {{0x28, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x00}},
  };
  TEST_ASSERT_EQUAL_STRING("{\"addresses\":[\"2801020304050607\",\"28aabbccddeeff00\"]}",
                           ds18b20Addresses(roms).text.c_str());
}

void test_pca9685_write_result()
{
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"0x40\",\"pin\":0,\"value\":100}", pca9685WriteResult(0x40, 0, 100).c_str());
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"0x7f\",\"pin\":15,\"value\":0}", pca9685WriteResult(0x7f, 15, 0).c_str());
}

void test_pca9685_failsafe_result()
{
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"0x40\",\"pin\":0,\"value\":0}",
                           pca9685FailsafeResult(0x40, 0, false, 0).c_str());
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"0x7f\",\"pin\":15,\"value\":null}",
                           pca9685FailsafeResult(0x7f, 15, true, 42).c_str());
}

void test_outputs_reset_event_matches_the_fixture()
{
  JsonDocument fixtures;
  deserializeJson(fixtures, readFixture("protocol-messages.json"));
  bool found = false;
  for (JsonObjectConst testCase : fixtures["events"].as<JsonArrayConst>())
  {
    if (testCase["valid"].as<bool>() && std::string(testCase["message"]["event"] | "") == "outputsReset")
    {
      std::string address = testCase["message"]["address"].as<std::string>();
      TEST_ASSERT_EQUAL_STRING(caseText(testCase).c_str(),
                               outputsResetEvent(std::stoul(address, nullptr, 16)).c_str());
      found = true;
    }
  }
  TEST_ASSERT_TRUE_MESSAGE(found, "protocol-messages.json has no valid outputsReset event");
}

void test_read_replies()
{
  TEST_ASSERT_EQUAL_STRING("{\"id\":5,\"result\":{\"addresses\":[]}}",
                           formatReadReply(5, ds18b20Addresses({})).c_str());
  TEST_ASSERT_EQUAL_STRING("{\"id\":6,\"error\":{\"code\":\"not_found\",\"message\":\"BME280 not found at address "
                           "0x76\"}}",
                           formatReadReply(6, sensorNotFound("BME280", 0x76)).c_str());
}

void test_error_replies_escape_their_message()
{
  TEST_ASSERT_EQUAL_STRING("{\"id\":null,\"error\":{\"code\":\"malformed\",\"message\":\"a \\\"quote\\\"\"}}",
                           formatErrorReply(false, 0, ProtocolErrorCode::Malformed, "a \"quote\"").c_str());
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_not_found_names_the_device_and_address);
  RUN_TEST(test_ads1115_reading);
  RUN_TEST(test_ads1115_rejects_voltages_that_are_not_finite);
  RUN_TEST(test_bme280_reading);
  RUN_TEST(test_bme280_rejects_any_value_that_is_not_finite);
  RUN_TEST(test_ds18b20_reading);
  RUN_TEST(test_ds18b20_disconnected_value_is_not_found);
  RUN_TEST(test_ds18b20_rejects_nan);
  RUN_TEST(test_ds18b20_addresses);
  RUN_TEST(test_pca9685_write_result);
  RUN_TEST(test_pca9685_failsafe_result);
  RUN_TEST(test_outputs_reset_event_matches_the_fixture);
  RUN_TEST(test_read_replies);
  RUN_TEST(test_error_replies_escape_their_message);
  return UNITY_END();
}
