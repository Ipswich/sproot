#include <unity.h>

#include <fstream>
#include <sstream>
#include <string>

void setUp() {}
void tearDown() {}

static std::string readFixture(const char *name)
{
  std::ifstream file(std::string(SPROOT_PROTOCOL_FIXTURES_DIR) + "/" + name);
  std::stringstream contents;
  contents << file.rdbuf();
  return contents.str();
}

void test_message_fixtures_name_the_protocol()
{
  std::string json = readFixture("protocol-messages.json");
  TEST_ASSERT_TRUE_MESSAGE(json.size() > 0, "protocol-messages.json is missing or empty");
  TEST_ASSERT_TRUE(json.find("\"Noise_NNpsk0_25519_AESGCM_SHA256\"") != std::string::npos);
  TEST_ASSERT_TRUE(json.find("\"sproot/1\"") != std::string::npos);
}

void test_noise_vectors_include_the_protocol()
{
  std::string json = readFixture("noise-nnpsk0-vectors.json");
  TEST_ASSERT_TRUE_MESSAGE(json.size() > 0, "noise-nnpsk0-vectors.json is missing or empty");
  TEST_ASSERT_TRUE(json.find("\"Noise_NNpsk0_25519_AESGCM_SHA256\"") != std::string::npos);
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_message_fixtures_name_the_protocol);
  RUN_TEST(test_noise_vectors_include_the_protocol);
  return UNITY_END();
}
