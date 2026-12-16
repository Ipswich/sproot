#include <unity.h>

#include <vector>

#include <OutputFailsafe.h>

void setUp() {}
void tearDown() {}

static bool contains(const std::vector<FailsafeWrite> &writes, uint8_t address, uint8_t pin, uint8_t value)
{
  for (const FailsafeWrite &write : writes)
  {
    if (write.address == address && write.pin == pin && write.value == value)
    {
      return true;
    }
  }
  return false;
}

void test_nothing_is_due_before_the_timeout()
{
  OutputFailsafe failsafe(1000);
  failsafe.set(0x40, 0, false, 0);
  TEST_ASSERT_EQUAL(0, failsafe.due(1000 + kFailsafeTimeoutMs - 1).size());
  TEST_ASSERT_FALSE(failsafe.engaged());
}

void test_every_channel_with_a_value_is_due_after_the_timeout()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 0);
  failsafe.set(0x40, 1, false, 75);
  failsafe.set(0x41, 15, true, 0);
  std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs);
  TEST_ASSERT_TRUE(failsafe.engaged());
  TEST_ASSERT_EQUAL(2, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 0, 0));
  TEST_ASSERT_TRUE(contains(writes, 0x40, 1, 75));
}

void test_a_message_from_sproot_restarts_the_timeout()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 0);
  failsafe.heard(50000);
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs + 1000).size());
  TEST_ASSERT_EQUAL(1, failsafe.due(50000 + kFailsafeTimeoutMs).size());
}

void test_a_write_stays_due_until_it_is_applied()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 0);
  failsafe.set(0x40, 1, false, 100);
  failsafe.due(kFailsafeTimeoutMs);
  failsafe.applied(0x40, 0);
  std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs + 1000);
  TEST_ASSERT_EQUAL(1, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 1, 100));
  failsafe.applied(0x40, 1);
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs + 2000).size());
  TEST_ASSERT_TRUE(failsafe.engaged());
}

void test_hearing_from_sproot_ends_the_failsafe()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 0);
  failsafe.due(kFailsafeTimeoutMs);
  failsafe.heard(kFailsafeTimeoutMs + 500);
  TEST_ASSERT_FALSE(failsafe.engaged());
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs + 1000).size());
}

void test_holding_removes_a_channel()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 0);
  failsafe.set(0x40, 0, true, 0);
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs).size());
}

void test_a_chip_reset_during_the_failsafe_makes_its_channels_due_again()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 20);
  failsafe.set(0x41, 0, false, 30);
  for (const FailsafeWrite &write : failsafe.due(kFailsafeTimeoutMs))
  {
    failsafe.applied(write.address, write.pin);
  }
  failsafe.chipReset(0x40);
  std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs + 1000);
  TEST_ASSERT_EQUAL(1, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 0, 20));
}

void test_a_chip_reset_outside_the_failsafe_is_ignored()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 20);
  failsafe.chipReset(0x40);
  TEST_ASSERT_EQUAL(0, failsafe.due(1000).size());
}

void test_the_timeout_survives_millis_wrapping()
{
  OutputFailsafe failsafe(0xffffff00);
  failsafe.set(0x40, 0, false, 0);
  TEST_ASSERT_EQUAL(0, failsafe.due(0x100).size());
  TEST_ASSERT_EQUAL(1, failsafe.due(0xffffff00 + kFailsafeTimeoutMs).size());
}

void test_reset_detection_reads_the_sleep_bit()
{
  TEST_ASSERT_TRUE(pca9685HasReset(0x11));
  TEST_ASSERT_TRUE(pca9685HasReset(0x10));
  TEST_ASSERT_FALSE(pca9685HasReset(0xa1));
  TEST_ASSERT_FALSE(pca9685HasReset(0x00));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_nothing_is_due_before_the_timeout);
  RUN_TEST(test_every_channel_with_a_value_is_due_after_the_timeout);
  RUN_TEST(test_a_message_from_sproot_restarts_the_timeout);
  RUN_TEST(test_a_write_stays_due_until_it_is_applied);
  RUN_TEST(test_hearing_from_sproot_ends_the_failsafe);
  RUN_TEST(test_holding_removes_a_channel);
  RUN_TEST(test_a_chip_reset_during_the_failsafe_makes_its_channels_due_again);
  RUN_TEST(test_a_chip_reset_outside_the_failsafe_is_ignored);
  RUN_TEST(test_the_timeout_survives_millis_wrapping);
  RUN_TEST(test_reset_detection_reads_the_sleep_bit);
  return UNITY_END();
}
