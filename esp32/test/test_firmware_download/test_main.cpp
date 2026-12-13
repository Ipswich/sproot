#include <unity.h>

#include <cstdint>
#include <cstring>
#include <string>

#include <FirmwareDownload.h>

// SHA-256 of the three bytes "abc", from FIPS 180-2 appendix B.1.
static const char *kAbcSha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
static const char *kAbcSha256Upper = "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD";
static const char *kOtherSha256 = "0000000000000000000000000000000000000000000000000000000000000000";

/**
 * Stands in for the ESP32's SHA-256. It knows one test vector: when the bytes it was given are exactly "abc"
 * it returns their real digest, and for anything else it returns a digest that matches nothing.
 */
class TestVectorHasher : public Sha256Hasher
{
public:
  void add(const uint8_t *data, size_t length) override { bytes.append(reinterpret_cast<const char *>(data), length); }

  void finishHex(char (&hex)[65]) override
  {
    const char *digest = bytes == "abc" ? kAbcSha256 : "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    std::memcpy(hex, digest, 65);
  }

  std::string bytes;
};

static const uint8_t kA[] = {'a'};
static const uint8_t kBc[] = {'b', 'c'};
static const uint32_t kStallMs = 10000;

void setUp() {}
void tearDown() {}

// ===== Finishing a download =====

void test_complete_download_with_known_length()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  TEST_ASSERT_TRUE(download.wantsMoreData());
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_FALSE(download.wantsMoreData());
  TEST_ASSERT_EQUAL_UINT(3, download.received());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::Complete);
  TEST_ASSERT_EQUAL_STRING("abc", hasher.bytes.c_str());
}

void test_sha_compare_ignores_case()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256Upper, 3, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::Complete);
}

void test_sha_mismatch()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kOtherSha256, 3, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

void test_corrupted_bytes_fail_the_sha_check()
{
  TestVectorHasher hasher;
  const uint8_t corrupted[] = {'a', 'b', 'd'};
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(corrupted, 3, 10);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

void test_malformed_expected_sha_never_matches()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, "ba7816bf", 3, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

void test_short_download_is_a_size_mismatch()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 4, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.wantsMoreData());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::SizeMismatch);
}

void test_long_download_is_a_size_mismatch()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 2, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_FALSE(download.wantsMoreData());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::SizeMismatch);
}

// ===== Unknown content length =====

void test_unknown_length_keeps_wanting_data_and_checks_only_the_sha()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, -1, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.wantsMoreData());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::Complete);
}

void test_unknown_length_with_bad_sha_fails()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kOtherSha256, 0, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

void test_empty_download_of_unknown_length_is_a_size_mismatch()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, -1, 0, kStallMs);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::SizeMismatch);
}

// ===== Stalls =====

void test_stalls_after_the_timeout_with_no_data()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 1000, kStallMs);
  TEST_ASSERT_FALSE(download.stalled(11000));
  TEST_ASSERT_TRUE(download.stalled(11001));
}

void test_each_chunk_restarts_the_stall_timer()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(kA, 1, 9000);
  TEST_ASSERT_FALSE(download.stalled(19000));
  TEST_ASSERT_TRUE(download.stalled(19001));
}

void test_empty_chunk_does_not_count_as_progress()
{
  TestVectorHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(kA, 0, 9000);
  TEST_ASSERT_TRUE(download.stalled(10001));
  TEST_ASSERT_EQUAL_UINT(0, download.received());
}

void test_stall_timer_survives_millis_wraparound()
{
  TestVectorHasher hasher;
  const uint32_t nearWrap = UINT32_MAX - 2000;
  FirmwareDownload download(hasher, kAbcSha256, 3, nearWrap, kStallMs);
  TEST_ASSERT_FALSE(download.stalled(nearWrap + 5000));
  TEST_ASSERT_TRUE(download.stalled(nearWrap + 10001));
}

// ===== Manifest =====

void test_accepts_a_valid_manifest()
{
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, "/api/v2/subcontrollers/firmware/esp32/binary", "v1.0.0") ==
                   ManifestError::None);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256Upper, "/firmware.bin", "v1.0.0") == ManifestError::None);
}

void test_rejects_a_missing_version()
{
  TEST_ASSERT_TRUE(checkManifest("", kAbcSha256, "/firmware.bin", "v1.0.0") == ManifestError::MissingVersion);
  TEST_ASSERT_TRUE(checkManifest(nullptr, kAbcSha256, "/firmware.bin", "v1.0.0") == ManifestError::MissingVersion);
}

void test_rejects_a_bad_sha()
{
  TEST_ASSERT_TRUE(checkManifest("1.2.3", "", "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", nullptr, "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", "ba7816bf", "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
  // 64 characters, but the last one is not hex.
  TEST_ASSERT_TRUE(checkManifest("1.2.3", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ag",
                                 "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
  // 65 hex characters.
  TEST_ASSERT_TRUE(checkManifest("1.2.3", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad0",
                                 "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
}

void test_rejects_a_bad_path()
{
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, "", "v1.0.0") == ManifestError::InvalidPath);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, nullptr, "v1.0.0") == ManifestError::InvalidPath);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, "firmware.bin", "v1.0.0") == ManifestError::InvalidPath);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, "http://other/firmware.bin", "v1.0.0") == ManifestError::InvalidPath);
  TEST_ASSERT_TRUE(checkManifest("1.2.3", kAbcSha256, "/firm ware.bin", "v1.0.0") == ManifestError::InvalidPath);
}

void test_rejects_a_version_that_is_not_newer()
{
  TEST_ASSERT_TRUE(checkManifest("1.0.0", kAbcSha256, "/firmware.bin", "v1.0.0") == ManifestError::NotNewer);
  TEST_ASSERT_TRUE(checkManifest("0.9.9", kAbcSha256, "/firmware.bin", "v1.0.0") == ManifestError::NotNewer);
  TEST_ASSERT_TRUE(checkManifest("v1.0.1", kAbcSha256, "/firmware.bin", "v1.0.0") == ManifestError::None);
}

void test_field_errors_are_reported_before_the_version_comparison()
{
  TEST_ASSERT_TRUE(checkManifest("0.1.0", "", "/firmware.bin", "v1.0.0") == ManifestError::InvalidSha256);
  TEST_ASSERT_TRUE(checkManifest("0.1.0", kAbcSha256, "", "v1.0.0") == ManifestError::InvalidPath);
}

// ===== Update host =====

void test_accepts_update_hosts_the_server_sends()
{
  TEST_ASSERT_TRUE(isValidUpdateHost("sproot.local"));
  TEST_ASSERT_TRUE(isValidUpdateHost("sproot.local:3000"));
  TEST_ASSERT_TRUE(isValidUpdateHost("192.168.1.20:80"));
  TEST_ASSERT_TRUE(isValidUpdateHost("[fe80::1]:80"));
  TEST_ASSERT_TRUE(isValidUpdateHost("green_house-1"));
}

void test_rejects_update_hosts_that_would_change_the_url()
{
  TEST_ASSERT_FALSE(isValidUpdateHost(""));
  TEST_ASSERT_FALSE(isValidUpdateHost(nullptr));
  TEST_ASSERT_FALSE(isValidUpdateHost("sproot.local/evil"));
  TEST_ASSERT_FALSE(isValidUpdateHost("user@sproot.local"));
  TEST_ASSERT_FALSE(isValidUpdateHost("sproot local"));
  TEST_ASSERT_FALSE(isValidUpdateHost("sproot.local?x=1"));
}

void test_rejects_update_hosts_over_255_characters()
{
  std::string longest(255, 'a');
  TEST_ASSERT_TRUE(isValidUpdateHost(longest.c_str()));
  TEST_ASSERT_FALSE(isValidUpdateHost((longest + "a").c_str()));
}

void test_manifest_error_messages()
{
  TEST_ASSERT_EQUAL_STRING("Manifest has no version", manifestErrorMessage(ManifestError::MissingVersion));
  TEST_ASSERT_EQUAL_STRING("Manifest sha256 is not 64 hex characters",
                           manifestErrorMessage(ManifestError::InvalidSha256));
  TEST_ASSERT_EQUAL_STRING("Manifest path must start with / and contain no spaces",
                           manifestErrorMessage(ManifestError::InvalidPath));
  TEST_ASSERT_EQUAL_STRING("Device already has the latest firmware", manifestErrorMessage(ManifestError::NotNewer));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_complete_download_with_known_length);
  RUN_TEST(test_sha_compare_ignores_case);
  RUN_TEST(test_sha_mismatch);
  RUN_TEST(test_corrupted_bytes_fail_the_sha_check);
  RUN_TEST(test_malformed_expected_sha_never_matches);
  RUN_TEST(test_short_download_is_a_size_mismatch);
  RUN_TEST(test_long_download_is_a_size_mismatch);
  RUN_TEST(test_unknown_length_keeps_wanting_data_and_checks_only_the_sha);
  RUN_TEST(test_unknown_length_with_bad_sha_fails);
  RUN_TEST(test_empty_download_of_unknown_length_is_a_size_mismatch);
  RUN_TEST(test_stalls_after_the_timeout_with_no_data);
  RUN_TEST(test_each_chunk_restarts_the_stall_timer);
  RUN_TEST(test_empty_chunk_does_not_count_as_progress);
  RUN_TEST(test_stall_timer_survives_millis_wraparound);
  RUN_TEST(test_accepts_a_valid_manifest);
  RUN_TEST(test_rejects_a_missing_version);
  RUN_TEST(test_rejects_a_bad_sha);
  RUN_TEST(test_rejects_a_bad_path);
  RUN_TEST(test_rejects_a_version_that_is_not_newer);
  RUN_TEST(test_field_errors_are_reported_before_the_version_comparison);
  RUN_TEST(test_accepts_update_hosts_the_server_sends);
  RUN_TEST(test_rejects_update_hosts_that_would_change_the_url);
  RUN_TEST(test_rejects_update_hosts_over_255_characters);
  RUN_TEST(test_manifest_error_messages);
  return UNITY_END();
}
