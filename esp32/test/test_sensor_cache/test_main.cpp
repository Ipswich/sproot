#include <unity.h>

#include <cstring>
#include <vector>

#include <SensorCache.h>

void setUp() {}
void tearDown() {}

static DeviceRequest bme(uint32_t id, uint8_t address = 0x76)
{
  DeviceRequest request;
  request.id = id;
  request.op = DeviceOp::Bme280Read;
  request.address = address;
  return request;
}

static DeviceRequest ads(uint32_t id, uint8_t pin, Ads1115Gain gain)
{
  DeviceRequest request;
  request.id = id;
  request.op = DeviceOp::Ads1115Read;
  request.address = 0x48;
  request.pin = pin;
  request.gain = gain;
  return request;
}

void test_the_first_request_waits_for_a_read()
{
  SensorCache cache(8, 4, 60000, 10000);
  ReadResult result;
  TEST_ASSERT_TRUE(cache.lookup(bme(1), 5, 0, result) == SensorCache::Lookup::Waiting);
  TEST_ASSERT_TRUE(cache.lookup(bme(2), 5, 10, result) == SensorCache::Lookup::Waiting);

  std::vector<DeviceRequest> due = cache.due(100);
  TEST_ASSERT_EQUAL(1, due.size());
  TEST_ASSERT_TRUE(due[0].op == DeviceOp::Bme280Read);
  TEST_ASSERT_EQUAL_HEX8(0x76, due[0].address);

  std::vector<WaitingReply> waiting = cache.store(due[0], bme280Reading(20, 50, 1000), 200);
  TEST_ASSERT_EQUAL(2, waiting.size());
  TEST_ASSERT_EQUAL_UINT32(1, waiting[0].id);
  TEST_ASSERT_EQUAL_UINT32(2, waiting[1].id);
  TEST_ASSERT_EQUAL_UINT32(5, waiting[0].session);
  TEST_ASSERT_EQUAL(0, cache.store(due[0], bme280Reading(20, 50, 1000), 300).size());
}

void test_later_requests_answer_from_the_cache()
{
  SensorCache cache(8, 4, 60000, 10000);
  ReadResult result;
  cache.lookup(bme(1), 1, 0, result);
  cache.store(bme(0), sensorNotFound("BME280", 0x76), 100);
  TEST_ASSERT_TRUE(cache.lookup(bme(2), 1, 200, result) == SensorCache::Lookup::Ready);
  TEST_ASSERT_FALSE(result.ok);
  TEST_ASSERT_EQUAL_STRING("BME280 not found at address 0x76", result.text.c_str());
}

void test_an_old_result_waits_for_a_fresh_read()
{
  SensorCache cache(8, 4, 60000, 10000);
  ReadResult result;
  cache.lookup(bme(1), 1, 0, result);
  cache.store(bme(0), bme280Reading(20, 50, 1000), 0);
  TEST_ASSERT_TRUE(cache.lookup(bme(2), 1, 10000, result) == SensorCache::Lookup::Ready);
  TEST_ASSERT_TRUE(cache.lookup(bme(3), 1, 10001, result) == SensorCache::Lookup::Waiting);
}

void test_each_address_pin_and_gain_is_its_own_sensor()
{
  SensorCache cache(8, 4, 60000, 10000);
  ReadResult result;
  cache.lookup(bme(1, 0x76), 1, 0, result);
  cache.lookup(bme(2, 0x77), 1, 0, result);
  cache.lookup(ads(3, 0, Ads1115Gain::One), 1, 0, result);
  cache.lookup(ads(4, 1, Ads1115Gain::One), 1, 0, result);
  cache.lookup(ads(5, 1, Ads1115Gain::Two), 1, 0, result);
  cache.lookup(ads(6, 1, Ads1115Gain::Two), 1, 0, result);
  TEST_ASSERT_EQUAL(5, cache.size());
  std::vector<WaitingReply> waiting = cache.store(ads(0, 1, Ads1115Gain::Two), ads1115Reading(1, 0.1f), 10);
  TEST_ASSERT_EQUAL(2, waiting.size());
  TEST_ASSERT_EQUAL_UINT32(5, waiting[0].id);
  TEST_ASSERT_EQUAL_UINT32(6, waiting[1].id);
}

void test_ds18b20_reads_are_keyed_by_rom()
{
  SensorCache cache(8, 4, 60000, 10000);
  DeviceRequest a, b, list;
  a.op = b.op = DeviceOp::Ds18b20Read;
  a.rom[0] = b.rom[0] = 0x28;
  b.rom[7] = 1;
  list.op = DeviceOp::Ds18b20Addresses;
  ReadResult result;
  cache.lookup(a, 1, 0, result);
  cache.lookup(b, 1, 0, result);
  cache.lookup(list, 1, 0, result);
  TEST_ASSERT_EQUAL(3, cache.size());
}

void test_sensors_not_asked_for_are_dropped()
{
  SensorCache cache(8, 4, 60000, 10000);
  ReadResult result;
  cache.lookup(bme(1, 0x76), 1, 0, result);
  cache.lookup(bme(2, 0x77), 1, 30000, result);
  cache.store(bme(0, 0x76), bme280Reading(1, 1, 1), 100);
  cache.store(bme(0, 0x77), bme280Reading(1, 1, 1), 30100);
  TEST_ASSERT_EQUAL(2, cache.due(60000).size());
  std::vector<DeviceRequest> due = cache.due(60001);
  TEST_ASSERT_EQUAL(1, due.size());
  TEST_ASSERT_EQUAL_HEX8(0x77, due[0].address);
  TEST_ASSERT_EQUAL(1, cache.size());
}

void test_a_sensor_with_waiting_requests_is_kept()
{
  SensorCache cache(8, 4, 1000, 10000);
  ReadResult result;
  cache.lookup(bme(1), 1, 0, result);
  TEST_ASSERT_EQUAL(1, cache.due(5000).size());
  cache.clearWaiting();
  TEST_ASSERT_EQUAL(0, cache.due(5000).size());
}

void test_limits()
{
  SensorCache cache(2, 2, 60000, 10000);
  ReadResult result;
  TEST_ASSERT_TRUE(cache.lookup(bme(1, 0x76), 1, 0, result) == SensorCache::Lookup::Waiting);
  TEST_ASSERT_TRUE(cache.lookup(bme(2, 0x77), 1, 0, result) == SensorCache::Lookup::Waiting);
  TEST_ASSERT_TRUE(cache.lookup(ads(3, 0, Ads1115Gain::One), 1, 0, result) == SensorCache::Lookup::Full);
  TEST_ASSERT_TRUE(cache.lookup(bme(4, 0x76), 1, 0, result) == SensorCache::Lookup::Waiting);
  TEST_ASSERT_TRUE(cache.lookup(bme(5, 0x76), 1, 0, result) == SensorCache::Lookup::Full);
  TEST_ASSERT_EQUAL(2, cache.store(bme(0, 0x76), bme280Reading(1, 1, 1), 10).size());
}

void test_cached_ops()
{
  TEST_ASSERT_TRUE(SensorCache::isCachedOp(DeviceOp::Ds18b20Addresses));
  TEST_ASSERT_TRUE(SensorCache::isCachedOp(DeviceOp::Ds18b20Read));
  TEST_ASSERT_TRUE(SensorCache::isCachedOp(DeviceOp::Bme280Read));
  TEST_ASSERT_TRUE(SensorCache::isCachedOp(DeviceOp::Ads1115Read));
  TEST_ASSERT_FALSE(SensorCache::isCachedOp(DeviceOp::Pca9685Write));
  TEST_ASSERT_FALSE(SensorCache::isCachedOp(DeviceOp::Ping));
  TEST_ASSERT_FALSE(SensorCache::isCachedOp(DeviceOp::Hello));
  TEST_ASSERT_FALSE(SensorCache::isCachedOp(DeviceOp::UpdateChunk));
}

void test_storing_an_unknown_sensor_does_nothing()
{
  SensorCache cache(2, 2, 60000, 10000);
  TEST_ASSERT_EQUAL(0, cache.store(bme(0), bme280Reading(1, 1, 1), 0).size());
  TEST_ASSERT_EQUAL(0, cache.size());
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_the_first_request_waits_for_a_read);
  RUN_TEST(test_later_requests_answer_from_the_cache);
  RUN_TEST(test_an_old_result_waits_for_a_fresh_read);
  RUN_TEST(test_each_address_pin_and_gain_is_its_own_sensor);
  RUN_TEST(test_ds18b20_reads_are_keyed_by_rom);
  RUN_TEST(test_sensors_not_asked_for_are_dropped);
  RUN_TEST(test_a_sensor_with_waiting_requests_is_kept);
  RUN_TEST(test_limits);
  RUN_TEST(test_cached_ops);
  RUN_TEST(test_storing_an_unknown_sensor_does_nothing);
  return UNITY_END();
}
