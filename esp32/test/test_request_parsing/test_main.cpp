#include <unity.h>

#include <RequestParsing.h>

void setUp() {}
void tearDown() {}

static void assertTarget(DevicePin target, uint8_t address, uint8_t pin)
{
  TEST_ASSERT_TRUE(target.error == PathError::None);
  TEST_ASSERT_EQUAL_HEX8(address, target.address);
  TEST_ASSERT_EQUAL_UINT8(pin, target.pin);
}

static void assertError(DevicePin target, PathError error)
{
  TEST_ASSERT_TRUE(target.error == error);
}

void test_pca9685_parses_address_and_pin()
{
  assertTarget(parsePca9685Path("/api/outputs/pca9685/0x40/0"), 0x40, 0);
  assertTarget(parsePca9685Path("/api/outputs/pca9685/0x7F/15"), 0x7F, 15);
  assertTarget(parsePca9685Path("/api/outputs/pca9685/41/9"), 0x41, 9);
}

void test_pca9685_reports_missing_pin()
{
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40"), PathError::MissingPin);
}

void test_pca9685_rejects_invalid_address()
{
  assertError(parsePca9685Path("/api/outputs/pca9685/0x3F/0"), PathError::InvalidAddress);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x80/0"), PathError::InvalidAddress);
  assertError(parsePca9685Path("/api/outputs/pca9685//0"), PathError::InvalidAddress);
  assertError(parsePca9685Path("/api/outputs/pca9685/zz/0"), PathError::InvalidAddress);
}

void test_pca9685_rejects_invalid_pin()
{
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/16"), PathError::InvalidPin);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/100"), PathError::InvalidPin);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/-1"), PathError::InvalidPin);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/1a"), PathError::InvalidPin);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/"), PathError::InvalidPin);
  assertError(parsePca9685Path("/api/outputs/pca9685/0x40/1/2"), PathError::InvalidPin);
}

void test_pca9685_rejects_other_routes()
{
  assertError(parsePca9685Path("/api/sensors/ads1115/0x48/0"), PathError::InvalidAddress);
  assertError(parsePca9685Path(nullptr), PathError::InvalidAddress);
}

void test_ads1115_parses_address_and_pin()
{
  assertTarget(parseAds1115Path("/api/sensors/ads1115/0x48/0"), 0x48, 0);
  assertTarget(parseAds1115Path("/api/sensors/ads1115/0x4B/3"), 0x4B, 3);
}

void test_ads1115_reports_missing_pin()
{
  assertError(parseAds1115Path("/api/sensors/ads1115/0x48"), PathError::MissingPin);
}

void test_ads1115_rejects_invalid_address()
{
  assertError(parseAds1115Path("/api/sensors/ads1115/0x47/0"), PathError::InvalidAddress);
  assertError(parseAds1115Path("/api/sensors/ads1115/0x4C/0"), PathError::InvalidAddress);
  assertError(parseAds1115Path("/api/sensors/ads1115/148/0"), PathError::InvalidAddress);
}

void test_ads1115_rejects_invalid_pin()
{
  assertError(parseAds1115Path("/api/sensors/ads1115/0x48/4"), PathError::InvalidPin);
  assertError(parseAds1115Path("/api/sensors/ads1115/0x48/"), PathError::InvalidPin);
  assertError(parseAds1115Path("/api/sensors/ads1115/0x48/a"), PathError::InvalidPin);
}

void test_ads1115_gain_accepts_every_supported_value()
{
  Ads1115Gain gain;
  TEST_ASSERT_TRUE(parseAds1115Gain("2/3", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::TwoThirds);
  TEST_ASSERT_TRUE(parseAds1115Gain("1", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::One);
  TEST_ASSERT_TRUE(parseAds1115Gain("2", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::Two);
  TEST_ASSERT_TRUE(parseAds1115Gain("4", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::Four);
  TEST_ASSERT_TRUE(parseAds1115Gain("8", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::Eight);
  TEST_ASSERT_TRUE(parseAds1115Gain("16", gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::Sixteen);
}

void test_ads1115_gain_rejects_unsupported_values()
{
  Ads1115Gain gain = Ads1115Gain::Four;
  TEST_ASSERT_FALSE(parseAds1115Gain("3", gain));
  TEST_ASSERT_FALSE(parseAds1115Gain("0.66", gain));
  TEST_ASSERT_FALSE(parseAds1115Gain("", gain));
  TEST_ASSERT_FALSE(parseAds1115Gain(nullptr, gain));
  TEST_ASSERT_TRUE(gain == Ads1115Gain::Four);
}

void test_pca9685_percentage_range()
{
  TEST_ASSERT_TRUE(isValidPca9685Percentage(0));
  TEST_ASSERT_TRUE(isValidPca9685Percentage(100));
  TEST_ASSERT_FALSE(isValidPca9685Percentage(-1));
  TEST_ASSERT_FALSE(isValidPca9685Percentage(101));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_pca9685_parses_address_and_pin);
  RUN_TEST(test_pca9685_reports_missing_pin);
  RUN_TEST(test_pca9685_rejects_invalid_address);
  RUN_TEST(test_pca9685_rejects_invalid_pin);
  RUN_TEST(test_pca9685_rejects_other_routes);
  RUN_TEST(test_ads1115_parses_address_and_pin);
  RUN_TEST(test_ads1115_reports_missing_pin);
  RUN_TEST(test_ads1115_rejects_invalid_address);
  RUN_TEST(test_ads1115_rejects_invalid_pin);
  RUN_TEST(test_ads1115_gain_accepts_every_supported_value);
  RUN_TEST(test_ads1115_gain_rejects_unsupported_values);
  RUN_TEST(test_pca9685_percentage_range);
  return UNITY_END();
}
