#include "handlers/SensorHandlers.h"
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>

#include <Ds18b20Address.h>
#include <I2cAddress.h>
#include <RequestParsing.h>

#include "sensors/Ds18b20.h"
#include "sensors/Bme280.h"
#include "sensors/Ads1115.h"

static adsGain_t toAdafruitGain(Ads1115Gain gain)
{
  switch (gain)
  {
  case Ads1115Gain::TwoThirds:
    return GAIN_TWOTHIRDS;
  case Ads1115Gain::Two:
    return GAIN_TWO;
  case Ads1115Gain::Four:
    return GAIN_FOUR;
  case Ads1115Gain::Eight:
    return GAIN_EIGHT;
  case Ads1115Gain::Sixteen:
    return GAIN_SIXTEEN;
  case Ads1115Gain::One:
  default:
    return GAIN_ONE;
  }
}

void handleDs18b20Get(AsyncWebServerRequest *request)
{
  String url = request->url();
  int lastSlash = url.lastIndexOf('/');

  String address = request->urlDecode(url.substring(lastSlash + 1));
  if (!isValidDs18b20Address(address.c_str()))
  {
    request->send(400, "application/json", "{\"error\":\"Invalid DS18B20 address\"}");
    return;
  }

  String response_json = readDS18B20ByAddress(address);
  if (response_json.indexOf("error") == -1)
  {
    request->send(200, "application/json", response_json);
  }
  else
  {
    request->send(404, "application/json", response_json);
  }
}

void handleDs18b20AddressesGet(AsyncWebServerRequest *request)
{
  String response_json = getDS1820AddressesJson();
  request->send(200, "application/json", response_json);
}

void handleBme280Get(AsyncWebServerRequest *request)
{
  const String deviceName = "BME280";
  String url = request->url();
  int lastSlash = url.lastIndexOf('/');
  String address_str = request->urlDecode(url.substring(lastSlash + 1));

  // Get address
  uint8_t address = parseI2CHexAddress(address_str.c_str(), 0x76, 0x77);
  if (address == 0)
  {
    String error_json = "{\"error\":\"Invalid " + deviceName + " address format\"}";
    request->send(400, "application/json", error_json);
    return;
  }

  Adafruit_BME280 *bme280 = getBME280(address);
  if (bme280 == nullptr)
  {
    request->send(404, "application/json", "{\"error\":\"BME280 not found at address " + address_str + "\"}");
    return;
  }
  String response_json = readBME280s(address);
  if (response_json.indexOf("error") == -1)
  {
    request->send(200, "application/json", response_json);
  }
  else
  {
    request->send(404, "application/json", response_json);
  }
}

void handleADS1115Get(AsyncWebServerRequest *request)
{
  DevicePin target = parseAds1115Path(request->url().c_str());
  switch (target.error)
  {
  case PathError::MissingPin:
    request->send(400, "application/json", "{\"error\":\"Missing ADS1115 pin\"}");
    return;
  case PathError::InvalidAddress:
    request->send(400, "application/json", "{\"error\":\"Invalid ADS1115 address\"}");
    return;
  case PathError::InvalidPin:
    request->send(400, "application/json", "{\"error\":\"Invalid ADS1115 pin\"}");
    return;
  case PathError::None:
    break;
  }

  Adafruit_ADS1X15 *ads1115 = getADS1115(target.address);
  if (ads1115 == nullptr)
  {
    request->send(404, "application/json", "{\"error\":\"ADS1115 not found at address 0x" + String(target.address, HEX) + "\"}");
    return;
  }

  adsGain_t gain = GAIN_ONE;
  if (request->hasParam("gain"))
  {
    Ads1115Gain parsedGain;
    String gainStr = request->urlDecode(request->getParam("gain")->value());
    if (!parseAds1115Gain(gainStr.c_str(), parsedGain))
    {
      request->send(400, "application/json", "{\"error\":\"Invalid ADS1115 gain parameter\"}");
      return;
    }
    gain = toAdafruitGain(parsedGain);
  }

  String response_json = readADS1115(target.address, target.pin, gain);
  if (response_json.indexOf("error") == -1)
  {
    request->send(200, "application/json", response_json);
  }
  else
  {
    request->send(404, "application/json", response_json);
  }
}
