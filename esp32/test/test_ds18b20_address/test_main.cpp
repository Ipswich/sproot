#include <unity.h>

#include <Ds18b20Address.h>

void setUp() {}
void tearDown() {}

void test_accepts_ds18b20_rom_codes()
{
  TEST_ASSERT_TRUE(isValidDs18b20Address("28ff641e8a160398"));
  TEST_ASSERT_TRUE(isValidDs18b20Address("28FF641E8A160398"));
}

void test_rejects_other_family_codes()
{
  TEST_ASSERT_FALSE(isValidDs18b20Address("10ff641e8a160398"));
}

void test_rejects_wrong_length_or_non_hex()
{
  TEST_ASSERT_FALSE(isValidDs18b20Address("28ff641e8a16039"));
  TEST_ASSERT_FALSE(isValidDs18b20Address("28ff641e8a1603980"));
  TEST_ASSERT_FALSE(isValidDs18b20Address("28ff641e8a16039g"));
  TEST_ASSERT_FALSE(isValidDs18b20Address(""));
  TEST_ASSERT_FALSE(isValidDs18b20Address(nullptr));
}

void test_parses_rom_code_into_bytes()
{
  uint8_t address[8];
  const uint8_t expected[8] = {0x28, 0xFF, 0x64, 0x1E, 0x8A, 0x16, 0x03, 0x98};
  TEST_ASSERT_TRUE(parseDs18b20Address("28FF641e8a160398", address));
  TEST_ASSERT_EQUAL_HEX8_ARRAY(expected, address, 8);
}

void test_parse_rejects_invalid_text()
{
  uint8_t address[8];
  TEST_ASSERT_FALSE(parseDs18b20Address("28ff641e8a16039", address));
  TEST_ASSERT_FALSE(parseDs18b20Address("28ff641e8a16039x", address));
  TEST_ASSERT_FALSE(parseDs18b20Address(nullptr, address));
}

void test_formats_bytes_as_lowercase_hex_with_leading_zeros()
{
  const uint8_t address[8] = {0x28, 0x0A, 0x00, 0x1E, 0x8A, 0x16, 0x03, 0x98};
  char text[17];
  formatDs18b20Address(address, text);
  TEST_ASSERT_EQUAL_STRING("280a001e8a160398", text);
}

void test_format_and_parse_round_trip()
{
  const uint8_t original[8] = {0x28, 0x01, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD};
  char text[17];
  uint8_t parsed[8];
  formatDs18b20Address(original, text);
  TEST_ASSERT_TRUE(parseDs18b20Address(text, parsed));
  TEST_ASSERT_EQUAL_HEX8_ARRAY(original, parsed, 8);
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_accepts_ds18b20_rom_codes);
  RUN_TEST(test_rejects_other_family_codes);
  RUN_TEST(test_rejects_wrong_length_or_non_hex);
  RUN_TEST(test_parses_rom_code_into_bytes);
  RUN_TEST(test_parse_rejects_invalid_text);
  RUN_TEST(test_formats_bytes_as_lowercase_hex_with_leading_zeros);
  RUN_TEST(test_format_and_parse_round_trip);
  return UNITY_END();
}
