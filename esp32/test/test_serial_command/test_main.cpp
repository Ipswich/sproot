#include <unity.h>

#include <cstring>
#include <string>

#include <SerialCommand.h>

#include "../support/Fixtures.h"

void setUp() {}
void tearDown() {}

void test_every_serial_command_fixture()
{
  JsonDocument fixtures;
  deserializeJson(fixtures, readFixture("protocol-messages.json"));
  JsonArrayConst cases = fixtures["serialCommands"];
  TEST_ASSERT_TRUE_MESSAGE(cases.size() > 20, "protocol-messages.json has too few serial commands");
  TEST_ASSERT_EQUAL_STRING(fixtures["serialLinePrefix"].as<const char *>(), kSerialLinePrefix);

  for (JsonObjectConst testCase : cases)
  {
    std::string name = testCase["name"].as<std::string>();
    std::string text = testCase["text"].as<std::string>();
    SerialCommand command = parseSerialCommand(text.data(), text.size());
    TEST_ASSERT_EQUAL_MESSAGE(testCase["valid"].as<bool>(), command.valid, name.c_str());
    if (command.valid)
    {
      continue;
    }
    TEST_ASSERT_EQUAL_STRING_MESSAGE(testCase["reason"].as<const char *>(), protocolErrorCodeName(command.code),
                                     name.c_str());
    TEST_ASSERT_EQUAL_MESSAGE(!testCase["id"].isNull(), command.hasId, name.c_str());
    if (command.hasId)
    {
      TEST_ASSERT_EQUAL_UINT32_MESSAGE(testCase["id"].as<uint32_t>(), command.id, name.c_str());
    }
  }
}

static SerialCommand parse(const std::string &line)
{
  return parseSerialCommand(line.data(), line.size());
}

void test_provision_settings_are_read()
{
  SerialCommand command = parse("@sproot {\"v\":1,\"id\":2,\"op\":\"provision\",\"ssid\":\"Greenhouse\",\"pass\":"
                                "\"hunter2hunter2\",\"key\":\"000102030405060708090a0b0c0d0e0f101112131415161718191A1B1"
                                "C1D1E1F\",\"apPassword\":\"sproot-setup-1\"}");
  TEST_ASSERT_TRUE(command.valid);
  TEST_ASSERT_TRUE(command.name == SerialCommandName::Provision);
  TEST_ASSERT_EQUAL_UINT32(2, command.id);
  TEST_ASSERT_EQUAL_STRING("Greenhouse", command.provision.ssid.c_str());
  TEST_ASSERT_EQUAL_STRING("hunter2hunter2", command.provision.pass.c_str());
  TEST_ASSERT_EQUAL_STRING("sproot-setup-1", command.provision.apPassword.c_str());
  for (uint8_t i = 0; i < 32; i++)
  {
    TEST_ASSERT_EQUAL_HEX8(i, command.provision.key[i]);
  }
}

void test_identify_and_reset_are_recognised()
{
  TEST_ASSERT_TRUE(parse("@sproot {\"v\":1,\"id\":1,\"op\":\"identify\"}").name == SerialCommandName::Identify);
  TEST_ASSERT_TRUE(parse("@sproot {\"v\":1,\"id\":1,\"op\":\"reset\"}\n").name == SerialCommandName::Reset);
}

void test_lengths_count_bytes_not_characters()
{
  std::string ssid;
  for (int i = 0; i < 17; i++)
  {
    ssid += "\xC3\xA9";
  }
  SerialCommand command =
      parse("@sproot {\"v\":1,\"id\":1,\"op\":\"provision\",\"ssid\":\"" + ssid + "\",\"pass\":\"\",\"key\":\"" +
            std::string(64, 'a') + "\",\"apPassword\":\"12345678\"}");
  TEST_ASSERT_FALSE_MESSAGE(command.valid, "17 two-byte characters are 34 bytes");
  TEST_ASSERT_TRUE(command.code == ProtocolErrorCode::InvalidParams);
}

void test_provision_without_wifi_details_keeps_the_saved_ones()
{
  SerialCommand command = parse("@sproot {\"v\":1,\"id\":2,\"op\":\"provision\",\"key\":\"" + std::string(64, 'a') +
                                "\",\"apPassword\":\"sproot-setup-1\"}");

  TEST_ASSERT_TRUE(command.valid);
  TEST_ASSERT_TRUE(command.provision.keepWifi);
  TEST_ASSERT_TRUE(command.provision.ssid.empty());
  TEST_ASSERT_EQUAL_STRING("sproot-setup-1", command.provision.apPassword.c_str());
}

void test_provision_with_wifi_details_replaces_the_saved_ones()
{
  SerialCommand command = parse("@sproot {\"v\":1,\"id\":2,\"op\":\"provision\",\"ssid\":\"Greenhouse\",\"pass\":\"\","
                                "\"key\":\"" + std::string(64, 'a') + "\",\"apPassword\":\"sproot-setup-1\"}");

  TEST_ASSERT_TRUE(command.valid);
  TEST_ASSERT_FALSE(command.provision.keepWifi);
}

void test_provision_with_a_null_ssid_is_rejected()
{
  SerialCommand command = parse("@sproot {\"v\":1,\"id\":2,\"op\":\"provision\",\"ssid\":null,\"pass\":\"\","
                                "\"key\":\"" + std::string(64, 'a') + "\",\"apPassword\":\"sproot-setup-1\"}");

  TEST_ASSERT_FALSE(command.valid);
  TEST_ASSERT_TRUE(command.code == ProtocolErrorCode::InvalidParams);
}

void test_an_empty_line_and_a_bare_prefix_are_malformed()
{
  TEST_ASSERT_TRUE(parse("").code == ProtocolErrorCode::Malformed);
  TEST_ASSERT_FALSE(parse("@sproot ").valid);
  TEST_ASSERT_FALSE(parse("@sproot [1]").valid);
}

void test_replies()
{
  TEST_ASSERT_EQUAL_STRING("@sproot {\"v\":1,\"id\":4,\"result\":{}}", formatSerialResult(4, "{}").c_str());
  TEST_ASSERT_EQUAL_STRING(
      "@sproot {\"v\":1,\"id\":1,\"result\":{\"hostName\":\"sproot-esp32-AB12\",\"version\":\"v0.0.5\","
      "\"protocol\":1,\"ssid\":\"Greenhouse\"}}",
      formatSerialResult(1, identifyResult("sproot-esp32-AB12", "v0.0.5", "Greenhouse")).c_str());
  TEST_ASSERT_EQUAL_STRING(
      "@sproot {\"v\":1,\"id\":1,\"result\":{\"hostName\":\"sproot-esp32-AB12\",\"version\":\"v0.0.5\","
      "\"protocol\":1,\"ssid\":\"\"}}",
      formatSerialResult(1, identifyResult("sproot-esp32-AB12", "v0.0.5", "")).c_str());
  TEST_ASSERT_EQUAL_STRING(
      "@sproot {\"v\":1,\"id\":null,\"error\":{\"code\":\"malformed\",\"message\":\"not valid JSON\"}}",
      formatSerialError(false, 0, ProtocolErrorCode::Malformed, "not valid JSON").c_str());
  TEST_ASSERT_EQUAL_STRING(
      "@sproot {\"v\":1,\"id\":3,\"error\":{\"code\":\"invalid_params\",\"message\":\"bad\"}}",
      formatSerialError(true, 3, ProtocolErrorCode::InvalidParams, "bad").c_str());
}

static SerialLineReader::Result feed(SerialLineReader &reader, const std::string &text)
{
  SerialLineReader::Result result = SerialLineReader::Result::Pending;
  for (char c : text)
  {
    result = reader.add(c);
  }
  return result;
}

void test_line_reader_splits_lines_and_strips_crlf()
{
  SerialLineReader reader;
  TEST_ASSERT_TRUE(feed(reader, "@sproot {}") == SerialLineReader::Result::Pending);
  TEST_ASSERT_TRUE(reader.add('\r') == SerialLineReader::Result::Pending);
  TEST_ASSERT_TRUE(reader.add('\n') == SerialLineReader::Result::Line);
  TEST_ASSERT_EQUAL_STRING("@sproot {}", reader.line().c_str());
  TEST_ASSERT_TRUE(feed(reader, "second\n") == SerialLineReader::Result::Line);
  TEST_ASSERT_EQUAL_STRING("second", reader.line().c_str());
  TEST_ASSERT_TRUE(reader.add('\n') == SerialLineReader::Result::Line);
  TEST_ASSERT_EQUAL_STRING("", reader.line().c_str());
}

void test_line_reader_reports_a_long_line_and_recovers()
{
  SerialLineReader reader;
  std::string exact(kSerialMaxLineBytes, 'x');
  TEST_ASSERT_TRUE(feed(reader, exact + "\r\n") == SerialLineReader::Result::Line);
  TEST_ASSERT_EQUAL(kSerialMaxLineBytes, reader.line().size());

  TEST_ASSERT_TRUE(feed(reader, std::string(2000, 'y') + "\n") == SerialLineReader::Result::TooLong);
  TEST_ASSERT_TRUE(feed(reader, "next\n") == SerialLineReader::Result::Line);
  TEST_ASSERT_EQUAL_STRING("next", reader.line().c_str());
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_every_serial_command_fixture);
  RUN_TEST(test_provision_settings_are_read);
  RUN_TEST(test_provision_without_wifi_details_keeps_the_saved_ones);
  RUN_TEST(test_provision_with_wifi_details_replaces_the_saved_ones);
  RUN_TEST(test_provision_with_a_null_ssid_is_rejected);
  RUN_TEST(test_identify_and_reset_are_recognised);
  RUN_TEST(test_lengths_count_bytes_not_characters);
  RUN_TEST(test_an_empty_line_and_a_bare_prefix_are_malformed);
  RUN_TEST(test_replies);
  RUN_TEST(test_line_reader_splits_lines_and_strips_crlf);
  RUN_TEST(test_line_reader_reports_a_long_line_and_recovers);
  return UNITY_END();
}
