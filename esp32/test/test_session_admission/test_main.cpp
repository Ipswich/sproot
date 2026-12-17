#include <unity.h>

#include <algorithm>
#include <vector>

#include <SessionAdmission.h>

void setUp() {}
void tearDown() {}

static const uint32_t kSproot = 0x0a000002;
static const uint32_t kOther = 0x0a000063;
static const uint32_t kThird = 0x0a000064;

static void assertCloses(const AdmissionPlan &plan, std::vector<uint32_t> expected)
{
  TEST_ASSERT_EQUAL(expected.size(), plan.close.size());
  for (size_t i = 0; i < expected.size(); ++i)
  {
    TEST_ASSERT_EQUAL_UINT32(expected[i], plan.close[i]);
  }
}

void test_a_free_slot_admits_without_closing_anything()
{
  AdmissionPlan plan = planAdmission({{1, kOther, false}}, kSproot, 3);
  TEST_ASSERT_TRUE(plan.admit);
  assertCloses(plan, {});
}

void test_a_peer_keeps_one_unconfirmed_connection()
{
  AdmissionPlan plan = planAdmission({{1, kOther, false}, {2, kSproot, false}}, kOther, 3);
  TEST_ASSERT_TRUE(plan.admit);
  assertCloses(plan, {1});
}

void test_a_peer_flooding_connections_holds_one_slot()
{
  std::vector<OpenConnection> open = {{1, kSproot, true}};
  for (uint32_t id = 10; id < 20; ++id)
  {
    AdmissionPlan plan = planAdmission(open, kOther, 3);
    TEST_ASSERT_TRUE(plan.admit);
    for (uint32_t closed : plan.close)
    {
      open.erase(std::remove_if(open.begin(), open.end(),
                                [closed](const OpenConnection &c) { return c.clientId == closed; }),
                 open.end());
    }
    open.push_back({id, kOther, false});
    TEST_ASSERT_EQUAL(2, open.size());
  }
  AdmissionPlan sproot = planAdmission(open, kSproot, 3);
  TEST_ASSERT_TRUE_MESSAGE(sproot.admit, "Sproot still gets a slot while one peer floods");
  assertCloses(sproot, {});
}

void test_a_peer_never_closes_its_own_confirmed_session()
{
  AdmissionPlan plan = planAdmission({{1, kSproot, true}}, kSproot, 3);
  TEST_ASSERT_TRUE_MESSAGE(plan.admit, "Sproot reconnecting while its old session lingers");
  assertCloses(plan, {});
}

void test_a_full_house_evicts_the_oldest_unconfirmed_connection()
{
  AdmissionPlan plan = planAdmission({{1, kSproot, true}, {2, kOther, false}, {3, kThird, false}}, 0x0a000065, 3);
  TEST_ASSERT_TRUE(plan.admit);
  assertCloses(plan, {2});
}

void test_eviction_skips_confirmed_sessions()
{
  AdmissionPlan plan = planAdmission({{1, kSproot, true}, {2, kOther, false}}, kThird, 2);
  TEST_ASSERT_TRUE(plan.admit);
  assertCloses(plan, {2});
}

void test_a_connection_is_refused_when_every_slot_is_confirmed()
{
  AdmissionPlan plan = planAdmission({{1, kSproot, true}, {2, kOther, true}}, kThird, 2);
  TEST_ASSERT_FALSE(plan.admit);
  assertCloses(plan, {});
}

void test_closing_the_peer_s_old_attempt_can_free_the_slot_it_needs()
{
  AdmissionPlan plan = planAdmission({{1, kSproot, true}, {2, kOther, false}, {3, kThird, false}}, kThird, 3);
  TEST_ASSERT_TRUE(plan.admit);
  assertCloses(plan, {3});
}

int main()
{
  UNITY_BEGIN();
  RUN_TEST(test_a_free_slot_admits_without_closing_anything);
  RUN_TEST(test_a_peer_keeps_one_unconfirmed_connection);
  RUN_TEST(test_a_peer_flooding_connections_holds_one_slot);
  RUN_TEST(test_a_peer_never_closes_its_own_confirmed_session);
  RUN_TEST(test_a_full_house_evicts_the_oldest_unconfirmed_connection);
  RUN_TEST(test_eviction_skips_confirmed_sessions);
  RUN_TEST(test_a_connection_is_refused_when_every_slot_is_confirmed);
  RUN_TEST(test_closing_the_peer_s_old_attempt_can_free_the_slot_it_needs);
  return UNITY_END();
}
