#include <unity.h>

#include <cmath>
#include <cstdint>
#include <vector>

#include <ReadingJson.h>

void setUp() {}
void tearDown() {}

static const uint8_t kAddress[8] = {0x28, 0xff, 0x64, 0x1e, 0x0f, 0x00, 0x00, 0x8a};

// ===== HTTP status =====

void test_http_status_for_each_reading_status()
{
  TEST_ASSERT_EQUAL_INT(200, readingHttpStatus(ReadingStatus::Ok));
  TEST_ASSERT_EQUAL_INT(404, readingHttpStatus(ReadingStatus::NotFound));
  TEST_ASSERT_EQUAL_INT(500, readingHttpStatus(ReadingStatus::InvalidReading));
}

void test_not_found_names_the_device_and_address()
{
  ReadingJson json = sensorNotFoundJson("ADS1115", 0x4a);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::NotFound);
  TEST_ASSERT_EQUAL_STRING("{\"error\":\"ADS1115 not found at address 0x4a\"}", json.text);
}

// ===== ADS1115 =====

void test_ads1115_reading()
{
  ReadingJson json = ads1115ReadingJson(16384, 2.048f);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::Ok);
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"raw\":16384,\"voltage\":2.0480}}", json.text);
}

void test_ads1115_negative_reading()
{
  ReadingJson json = ads1115ReadingJson(-32768, -4.096f);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::Ok);
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"raw\":-32768,\"voltage\":-4.0960}}", json.text);
}

void test_ads1115_rejects_nan_and_infinite_voltage()
{
  ReadingJson nan = ads1115ReadingJson(0, NAN);
  TEST_ASSERT_TRUE(nan.status == ReadingStatus::InvalidReading);
  TEST_ASSERT_EQUAL_STRING("{\"error\":\"ADS1115 returned an invalid reading\"}", nan.text);
  TEST_ASSERT_TRUE(ads1115ReadingJson(0, INFINITY).status == ReadingStatus::InvalidReading);
  TEST_ASSERT_TRUE(ads1115ReadingJson(0, -INFINITY).status == ReadingStatus::InvalidReading);
}

// ===== BME280 =====

void test_bme280_reading()
{
  ReadingJson json = bme280ReadingJson(21.5f, 55.25f, 1013.25f);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::Ok);
  TEST_ASSERT_EQUAL_STRING("{\"readings\":{\"temperature\":21.50,\"humidity\":55.25,\"pressure\":1013.25}}", json.text);
}

void test_bme280_rejects_any_value_that_is_not_finite()
{
  ReadingJson json = bme280ReadingJson(NAN, 50.0f, 1000.0f);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::InvalidReading);
  TEST_ASSERT_EQUAL_STRING("{\"error\":\"BME280 returned an invalid reading\"}", json.text);
  TEST_ASSERT_TRUE(bme280ReadingJson(20.0f, NAN, 1000.0f).status == ReadingStatus::InvalidReading);
  TEST_ASSERT_TRUE(bme280ReadingJson(20.0f, 50.0f, NAN).status == ReadingStatus::InvalidReading);
  TEST_ASSERT_TRUE(bme280ReadingJson(INFINITY, 50.0f, 1000.0f).status == ReadingStatus::InvalidReading);
}

// ===== DS18B20 =====

void test_ds18b20_reading()
{
  ReadingJson json = ds18b20ReadingJson(kAddress, -10.0625f);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::Ok);
  TEST_ASSERT_EQUAL_STRING("{\"address\":\"28ff641e0f00008a\",\"temperature\":-10.06}", json.text);
}

void test_ds18b20_disconnected_value_is_not_found()
{
  ReadingJson json = ds18b20ReadingJson(kAddress, kDs18b20DisconnectedC);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::NotFound);
  TEST_ASSERT_EQUAL_STRING("{\"error\":\"Sensor not connected at given address\"}", json.text);
}

void test_ds18b20_rejects_nan()
{
  ReadingJson json = ds18b20ReadingJson(kAddress, NAN);
  TEST_ASSERT_TRUE(json.status == ReadingStatus::InvalidReading);
  TEST_ASSERT_EQUAL_STRING("{\"error\":\"DS18B20 returned an invalid reading\"}", json.text);
}

// ===== DS18B20 address list =====

void test_ds18b20_addresses_empty_list()
{
  TEST_ASSERT_EQUAL_STRING("{\"addresses\":[]}", ds18b20AddressesJson({}).c_str());
}

void test_ds18b20_addresses_single()
{
  std::vector<Ds18b20Rom> roms = {{{0x28, 0xff, 0x64, 0x1e, 0x0f, 0x00, 0x00, 0x8a}}};
  TEST_ASSERT_EQUAL_STRING("{\"addresses\":[\"28ff641e0f00008a\"]}", ds18b20AddressesJson(roms).c_str());
}

void test_ds18b20_addresses_separated_by_commas()
{
  std::vector<Ds18b20Rom> roms = {
      {{0x28, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07}},
      {{0x28, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x00}},
      {{0x28, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01}},
  };
  TEST_ASSERT_EQUAL_STRING(
      "{\"addresses\":[\"2801020304050607\",\"28aabbccddeeff00\",\"2800000000000001\"]}",
      ds18b20AddressesJson(roms).c_str());
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_http_status_for_each_reading_status);
  RUN_TEST(test_not_found_names_the_device_and_address);
  RUN_TEST(test_ads1115_reading);
  RUN_TEST(test_ads1115_negative_reading);
  RUN_TEST(test_ads1115_rejects_nan_and_infinite_voltage);
  RUN_TEST(test_bme280_reading);
  RUN_TEST(test_bme280_rejects_any_value_that_is_not_finite);
  RUN_TEST(test_ds18b20_reading);
  RUN_TEST(test_ds18b20_disconnected_value_is_not_found);
  RUN_TEST(test_ds18b20_rejects_nan);
  RUN_TEST(test_ds18b20_addresses_empty_list);
  RUN_TEST(test_ds18b20_addresses_single);
  RUN_TEST(test_ds18b20_addresses_separated_by_commas);
  return UNITY_END();
}
