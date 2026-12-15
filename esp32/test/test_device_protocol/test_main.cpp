#include <unity.h>

#include <cmath>
#include <cstring>
#include <string>
#include <vector>

#include <DeviceProtocol.h>

#include "../support/Fixtures.h"

void setUp() {}
void tearDown() {}

/** Records each request and answers with a fixed outcome. */
class RecordingOps : public DeviceOps
{
public:
  std::vector<DeviceRequest> requests;
  OpOutcome outcome = OpOutcome::done();

  OpOutcome handle(const DeviceRequest &request, JsonVariant result) override
  {
    requests.push_back(request);
    if (outcome.kind == OpOutcome::Kind::Done)
    {
      result["op"] = deviceOpName(request.op);
    }
    return outcome;
  }
};

static JsonDocument parse(const std::string &text)
{
  JsonDocument doc;
  TEST_ASSERT_FALSE_MESSAGE(deserializeJson(doc, text), text.c_str());
  return doc;
}

void test_every_request_fixture()
{
  JsonDocument fixtures;
  deserializeJson(fixtures, readFixture("protocol-messages.json"));
  JsonArrayConst cases = fixtures["requests"];
  TEST_ASSERT_TRUE_MESSAGE(cases.size() > 40, "protocol-messages.json has too few requests");

  for (JsonObjectConst testCase : cases)
  {
    std::string name = testCase["name"].as<std::string>();
    std::string text = caseText(testCase);
    RecordingOps ops;
    std::string reply;
    TEST_ASSERT_TRUE_MESSAGE(dispatchDeviceRequest(text.data(), text.size(), ops, reply), name.c_str());
    JsonDocument doc = parse(reply);

    if (testCase["valid"].as<bool>())
    {
      TEST_ASSERT_EQUAL_MESSAGE(1, ops.requests.size(), name.c_str());
      TEST_ASSERT_EQUAL_UINT32_MESSAGE(testCase["message"]["id"].as<uint32_t>(), doc["id"].as<uint32_t>(),
                                       name.c_str());
      TEST_ASSERT_EQUAL_STRING_MESSAGE(testCase["message"]["op"].as<const char *>(),
                                       doc["result"]["op"].as<const char *>(), name.c_str());
      TEST_ASSERT_TRUE_MESSAGE(doc["error"].isNull(), name.c_str());
    }
    else
    {
      TEST_ASSERT_EQUAL_MESSAGE(0, ops.requests.size(), name.c_str());
      TEST_ASSERT_EQUAL_STRING_MESSAGE(testCase["reason"].as<const char *>(),
                                       doc["error"]["code"].as<const char *>(), name.c_str());
      TEST_ASSERT_TRUE_MESSAGE(doc["error"]["message"].is<const char *>(), name.c_str());
      if (testCase["id"].isNull())
      {
        TEST_ASSERT_TRUE_MESSAGE(doc["id"].isNull() && doc.as<JsonObjectConst>()["id"].isNull(), name.c_str());
        TEST_ASSERT_TRUE_MESSAGE(reply.find("\"id\":null") != std::string::npos, name.c_str());
      }
      else
      {
        TEST_ASSERT_EQUAL_UINT32_MESSAGE(testCase["id"].as<uint32_t>(), doc["id"].as<uint32_t>(), name.c_str());
      }
    }
  }
}

static DeviceRequest parseValid(const char *text)
{
  ParsedRequest parsed = parseDeviceRequest(text, std::strlen(text));
  TEST_ASSERT_TRUE_MESSAGE(parsed.valid, text);
  return parsed.request;
}

void test_params_are_parsed()
{
  DeviceRequest ds = parseValid("{\"id\":4,\"op\":\"ds18b20Read\",\"address\":\"28FF641E0F00008A\"}");
  TEST_ASSERT_TRUE(ds.op == DeviceOp::Ds18b20Read);
  const uint8_t rom[8] = {0x28, 0xff, 0x64, 0x1e, 0x0f, 0x00, 0x00, 0x8a};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(rom, ds.rom, 8);

  DeviceRequest bme = parseValid("{\"id\":7,\"op\":\"bme280Read\",\"address\":\"77\"}");
  TEST_ASSERT_EQUAL_HEX8(0x77, bme.address);

  DeviceRequest ads = parseValid("{\"id\":9,\"op\":\"ads1115Read\",\"address\":\"0x4B\",\"pin\":3,\"gain\":\"2/3\"}");
  TEST_ASSERT_EQUAL_HEX8(0x4B, ads.address);
  TEST_ASSERT_EQUAL(3, ads.pin);
  TEST_ASSERT_TRUE(ads.gain == Ads1115Gain::TwoThirds);

  DeviceRequest adsDefault = parseValid("{\"id\":8,\"op\":\"ads1115Read\",\"address\":\"0x48\",\"pin\":0}");
  TEST_ASSERT_TRUE(adsDefault.gain == Ads1115Gain::One);

  DeviceRequest pca = parseValid("{\"id\":12,\"op\":\"pca9685Write\",\"address\":\"0x7F\",\"pin\":15,\"value\":100}");
  TEST_ASSERT_EQUAL_HEX8(0x7F, pca.address);
  TEST_ASSERT_EQUAL(15, pca.pin);
  TEST_ASSERT_EQUAL(100, pca.value);

  DeviceRequest update = parseValid(
      "{\"id\":13,\"op\":\"update\",\"url\":\"http://sproot.local:3000/f.bin\",\"size\":1247365,"
      "\"sha256\":\"9f3b1f9afd7767767b5b9d1069844a6154fdbdcc36dfb3e31c0fffc5c973d530\"}");
  TEST_ASSERT_EQUAL_STRING("http://sproot.local:3000/f.bin", update.url.c_str());
  TEST_ASSERT_EQUAL_UINT32(1247365, update.size);
  TEST_ASSERT_EQUAL_STRING("9f3b1f9afd7767767b5b9d1069844a6154fdbdcc36dfb3e31c0fffc5c973d530", update.sha256);
}

void test_null_gain_is_rejected()
{
  const char *text = "{\"id\":1,\"op\":\"ads1115Read\",\"address\":\"0x48\",\"pin\":0,\"gain\":null}";
  ParsedRequest parsed = parseDeviceRequest(text, std::strlen(text));
  TEST_ASSERT_FALSE(parsed.valid);
  TEST_ASSERT_TRUE(parsed.code == ProtocolErrorCode::InvalidParams);
}

void test_update_urls_need_a_host()
{
  const char *urls[] = {"http://", "https:///firmware.bin", "http://:80/f.bin", "mailto:x@y"};
  for (const char *url : urls)
  {
    std::string text = std::string("{\"id\":1,\"op\":\"update\",\"url\":\"") + url +
                       "\",\"size\":10,\"sha256\":\"" + std::string(64, 'a') + "\"}";
    ParsedRequest parsed = parseDeviceRequest(text.data(), text.size());
    TEST_ASSERT_FALSE_MESSAGE(parsed.valid, url);
    TEST_ASSERT_TRUE_MESSAGE(parsed.code == ProtocolErrorCode::InvalidParams, url);
  }
  std::string longUrl = "http://h/" + std::string(600, 'x');
  std::string text = "{\"id\":1,\"op\":\"update\",\"url\":\"" + longUrl + "\",\"size\":10,\"sha256\":\"" +
                     std::string(64, 'a') + "\"}";
  TEST_ASSERT_FALSE(parseDeviceRequest(text.data(), text.size()).valid);
}

void test_a_failed_op_replies_with_its_error()
{
  RecordingOps ops;
  ops.outcome = OpOutcome::failed(ProtocolErrorCode::NotFound, "BME280 not found at address 0x76");
  std::string reply;
  const char *text = "{\"id\":6,\"op\":\"bme280Read\",\"address\":\"0x76\"}";
  TEST_ASSERT_TRUE(dispatchDeviceRequest(text, std::strlen(text), ops, reply));
  TEST_ASSERT_EQUAL_STRING(
      "{\"id\":6,\"error\":{\"code\":\"not_found\",\"message\":\"BME280 not found at address 0x76\"}}", reply.c_str());
}

void test_a_deferred_op_sends_nothing_now()
{
  RecordingOps ops;
  ops.outcome = OpOutcome::deferred();
  std::string reply = "unchanged";
  const char *text = "{\"id\":3,\"op\":\"ds18b20Addresses\"}";
  TEST_ASSERT_FALSE(dispatchDeviceRequest(text, std::strlen(text), ops, reply));
  TEST_ASSERT_EQUAL_STRING("unchanged", reply.c_str());
  TEST_ASSERT_EQUAL(1, ops.requests.size());
}

void test_an_empty_result_is_an_empty_object()
{
  class PingOps : public DeviceOps
  {
  public:
    OpOutcome handle(const DeviceRequest &, JsonVariant) override { return OpOutcome::done(); }
  } ops;
  std::string reply;
  const char *text = "{\"id\":2,\"op\":\"ping\"}";
  dispatchDeviceRequest(text, std::strlen(text), ops, reply);
  TEST_ASSERT_EQUAL_STRING("{\"id\":2,\"result\":{}}", reply.c_str());
}

void test_error_code_names()
{
  TEST_ASSERT_EQUAL_STRING("malformed", protocolErrorCodeName(ProtocolErrorCode::Malformed));
  TEST_ASSERT_EQUAL_STRING("unsupported_version", protocolErrorCodeName(ProtocolErrorCode::UnsupportedVersion));
  TEST_ASSERT_EQUAL_STRING("unknown_op", protocolErrorCodeName(ProtocolErrorCode::UnknownOp));
  TEST_ASSERT_EQUAL_STRING("invalid_params", protocolErrorCodeName(ProtocolErrorCode::InvalidParams));
  TEST_ASSERT_EQUAL_STRING("not_found", protocolErrorCodeName(ProtocolErrorCode::NotFound));
  TEST_ASSERT_EQUAL_STRING("device_error", protocolErrorCodeName(ProtocolErrorCode::DeviceError));
  TEST_ASSERT_EQUAL_STRING("busy", protocolErrorCodeName(ProtocolErrorCode::Busy));
}

void test_ads1115_gains()
{
  const char *names[] = {"2/3", "1", "2", "4", "8", "16"};
  for (const char *name : names)
  {
    Ads1115Gain gain;
    TEST_ASSERT_TRUE_MESSAGE(parseAds1115Gain(name, gain), name);
    TEST_ASSERT_EQUAL_STRING(name, ads1115GainName(gain));
  }
  Ads1115Gain gain;
  TEST_ASSERT_FALSE(parseAds1115Gain("3", gain));
  TEST_ASSERT_FALSE(parseAds1115Gain("", gain));
  TEST_ASSERT_FALSE(parseAds1115Gain(nullptr, gain));
}

void test_the_prologue_matches_the_fixtures()
{
  JsonDocument fixtures;
  deserializeJson(fixtures, readFixture("protocol-messages.json"));
  TEST_ASSERT_EQUAL_STRING(fixtures["prologue"].as<const char *>(), kNoisePrologue);
  TEST_ASSERT_EQUAL(fixtures["protocolVersion"].as<int>(), kProtocolVersion);
}

void test_update_events_match_the_fixtures()
{
  JsonDocument fixtures;
  deserializeJson(fixtures, readFixture("protocol-messages.json"));
  int checked = 0;
  for (JsonObjectConst testCase : fixtures["events"].as<JsonArrayConst>())
  {
    if (!testCase["valid"].as<bool>())
    {
      continue;
    }
    JsonObjectConst message = testCase["message"];
    std::string expected;
    serializeJson(message, expected);
    std::string name = message["event"].as<std::string>();
    std::string actual = name == "updateProgress"
                             ? formatUpdateProgressEvent(message["received"], message["size"])
                             : formatUpdateFinishedEvent(message["success"], message["message"].as<std::string>());
    TEST_ASSERT_EQUAL_STRING_MESSAGE(expected.c_str(), actual.c_str(), testCase["name"].as<const char *>());
    checked++;
  }
  TEST_ASSERT_EQUAL(4, checked);
}

void test_update_finished_escapes_its_message()
{
  TEST_ASSERT_EQUAL_STRING("{\"event\":\"updateFinished\",\"success\":false,\"message\":\"a \\\"b\\\"\"}",
                           formatUpdateFinishedEvent(false, "a \"b\"").c_str());
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_every_request_fixture);
  RUN_TEST(test_params_are_parsed);
  RUN_TEST(test_null_gain_is_rejected);
  RUN_TEST(test_update_urls_need_a_host);
  RUN_TEST(test_update_events_match_the_fixtures);
  RUN_TEST(test_update_finished_escapes_its_message);
  RUN_TEST(test_a_failed_op_replies_with_its_error);
  RUN_TEST(test_a_deferred_op_sends_nothing_now);
  RUN_TEST(test_an_empty_result_is_an_empty_object);
  RUN_TEST(test_error_code_names);
  RUN_TEST(test_ads1115_gains);
  RUN_TEST(test_the_prologue_matches_the_fixtures);
  return UNITY_END();
}
