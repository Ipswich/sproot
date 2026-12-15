#include <unity.h>

#include <openssl/evp.h>

#include <cstdint>
#include <cstdio>

#include <DeviceProtocol.h>
#include <FirmwareUpload.h>

/** SHA-256 through OpenSSL, standing in for the ESP32's SHA2Builder. */
class OpenSslHasher : public Sha256Hasher
{
public:
  OpenSslHasher() : ctx_(EVP_MD_CTX_new()) { reset(); }
  ~OpenSslHasher() override { EVP_MD_CTX_free(ctx_); }

  void reset() override
  {
    EVP_DigestInit_ex(ctx_, EVP_sha256(), nullptr);
    resets++;
  }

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
    finishes++;
  }

  int resets = 0;
  int finishes = 0;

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
static const uint32_t kSession = 7;

void setUp() {}
void tearDown() {}

static void beginAbc(FirmwareUpload &upload, const char *sha256 = kAbcSha256, uint32_t size = 3)
{
  bool replaced = true;
  TEST_ASSERT_TRUE(upload.begin(kSession, size, sha256, 0, replaced) == UpdateResult::Ok);
  TEST_ASSERT_FALSE(replaced);
}

static void send(FirmwareUpload &upload, uint32_t offset, const uint8_t *data, size_t length, uint32_t now)
{
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, offset, length) == UpdateResult::Ok);
  upload.addChunk(data, length, now);
}

// ===== Success =====

void test_a_matching_image_completes()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  TEST_ASSERT_TRUE(upload.active());
  send(upload, 0, kA, 1, 10);
  send(upload, 1, kBc, 2, 20);
  TEST_ASSERT_EQUAL_UINT32(3, upload.received());
  TEST_ASSERT_EQUAL_UINT32(3, upload.size());
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::Ok);
  TEST_ASSERT_FALSE(upload.active());
}

void test_the_sha_compare_ignores_case()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload, kAbcSha256Upper);
  send(upload, 0, kA, 1, 10);
  send(upload, 1, kBc, 2, 20);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::Ok);
}

void test_a_new_update_after_a_finished_one_starts_a_new_hash()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload, kOtherSha256);
  send(upload, 0, kA, 1, 10);
  send(upload, 1, kBc, 2, 20);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::ShaMismatch);

  beginAbc(upload);
  send(upload, 0, kA, 1, 30);
  send(upload, 1, kBc, 2, 40);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::Ok);
  TEST_ASSERT_EQUAL(3, hasher.resets);
}

// ===== Missing hash =====

void test_a_missing_hash_refuses_to_begin()
{
  const char *hashes[] = {nullptr, "", "ba7816bf",
                          // 64 characters, but the last one is not hex.
                          "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ag",
                          // 65 hex characters.
                          "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad0"};
  for (const char *hash : hashes)
  {
    OpenSslHasher hasher;
    FirmwareUpload upload(hasher, kStallMs);
    bool replaced = false;
    TEST_ASSERT_TRUE(upload.begin(kSession, 3, hash, 0, replaced) == UpdateResult::MissingSha256);
    TEST_ASSERT_FALSE(upload.active());
  }
}

// ===== Size mismatch =====

void test_a_size_outside_an_app_slot_refuses_to_begin()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  bool replaced = false;
  TEST_ASSERT_TRUE(upload.begin(kSession, 0, kAbcSha256, 0, replaced) == UpdateResult::SizeMismatch);
  TEST_ASSERT_TRUE(upload.begin(kSession, kMaxFirmwareBytes + 1, kAbcSha256, 0, replaced) ==
                   UpdateResult::SizeMismatch);
  TEST_ASSERT_FALSE(upload.active());
  TEST_ASSERT_TRUE(upload.begin(kSession, kMaxFirmwareBytes, kAbcSha256, 0, replaced) == UpdateResult::Ok);
}

void test_finishing_a_short_image_is_a_size_mismatch()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload, kAbcSha256, 4);
  send(upload, 0, kA, 1, 10);
  send(upload, 1, kBc, 2, 20);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::SizeMismatch);
  TEST_ASSERT_EQUAL(0, hasher.finishes);
  TEST_ASSERT_FALSE(upload.active());
}

void test_a_chunk_past_the_size_is_refused()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload, kAbcSha256, 2);
  send(upload, 0, kA, 1, 10);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 1, 2) == UpdateResult::SizeMismatch);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 1, 0) == UpdateResult::SizeMismatch);
  TEST_ASSERT_EQUAL_UINT32(1, upload.received());
}

// ===== Hash mismatch =====

void test_a_different_hash_is_a_mismatch()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload, kOtherSha256);
  send(upload, 0, kA, 1, 10);
  send(upload, 1, kBc, 2, 20);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::ShaMismatch);
  TEST_ASSERT_FALSE(upload.active());
}

void test_corrupted_bytes_fail_the_hash_check()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  const uint8_t corrupted[] = {'a', 'b', 'd'};
  beginAbc(upload);
  send(upload, 0, corrupted, 3, 10);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::ShaMismatch);
}

// ===== Order and sessions =====

void test_chunks_must_continue_where_the_last_one_ended()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 1, 1) == UpdateResult::WrongOffset);
  send(upload, 0, kA, 1, 10);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 0, 1) == UpdateResult::WrongOffset);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 2, 1) == UpdateResult::WrongOffset);
}

void test_chunks_and_end_need_an_update_on_this_session()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 0, 1) == UpdateResult::NotStarted);
  TEST_ASSERT_TRUE(upload.finish(kSession) == UpdateResult::NotStarted);
  beginAbc(upload);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession + 1, 0, 1) == UpdateResult::NotStarted);
  TEST_ASSERT_TRUE(upload.finish(kSession + 1) == UpdateResult::NotStarted);
  TEST_ASSERT_TRUE(upload.active());
}

void test_a_second_begin_on_the_same_session_is_busy()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  send(upload, 0, kA, 1, 10);
  bool replaced = true;
  TEST_ASSERT_TRUE(upload.begin(kSession, 3, kAbcSha256, 20, replaced) == UpdateResult::Busy);
  TEST_ASSERT_FALSE(replaced);
  TEST_ASSERT_EQUAL_UINT32(1, upload.received());
}

void test_a_begin_from_a_new_session_replaces_an_abandoned_update()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  send(upload, 0, kA, 1, 10);
  bool replaced = false;
  TEST_ASSERT_TRUE(upload.begin(kSession + 1, 3, kAbcSha256, 20, replaced) == UpdateResult::Ok);
  TEST_ASSERT_TRUE(replaced);
  TEST_ASSERT_EQUAL_UINT32(0, upload.received());
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 1, 2) == UpdateResult::NotStarted);
  TEST_ASSERT_TRUE(upload.checkChunk(kSession + 1, 0, 1) == UpdateResult::Ok);
}

void test_abort_ends_the_update()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  upload.abort();
  TEST_ASSERT_FALSE(upload.active());
  TEST_ASSERT_TRUE(upload.checkChunk(kSession, 0, 1) == UpdateResult::NotStarted);
}

// ===== Stalls =====

void test_an_update_stalls_after_the_timeout_with_no_chunk()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  TEST_ASSERT_FALSE(upload.stalled(50000));
  bool replaced = false;
  upload.begin(kSession, 3, kAbcSha256, 1000, replaced);
  TEST_ASSERT_FALSE(upload.stalled(11000));
  TEST_ASSERT_TRUE(upload.stalled(11001));
}

void test_each_chunk_restarts_the_stall_timer()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  send(upload, 0, kA, 1, 9000);
  TEST_ASSERT_FALSE(upload.stalled(19000));
  TEST_ASSERT_TRUE(upload.stalled(19001));
}

void test_the_stall_timer_survives_millis_wraparound()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  const uint32_t nearWrap = UINT32_MAX - 2000;
  bool replaced = false;
  upload.begin(kSession, 3, kAbcSha256, nearWrap, replaced);
  TEST_ASSERT_FALSE(upload.stalled(nearWrap + 5000));
  TEST_ASSERT_TRUE(upload.stalled(nearWrap + 10001));
}

void test_a_finished_update_never_stalls()
{
  OpenSslHasher hasher;
  FirmwareUpload upload(hasher, kStallMs);
  beginAbc(upload);
  upload.abort();
  TEST_ASSERT_FALSE(upload.stalled(50000));
}

// ===== Messages =====

void test_result_messages()
{
  TEST_ASSERT_EQUAL_STRING("An update is already in progress", updateResultMessage(UpdateResult::Busy));
  TEST_ASSERT_EQUAL_STRING("No update is in progress on this connection",
                           updateResultMessage(UpdateResult::NotStarted));
  TEST_ASSERT_EQUAL_STRING("The chunk does not continue the update", updateResultMessage(UpdateResult::WrongOffset));
  TEST_ASSERT_EQUAL_STRING("The update has no valid SHA-256", updateResultMessage(UpdateResult::MissingSha256));
  TEST_ASSERT_EQUAL_STRING("The firmware size does not match the update",
                           updateResultMessage(UpdateResult::SizeMismatch));
  TEST_ASSERT_EQUAL_STRING("The firmware SHA-256 does not match the update",
                           updateResultMessage(UpdateResult::ShaMismatch));
}

int main(int, char **)
{
  UNITY_BEGIN();
  RUN_TEST(test_a_matching_image_completes);
  RUN_TEST(test_the_sha_compare_ignores_case);
  RUN_TEST(test_a_new_update_after_a_finished_one_starts_a_new_hash);
  RUN_TEST(test_a_missing_hash_refuses_to_begin);
  RUN_TEST(test_a_size_outside_an_app_slot_refuses_to_begin);
  RUN_TEST(test_finishing_a_short_image_is_a_size_mismatch);
  RUN_TEST(test_a_chunk_past_the_size_is_refused);
  RUN_TEST(test_a_different_hash_is_a_mismatch);
  RUN_TEST(test_corrupted_bytes_fail_the_hash_check);
  RUN_TEST(test_chunks_must_continue_where_the_last_one_ended);
  RUN_TEST(test_chunks_and_end_need_an_update_on_this_session);
  RUN_TEST(test_a_second_begin_on_the_same_session_is_busy);
  RUN_TEST(test_a_begin_from_a_new_session_replaces_an_abandoned_update);
  RUN_TEST(test_abort_ends_the_update);
  RUN_TEST(test_an_update_stalls_after_the_timeout_with_no_chunk);
  RUN_TEST(test_each_chunk_restarts_the_stall_timer);
  RUN_TEST(test_the_stall_timer_survives_millis_wraparound);
  RUN_TEST(test_a_finished_update_never_stalls);
  RUN_TEST(test_result_messages);
  return UNITY_END();
}
