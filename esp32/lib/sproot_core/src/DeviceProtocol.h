#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include <ArduinoJson.h>

/** Matches PROTOCOL_VERSION and NOISE_PROLOGUE in common/src/esp32/Protocol.ts. */
constexpr int kProtocolVersion = 1;
constexpr char kNoisePrologue[] = "sproot/1";

/** The largest WebSocket message the device accepts or sends: one Noise frame, tag included. */
constexpr size_t kMaxDeviceMessage = 4096;

constexpr uint32_t kMaxFirmwareBytes = 0x1e0000;

/** Matches FIRMWARE_CHUNK_BYTES: the most image bytes one `updateChunk` carries. */
constexpr size_t kFirmwareChunkBytes = 2048;

enum class ProtocolErrorCode
{
  Malformed,
  UnsupportedVersion,
  UnknownOp,
  InvalidParams,
  NotFound,
  DeviceError,
  Busy
};

/** The code as it appears in an error reply, such as "invalid_params". */
const char *protocolErrorCodeName(ProtocolErrorCode code);

enum class DeviceOp
{
  Hello,
  Ping,
  Ds18b20Addresses,
  Ds18b20Read,
  Bme280Read,
  Ads1115Read,
  Pca9685Write,
  Pca9685Failsafe,
  Pca9685FailsafeClear,
  UpdateBegin,
  UpdateChunk,
  UpdateEnd
};

const char *deviceOpName(DeviceOp op);

enum class Ads1115Gain
{
  TwoThirds,
  One,
  Two,
  Four,
  Eight,
  Sixteen
};

/** Parses an ADS1115 gain name ("2/3", "1", "2", "4", "8" or "16"). Returns false for anything else. */
bool parseAds1115Gain(const char *text, Ads1115Gain &gain);

const char *ads1115GainName(Ads1115Gain gain);

/** A validated request. Only the fields its op takes are set. */
struct DeviceRequest
{
  uint32_t id = 0;
  DeviceOp op = DeviceOp::Ping;
  uint8_t address = 0;
  uint8_t rom[8] = {};
  uint8_t pin = 0;
  Ads1115Gain gain = Ads1115Gain::One;
  uint8_t value = 0;
  /** A `pca9685Failsafe` with a null value, which leaves the channel as it is. */
  bool hold = false;
  uint32_t size = 0;
  char sha256[65] = {};
  uint32_t offset = 0;
  /** An `updateChunk`'s image bytes, decoded from base64. */
  std::vector<uint8_t> data;
};

struct ParsedRequest
{
  bool valid = false;
  /** Whether `id` could be read; a rejection without one is answered with a null id. */
  bool hasId = false;
  uint32_t id = 0;
  ProtocolErrorCode code = ProtocolErrorCode::Malformed;
  const char *message = "";
  DeviceRequest request;
};

/** Checks a decrypted request with the same rules as validateRequest in common/src/esp32/ProtocolValidation.ts. */
ParsedRequest parseDeviceRequest(const char *text, size_t length);

/** The result of an op: done with a result, failed with an error, or answered later. */
struct OpOutcome
{
  enum class Kind
  {
    Done,
    Failed,
    Deferred
  };

  Kind kind = Kind::Done;
  ProtocolErrorCode code = ProtocolErrorCode::DeviceError;
  std::string message;

  static OpOutcome done() { return OpOutcome(); }
  static OpOutcome failed(ProtocolErrorCode code, const std::string &message)
  {
    OpOutcome outcome;
    outcome.kind = Kind::Failed;
    outcome.code = code;
    outcome.message = message;
    return outcome;
  }
  static OpOutcome deferred()
  {
    OpOutcome outcome;
    outcome.kind = Kind::Deferred;
    return outcome;
  }
};

class DeviceOps
{
public:
  virtual ~DeviceOps() {}
  /** Carries out a validated request. On success `result` holds the result; it starts as an empty object. */
  virtual OpOutcome handle(const DeviceRequest &request, JsonVariant result) = 0;
  /** Called once per session, when its first message after the handshake decrypts, before that message is handled. */
  virtual void sessionConfirmed() {}
};

/**
 * Parses one request and hands it to `ops`. Returns true with the reply in `reply`, or false when `ops` deferred
 * the reply to send later.
 */
bool dispatchDeviceRequest(const char *text, size_t length, DeviceOps &ops, std::string &reply);

/** `{"id":<id>,"result":<resultJson>}`, where `resultJson` is already serialized. */
std::string formatResultReply(uint32_t id, const std::string &resultJson);

/** `{"id":<id or null>,"error":{"code":..,"message":..}}`. */
std::string formatErrorReply(bool hasId, uint32_t id, ProtocolErrorCode code, const std::string &message);

/** A finished read: the serialized result object, or an error. */
struct ReadResult
{
  bool ok = false;
  ProtocolErrorCode code = ProtocolErrorCode::DeviceError;
  /** The result object as JSON when ok, otherwise the error message. */
  std::string text;

  static ReadResult success(const std::string &json)
  {
    ReadResult result;
    result.ok = true;
    result.text = json;
    return result;
  }
  static ReadResult failure(ProtocolErrorCode code, const std::string &message)
  {
    ReadResult result;
    result.code = code;
    result.text = message;
    return result;
  }
};

std::string formatReadReply(uint32_t id, const ReadResult &result);

/** `{"received":..}`, the result of an `updateChunk`. */
std::string updateChunkResult(uint32_t received);

/** A not_found error naming the device and address, such as "BME280 not found at address 0x76". */
ReadResult sensorNotFound(const char *device, uint8_t address);

/** `{"readings":{"raw":..,"voltage":..}}`, or a device_error when the voltage is not finite. */
ReadResult ads1115Reading(int16_t raw, float voltage);

/** `{"readings":{"temperature":..,"humidity":..,"pressure":..}}`, or a device_error when any value is not finite. */
ReadResult bme280Reading(float temperatureC, float humidityPercent, float pressureHpa);

/** DallasTemperature's getTempC() result when the sensor does not answer. */
constexpr float kDs18b20DisconnectedC = -127.0f;

/** `{"address":..,"temperature":..}`; not_found at kDs18b20DisconnectedC, device_error when not finite. */
ReadResult ds18b20Reading(const uint8_t (&rom)[8], float temperatureC);

struct Ds18b20Rom
{
  uint8_t bytes[8];
};

/** `{"addresses":["28...", ...]}`, each ROM code as 16 lowercase hex characters. */
ReadResult ds18b20Addresses(const std::vector<Ds18b20Rom> &roms);

/** `{"address":"0x40","pin":..,"value":..}`. */
std::string pca9685WriteResult(uint8_t address, uint8_t pin, uint8_t value);

/** `{"address":"0x40","pin":..,"value":..}`, with a null value for a channel that holds. */
std::string pca9685FailsafeResult(uint8_t address, uint8_t pin, bool hold, uint8_t value);

/** `{"event":"outputsReset","address":"0x40"}`. */
std::string outputsResetEvent(uint8_t address);
