#include <unity.h>

#include <I2cAddress.h>

void setUp() {}
void tearDown() {}

void test_parses_prefixed_hex()
{
  TEST_ASSERT_EQUAL_HEX8(0x48, parseI2CHexAddress("0x48", 0x48, 0x4B));
  TEST_ASSERT_EQUAL_HEX8(0x4B, parseI2CHexAddress("0X4B", 0x48, 0x4B));
}

void test_parses_bare_hex()
{
  TEST_ASSERT_EQUAL_HEX8(0x49, parseI2CHexAddress("49", 0x48, 0x4B));
  TEST_ASSERT_EQUAL_HEX8(0x7F, parseI2CHexAddress("7f", 0x40, 0x7F));
}

void test_accepts_range_bounds()
{
  TEST_ASSERT_EQUAL_HEX8(0x76, parseI2CHexAddress("0x76", 0x76, 0x77));
  TEST_ASSERT_EQUAL_HEX8(0x77, parseI2CHexAddress("0x77", 0x76, 0x77));
}

void test_rejects_addresses_outside_range()
{
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("0x47", 0x48, 0x4B));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("0x4C", 0x48, 0x4B));
}

void test_rejects_values_that_only_match_after_truncation_to_a_byte()
{
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("148", 0x48, 0x4B));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("1076", 0x76, 0x77));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("0x148", 0x48, 0x4B));
}

void test_rejects_non_hex_characters()
{
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("zz", 0x00, 0xFF));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("4g", 0x00, 0xFF));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("0x48 ", 0x48, 0x4B));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("-48", 0x00, 0xFF));
}

void test_rejects_empty_and_null_input()
{
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("", 0x00, 0xFF));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("0x", 0x00, 0xFF));
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress(nullptr, 0x00, 0xFF));
}

void test_rejects_overlong_input()
{
  TEST_ASSERT_EQUAL_HEX8(0, parseI2CHexAddress("ffffffffffffffffffffff48", 0x48, 0x4B));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_parses_prefixed_hex);
  RUN_TEST(test_parses_bare_hex);
  RUN_TEST(test_accepts_range_bounds);
  RUN_TEST(test_rejects_addresses_outside_range);
  RUN_TEST(test_rejects_values_that_only_match_after_truncation_to_a_byte);
  RUN_TEST(test_rejects_non_hex_characters);
  RUN_TEST(test_rejects_empty_and_null_input);
  RUN_TEST(test_rejects_overlong_input);
  return UNITY_END();
}
