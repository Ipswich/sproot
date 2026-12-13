#include <unity.h>

#include <cstdint>
#include <set>

#include <I2cDeviceRegistry.h>

// A stand-in for an I2C driver such as Adafruit_ADS1115. `devicesOnBus` lists the addresses where a device answers.
static std::set<uint8_t> devicesOnBus;
static int beginCalls = 0;
static uint8_t lastBeginAddress = 0;
static int liveDrivers = 0;

class FakeDriver
{
public:
  FakeDriver() { liveDrivers++; }
  ~FakeDriver() { liveDrivers--; }

  bool begin(uint8_t address)
  {
    beginCalls++;
    lastBeginAddress = address;
    this->address = address;
    return devicesOnBus.count(address) > 0;
  }

  uint8_t address = 0;
};

static bool respondsOnBus(uint8_t address)
{
  return devicesOnBus.count(address) > 0;
}

void setUp()
{
  devicesOnBus.clear();
  beginCalls = 0;
  lastBeginAddress = 0;
  liveDrivers = 0;
}

void tearDown() {}

void test_starts_the_driver_at_the_requested_address()
{
  devicesOnBus = {0x4A};
  I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
  FakeDriver *driver = registry.get(0x4A);
  TEST_ASSERT_NOT_NULL(driver);
  TEST_ASSERT_EQUAL_HEX8(0x4A, lastBeginAddress);
  TEST_ASSERT_EQUAL_HEX8(0x4A, driver->address);
}

void test_each_address_gets_its_own_driver()
{
  devicesOnBus = {0x48, 0x4B};
  I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
  FakeDriver *first = registry.get(0x48);
  FakeDriver *second = registry.get(0x4B);
  TEST_ASSERT_NOT_NULL(first);
  TEST_ASSERT_NOT_NULL(second);
  TEST_ASSERT_TRUE(first != second);
  TEST_ASSERT_EQUAL_HEX8(0x48, first->address);
  TEST_ASSERT_EQUAL_HEX8(0x4B, second->address);
  TEST_ASSERT_EQUAL_UINT(2, registry.size());
}

void test_reuses_the_driver_while_the_device_answers()
{
  devicesOnBus = {0x49};
  I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
  FakeDriver *first = registry.get(0x49);
  FakeDriver *again = registry.get(0x49);
  TEST_ASSERT_TRUE(first == again);
  TEST_ASSERT_EQUAL_INT(1, beginCalls);
}

void test_returns_null_when_no_device_starts()
{
  I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
  TEST_ASSERT_NULL(registry.get(0x48));
  TEST_ASSERT_EQUAL_UINT(0, registry.size());
  TEST_ASSERT_EQUAL_INT(0, liveDrivers);
}

void test_replaces_the_driver_when_the_device_stops_answering()
{
  devicesOnBus = {0x48};
  I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
  registry.get(0x48);

  devicesOnBus.clear();
  TEST_ASSERT_NULL(registry.get(0x48));
  TEST_ASSERT_EQUAL_UINT(0, registry.size());
  TEST_ASSERT_EQUAL_INT(0, liveDrivers);

  devicesOnBus = {0x48};
  TEST_ASSERT_NOT_NULL(registry.get(0x48));
  TEST_ASSERT_EQUAL_INT(3, beginCalls);
  TEST_ASSERT_EQUAL_INT(1, liveDrivers);
}

void test_deletes_its_drivers_when_destroyed()
{
  devicesOnBus = {0x48, 0x49};
  {
    I2cDeviceRegistry<FakeDriver> registry(respondsOnBus);
    registry.get(0x48);
    registry.get(0x49);
    TEST_ASSERT_EQUAL_INT(2, liveDrivers);
  }
  TEST_ASSERT_EQUAL_INT(0, liveDrivers);
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_starts_the_driver_at_the_requested_address);
  RUN_TEST(test_each_address_gets_its_own_driver);
  RUN_TEST(test_reuses_the_driver_while_the_device_answers);
  RUN_TEST(test_returns_null_when_no_device_starts);
  RUN_TEST(test_replaces_the_driver_when_the_device_stops_answering);
  RUN_TEST(test_deletes_its_drivers_when_destroyed);
  return UNITY_END();
}
