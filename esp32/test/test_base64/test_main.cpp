#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include <Base64.h>

void setUp() {}
void tearDown() {}

static std::string decoded(const char *text)
{
  std::vector<uint8_t> out;
  TEST_ASSERT_TRUE_MESSAGE(decodeBase64(text, std::strlen(text), out), text);
  return std::string(out.begin(), out.end());
}

static bool decodes(const char *text)
{
  std::vector<uint8_t> out;
  return decodeBase64(text, std::strlen(text), out);
}

void test_decodes_the_rfc_4648_vectors()
{
  TEST_ASSERT_EQUAL_STRING("", decoded("").c_str());
  TEST_ASSERT_EQUAL_STRING("f", decoded("Zg==").c_str());
  TEST_ASSERT_EQUAL_STRING("fo", decoded("Zm8=").c_str());
  TEST_ASSERT_EQUAL_STRING("foo", decoded("Zm9v").c_str());
  TEST_ASSERT_EQUAL_STRING("foob", decoded("Zm9vYg==").c_str());
  TEST_ASSERT_EQUAL_STRING("fooba", decoded("Zm9vYmE=").c_str());
  TEST_ASSERT_EQUAL_STRING("foobar", decoded("Zm9vYmFy").c_str());
}

void test_decodes_every_byte_value()
{
  std::vector<uint8_t> out;
  const char *text = "AAECA/7/+A==";
  TEST_ASSERT_TRUE(decodeBase64(text, std::strlen(text), out));
  const uint8_t expected[] = {0x00, 0x01, 0x02, 0x03, 0xfe, 0xff, 0xf8};
  TEST_ASSERT_EQUAL(sizeof(expected), out.size());
  TEST_ASSERT_EQUAL_HEX8_ARRAY(expected, out.data(), sizeof(expected));
}

void test_rejects_a_length_that_is_not_a_multiple_of_4()
{
  TEST_ASSERT_FALSE(decodes("Zm9"));
  TEST_ASSERT_FALSE(decodes("Zm9vY"));
}

void test_rejects_characters_outside_the_alphabet()
{
  TEST_ASSERT_FALSE(decodes("Zm9-"));
  TEST_ASSERT_FALSE(decodes("Zm9_"));
  TEST_ASSERT_FALSE(decodes("Zm 9"));
  TEST_ASSERT_FALSE(decodes("not base64!!"));
}

void test_rejects_misplaced_padding()
{
  TEST_ASSERT_FALSE(decodes("Zg==Zg=="));
  TEST_ASSERT_FALSE(decodes("Z==="));
  TEST_ASSERT_FALSE(decodes("===="));
  TEST_ASSERT_FALSE(decodes("Z=g="));
}

void test_rejects_null()
{
  std::vector<uint8_t> out;
  TEST_ASSERT_FALSE(decodeBase64(nullptr, 4, out));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_decodes_the_rfc_4648_vectors);
  RUN_TEST(test_decodes_every_byte_value);
  RUN_TEST(test_rejects_a_length_that_is_not_a_multiple_of_4);
  RUN_TEST(test_rejects_characters_outside_the_alphabet);
  RUN_TEST(test_rejects_misplaced_padding);
  RUN_TEST(test_rejects_null);
  return UNITY_END();
}
