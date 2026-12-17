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

void test_set_reports_whether_the_value_changed()
{
  OutputFailsafe failsafe(0);
  TEST_ASSERT_TRUE(failsafe.set(0x40, 0, false, 20));
  TEST_ASSERT_FALSE_MESSAGE(failsafe.set(0x40, 0, false, 20), "Sproot sends every value again on each reconnect");
  TEST_ASSERT_TRUE(failsafe.set(0x40, 0, false, 21));
  TEST_ASSERT_TRUE(failsafe.set(0x40, 0, true, 0));
  TEST_ASSERT_FALSE(failsafe.set(0x40, 0, true, 0));
  TEST_ASSERT_FALSE_MESSAGE(failsafe.set(0x41, 3, true, 0), "holding a channel with no value changes nothing");
}

void test_saved_values_are_restored_after_a_restart()
{
  OutputFailsafe before(0);
  before.set(0x40, 0, false, 0);
  before.set(0x40, 15, false, 100);
  before.set(0x7f, 7, false, 55);
  before.set(0x41, 1, false, 30);
  before.set(0x41, 1, true, 0);
  std::vector<uint8_t> saved = before.save();

  OutputFailsafe after(0);
  TEST_ASSERT_TRUE(after.restore(saved.data(), saved.size()));
  std::vector<FailsafeWrite> writes = after.due(kFailsafeTimeoutMs);
  TEST_ASSERT_EQUAL(3, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 0, 0));
  TEST_ASSERT_TRUE(contains(writes, 0x40, 15, 100));
  TEST_ASSERT_TRUE(contains(writes, 0x7f, 7, 55));
  TEST_ASSERT_EQUAL_UINT8_ARRAY(saved.data(), after.save().data(), saved.size());
}

void test_restored_values_wait_for_the_timeout_from_boot()
{
  OutputFailsafe before(0);
  before.set(0x40, 0, false, 0);
  std::vector<uint8_t> saved = before.save();

  OutputFailsafe after(0);
  after.restore(saved.data(), saved.size());
  TEST_ASSERT_EQUAL(0, after.due(kFailsafeTimeoutMs - 1).size());
  after.heard(5000);
  TEST_ASSERT_EQUAL(0, after.due(kFailsafeTimeoutMs).size());
  TEST_ASSERT_EQUAL(1, after.due(5000 + kFailsafeTimeoutMs).size());
}

void test_restoring_while_engaged_makes_every_value_due()
{
  OutputFailsafe source(0);
  source.set(0x40, 2, false, 40);
  std::vector<uint8_t> saved = source.save();

  OutputFailsafe failsafe(0);
  failsafe.due(kFailsafeTimeoutMs);
  TEST_ASSERT_TRUE(failsafe.engaged());
  failsafe.restore(saved.data(), saved.size());
  std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs + 1);
  TEST_ASSERT_EQUAL(1, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 2, 40));
}

void test_an_empty_set_saves_and_restores()
{
  OutputFailsafe failsafe(0);
  std::vector<uint8_t> saved = failsafe.save();
  TEST_ASSERT_EQUAL(1, saved.size());
  OutputFailsafe after(0);
  TEST_ASSERT_TRUE(after.restore(saved.data(), saved.size()));
  TEST_ASSERT_EQUAL(0, after.due(kFailsafeTimeoutMs).size());
}

void test_unreadable_saved_data_is_rejected_whole()
{
  const uint8_t good[] = {1, 0x40, 0, 20};
  const uint8_t wrongFormat[] = {2, 0x40, 0, 20};
  const uint8_t truncated[] = {1, 0x40, 0, 20, 0x41};
  const uint8_t badAddress[] = {1, 0x40, 0, 20, 0x3f, 0, 20};
  const uint8_t badPin[] = {1, 0x40, 0, 20, 0x40, 16, 20};
  const uint8_t badValue[] = {1, 0x40, 0, 20, 0x40, 1, 101};
  const struct
  {
    const uint8_t *data;
    size_t length;
  } rejected[] = {{wrongFormat, sizeof(wrongFormat)}, {truncated, sizeof(truncated)},
                  {badAddress, sizeof(badAddress)},   {badPin, sizeof(badPin)},
                  {badValue, sizeof(badValue)},       {good, 0},
                  {nullptr, 4}};
  for (const auto &data : rejected)
  {
    OutputFailsafe failsafe(0);
    failsafe.set(0x50, 9, false, 77);
    TEST_ASSERT_FALSE(failsafe.restore(data.data, data.length));
    std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs);
    TEST_ASSERT_EQUAL_MESSAGE(1, writes.size(), "a rejected restore keeps the values already set");
    TEST_ASSERT_TRUE(contains(writes, 0x50, 9, 77));
  }

  OutputFailsafe failsafe(0);
  TEST_ASSERT_TRUE(failsafe.restore(good, sizeof(good)));
  TEST_ASSERT_TRUE(contains(failsafe.due(kFailsafeTimeoutMs), 0x40, 0, 20));
}

void test_clear_removes_every_value()
{
  OutputFailsafe failsafe(0);
  TEST_ASSERT_FALSE_MESSAGE(failsafe.clear(), "clearing with no values changes nothing");
  failsafe.set(0x40, 0, false, 10);
  failsafe.set(0x7f, 15, false, 90);
  TEST_ASSERT_TRUE(failsafe.clear());
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs).size());
  TEST_ASSERT_EQUAL_MESSAGE(1, failsafe.save().size(), "a cleared set saves as empty");
  TEST_ASSERT_FALSE(failsafe.clear());
}

void test_clear_then_set_keeps_only_the_values_sent_again()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 10);
  failsafe.set(0x40, 1, false, 20);
  failsafe.clear();
  TEST_ASSERT_TRUE(failsafe.set(0x40, 1, false, 20));
  std::vector<FailsafeWrite> writes = failsafe.due(kFailsafeTimeoutMs);
  TEST_ASSERT_EQUAL(1, writes.size());
  TEST_ASSERT_TRUE(contains(writes, 0x40, 1, 20));
}

void test_clear_drops_writes_that_were_due()
{
  OutputFailsafe failsafe(0);
  failsafe.set(0x40, 0, false, 10);
  TEST_ASSERT_EQUAL(1, failsafe.due(kFailsafeTimeoutMs).size());
  failsafe.clear();
  TEST_ASSERT_EQUAL(0, failsafe.due(kFailsafeTimeoutMs + 1000).size());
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
  RUN_TEST(test_set_reports_whether_the_value_changed);
  RUN_TEST(test_saved_values_are_restored_after_a_restart);
  RUN_TEST(test_restored_values_wait_for_the_timeout_from_boot);
  RUN_TEST(test_restoring_while_engaged_makes_every_value_due);
  RUN_TEST(test_an_empty_set_saves_and_restores);
  RUN_TEST(test_unreadable_saved_data_is_rejected_whole);
  RUN_TEST(test_clear_removes_every_value);
  RUN_TEST(test_clear_then_set_keeps_only_the_values_sent_again);
  RUN_TEST(test_clear_drops_writes_that_were_due);
  return UNITY_END();
}
