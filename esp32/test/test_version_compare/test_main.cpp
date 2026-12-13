#include <unity.h>

#include <VersionCompare.h>

void setUp() {}
void tearDown() {}

void test_higher_patch_is_newer()
{
  TEST_ASSERT_TRUE(isNewerVersion("v0.0.6", "v0.0.5"));
}

void test_higher_minor_beats_higher_patch()
{
  TEST_ASSERT_TRUE(isNewerVersion("v0.2.0", "v0.1.9"));
}

void test_higher_major_beats_higher_minor()
{
  TEST_ASSERT_TRUE(isNewerVersion("v2.0.0", "v1.99.99"));
}

void test_equal_versions_are_not_newer()
{
  TEST_ASSERT_FALSE(isNewerVersion("v0.0.5", "v0.0.5"));
}

void test_older_version_is_not_newer()
{
  TEST_ASSERT_FALSE(isNewerVersion("v0.0.4", "v0.0.5"));
  TEST_ASSERT_FALSE(isNewerVersion("v0.9.9", "v1.0.0"));
}

void test_compares_numerically_not_alphabetically()
{
  TEST_ASSERT_TRUE(isNewerVersion("v0.0.10", "v0.0.9"));
}

void test_v_prefix_is_optional_and_case_insensitive()
{
  TEST_ASSERT_TRUE(isNewerVersion("0.0.6", "v0.0.5"));
  TEST_ASSERT_TRUE(isNewerVersion("V0.0.6", "0.0.5"));
  TEST_ASSERT_FALSE(isNewerVersion("V0.0.5", "v0.0.5"));
}

void test_leading_whitespace_is_ignored()
{
  TEST_ASSERT_TRUE(isNewerVersion("  v0.0.6", "v0.0.5"));
}

void test_missing_parts_count_as_zero()
{
  TEST_ASSERT_FALSE(isNewerVersion("v1", "v1.0.0"));
  TEST_ASSERT_TRUE(isNewerVersion("v1.1", "v1.0.9"));
}

void test_null_input_is_not_newer()
{
  TEST_ASSERT_FALSE(isNewerVersion(nullptr, "v0.0.5"));
  TEST_ASSERT_FALSE(isNewerVersion("v0.0.5", nullptr));
}

void test_unparseable_version_is_treated_as_zero()
{
  TEST_ASSERT_FALSE(isNewerVersion("", "v0.0.1"));
  TEST_ASSERT_FALSE(isNewerVersion("latest", "v0.0.1"));
  TEST_ASSERT_TRUE(isNewerVersion("v0.0.1", "garbage"));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_higher_patch_is_newer);
  RUN_TEST(test_higher_minor_beats_higher_patch);
  RUN_TEST(test_higher_major_beats_higher_minor);
  RUN_TEST(test_equal_versions_are_not_newer);
  RUN_TEST(test_older_version_is_not_newer);
  RUN_TEST(test_compares_numerically_not_alphabetically);
  RUN_TEST(test_v_prefix_is_optional_and_case_insensitive);
  RUN_TEST(test_leading_whitespace_is_ignored);
  RUN_TEST(test_missing_parts_count_as_zero);
  RUN_TEST(test_null_input_is_not_newer);
  RUN_TEST(test_unparseable_version_is_treated_as_zero);
  return UNITY_END();
}
