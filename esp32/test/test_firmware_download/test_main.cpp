#include <unity.h>

#include <openssl/evp.h>

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include <DeviceProtocol.h>
#include <FirmwareDownload.h>

/** SHA-256 through OpenSSL, standing in for the ESP32's SHA2Builder. */
class OpenSslHasher : public Sha256Hasher
{
public:
  OpenSslHasher() : ctx_(EVP_MD_CTX_new()) { EVP_DigestInit_ex(ctx_, EVP_sha256(), nullptr); }
  ~OpenSslHasher() override { EVP_MD_CTX_free(ctx_); }

  void add(const uint8_t *data, size_t length) override { EVP_DigestUpdate(ctx_, data, length); }

  void finishHex(char (&hex)[65]) override
  {
    unsigned char digest[32];
    unsigned int length = 0;
    EVP_DigestFinal_ex(ctx_, digest, &length);
    for (size_t i = 0; i < 32; ++i)
    {
      std::snprintf(hex + i * 2, 3, "%02x", digest[i]);
    }
    hex[64] = '\0';
    finished = true;
  }

  bool finished = false;

private:
  EVP_MD_CTX *ctx_;
};

// SHA-256 of the three bytes "abc", from FIPS 180-2 appendix B.1.
static const char *kAbcSha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
static const char *kAbcSha256Upper = "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD";
static const char *kOtherSha256 = "0000000000000000000000000000000000000000000000000000000000000000";

static const uint8_t kA[] = {'a'};
static const uint8_t kBc[] = {'b', 'c'};
static const uint32_t kStallMs = 10000;

void setUp() {}
void tearDown() {}

// ===== Success =====

void test_a_matching_download_completes()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  TEST_ASSERT_TRUE(download.begin(3) == DownloadResult::Complete);
  TEST_ASSERT_TRUE(download.addChunk(kA, 1, 10));
  TEST_ASSERT_TRUE(download.wantsMoreData());
  TEST_ASSERT_TRUE(download.addChunk(kBc, 2, 20));
  TEST_ASSERT_FALSE(download.wantsMoreData());
  TEST_ASSERT_EQUAL_UINT32(3, download.received());
  TEST_ASSERT_EQUAL_UINT32(3, download.size());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::Complete);
}

void test_the_sha_compare_ignores_case()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256Upper, 3, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::Complete);
}

void test_a_download_without_a_content_length_can_begin()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  TEST_ASSERT_TRUE(download.begin(-1) == DownloadResult::Complete);
  TEST_ASSERT_TRUE(download.begin(0) == DownloadResult::Complete);
}

// ===== Missing hash =====

void test_a_missing_hash_refuses_to_begin_and_to_finish()
{
  const char *hashes[] = {nullptr, "", "ba7816bf",
                          // 64 characters, but the last one is not hex.
                          "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ag",
                          // 65 hex characters.
                          "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad0"};
  for (const char *hash : hashes)
  {
    OpenSslHasher hasher;
    FirmwareDownload download(hasher, hash, 3, 0, kStallMs);
    TEST_ASSERT_TRUE(download.begin(3) == DownloadResult::MissingSha256);
    download.addChunk(kA, 1, 10);
    download.addChunk(kBc, 2, 20);
    TEST_ASSERT_TRUE(download.finish() == DownloadResult::MissingSha256);
  }
}

// ===== Size mismatch =====

void test_a_content_length_other_than_the_size_refuses_to_begin()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  TEST_ASSERT_TRUE(download.begin(2) == DownloadResult::SizeMismatch);
  TEST_ASSERT_TRUE(download.begin(4) == DownloadResult::SizeMismatch);
}

void test_a_size_outside_an_app_slot_refuses_to_begin()
{
  OpenSslHasher hasher;
  FirmwareDownload empty(hasher, kAbcSha256, 0, 0, kStallMs);
  TEST_ASSERT_TRUE(empty.begin(-1) == DownloadResult::SizeMismatch);
  FirmwareDownload tooLarge(hasher, kAbcSha256, kMaxFirmwareBytes + 1, 0, kStallMs);
  TEST_ASSERT_TRUE(tooLarge.begin(-1) == DownloadResult::SizeMismatch);
  FirmwareDownload largest(hasher, kAbcSha256, kMaxFirmwareBytes, 0, kStallMs);
  TEST_ASSERT_TRUE(largest.begin(static_cast<int32_t>(kMaxFirmwareBytes)) == DownloadResult::Complete);
}

void test_a_short_download_is_a_size_mismatch()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 4, 0, kStallMs);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.wantsMoreData());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::SizeMismatch);
  TEST_ASSERT_FALSE(hasher.finished);
}

void test_a_chunk_past_the_size_is_refused()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 2, 0, kStallMs);
  TEST_ASSERT_TRUE(download.addChunk(kA, 1, 10));
  TEST_ASSERT_FALSE(download.addChunk(kBc, 2, 20));
  TEST_ASSERT_EQUAL_UINT32(1, download.received());
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::SizeMismatch);
}

// ===== Hash mismatch =====

void test_a_different_hash_is_a_mismatch()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kOtherSha256, 3, 0, kStallMs);
  TEST_ASSERT_TRUE(download.begin(3) == DownloadResult::Complete);
  download.addChunk(kA, 1, 10);
  download.addChunk(kBc, 2, 20);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

void test_corrupted_bytes_fail_the_hash_check()
{
  OpenSslHasher hasher;
  const uint8_t corrupted[] = {'a', 'b', 'd'};
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(corrupted, 3, 10);
  TEST_ASSERT_TRUE(download.finish() == DownloadResult::ShaMismatch);
}

// ===== Stalls =====

void test_a_download_stalls_after_the_timeout_with_no_data()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 1000, kStallMs);
  TEST_ASSERT_FALSE(download.stalled(11000));
  TEST_ASSERT_TRUE(download.stalled(11001));
}

void test_each_chunk_restarts_the_stall_timer()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  download.addChunk(kA, 1, 9000);
  TEST_ASSERT_FALSE(download.stalled(19000));
  TEST_ASSERT_TRUE(download.stalled(19001));
}

void test_an_empty_chunk_does_not_count_as_progress()
{
  OpenSslHasher hasher;
  FirmwareDownload download(hasher, kAbcSha256, 3, 0, kStallMs);
  TEST_ASSERT_TRUE(download.addChunk(kA, 0, 9000));
  TEST_ASSERT_TRUE(download.stalled(10001));
  TEST_ASSERT_EQUAL_UINT32(0, download.received());
}

void test_the_stall_timer_survives_millis_wraparound()
{
  OpenSslHasher hasher;
  const uint32_t nearWrap = UINT32_MAX - 2000;
  FirmwareDownload download(hasher, kAbcSha256, 3, nearWrap, kStallMs);
  TEST_ASSERT_FALSE(download.stalled(nearWrap + 5000));
  TEST_ASSERT_TRUE(download.stalled(nearWrap + 10001));
}

// ===== Progress events =====

void test_progress_is_sent_at_the_start_then_once_per_interval()
{
  ProgressThrottle throttle(500);
  TEST_ASSERT_TRUE(throttle.due(0, 100, 1000));
  TEST_ASSERT_FALSE(throttle.due(10, 100, 1200));
  TEST_ASSERT_FALSE(throttle.due(20, 100, 1499));
  TEST_ASSERT_TRUE(throttle.due(30, 100, 1500));
  TEST_ASSERT_FALSE(throttle.due(40, 100, 1600));
}

void test_progress_is_always_sent_at_the_end_and_only_once()
{
  ProgressThrottle throttle(500);
  TEST_ASSERT_TRUE(throttle.due(0, 100, 1000));
  TEST_ASSERT_TRUE(throttle.due(100, 100, 1001));
  TEST_ASSERT_FALSE(throttle.due(100, 100, 5000));
}

// ===== Messages =====

void test_result_messages()
{
  TEST_ASSERT_EQUAL_STRING("Update complete, restarting", downloadResultMessage(DownloadResult::Complete));
  TEST_ASSERT_EQUAL_STRING("The update has no valid SHA-256", downloadResultMessage(DownloadResult::MissingSha256));
  TEST_ASSERT_EQUAL_STRING("The firmware size does not match the update",
                           downloadResultMessage(DownloadResult::SizeMismatch));
  TEST_ASSERT_EQUAL_STRING("The firmware SHA-256 does not match the update",
                           downloadResultMessage(DownloadResult::ShaMismatch));
  TEST_ASSERT_EQUAL_STRING("The download stalled", downloadResultMessage(DownloadResult::Stalled));
}

void test_is_sha256_hex()
{
  TEST_ASSERT_TRUE(isSha256Hex(kAbcSha256));
  TEST_ASSERT_TRUE(isSha256Hex(kAbcSha256Upper));
  TEST_ASSERT_FALSE(isSha256Hex(nullptr));
  TEST_ASSERT_FALSE(isSha256Hex(""));
  TEST_ASSERT_FALSE(isSha256Hex("ba7816bf"));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_a_matching_download_completes);
  RUN_TEST(test_the_sha_compare_ignores_case);
  RUN_TEST(test_a_download_without_a_content_length_can_begin);
  RUN_TEST(test_a_missing_hash_refuses_to_begin_and_to_finish);
  RUN_TEST(test_a_content_length_other_than_the_size_refuses_to_begin);
  RUN_TEST(test_a_size_outside_an_app_slot_refuses_to_begin);
  RUN_TEST(test_a_short_download_is_a_size_mismatch);
  RUN_TEST(test_a_chunk_past_the_size_is_refused);
  RUN_TEST(test_a_different_hash_is_a_mismatch);
  RUN_TEST(test_corrupted_bytes_fail_the_hash_check);
  RUN_TEST(test_a_download_stalls_after_the_timeout_with_no_data);
  RUN_TEST(test_each_chunk_restarts_the_stall_timer);
  RUN_TEST(test_an_empty_chunk_does_not_count_as_progress);
  RUN_TEST(test_the_stall_timer_survives_millis_wraparound);
  RUN_TEST(test_progress_is_sent_at_the_start_then_once_per_interval);
  RUN_TEST(test_progress_is_always_sent_at_the_end_and_only_once);
  RUN_TEST(test_result_messages);
  RUN_TEST(test_is_sha256_hex);
  return UNITY_END();
}
