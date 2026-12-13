#include "Ds18b20.h"

#include <OneWire.h>
#include <DallasTemperature.h>
#include <Ds18b20Address.h>

// ===== Hardware Config =====
#define ONE_WIRE_BUS 4 // DS18B20 Pin
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature ds18b20(&oneWire);

ReadingJson readDS18B20(const uint8_t (&address)[8])
{
  DeviceAddress addr;
  memcpy(addr, address, sizeof(addr));

  if (!ds18b20.isConnected(addr))
  {
    return {ReadingStatus::NotFound, "{\"error\":\"Sensor not connected at given address\"}"};
  }

  ds18b20.requestTemperatures();
  return ds18b20ReadingJson(address, ds18b20.getTempC(addr));
}

String getDS1820AddressesJson() {
  String addressesJsonString = "{ \"addresses\": [";

  int count = ds18b20.getDeviceCount();
  DeviceAddress addr;

  for (int i = 0; i < count; i++) {
    if (ds18b20.getAddress(addr, i)) {
      if (i > 0) addressesJsonString += ",";
      char addressText[17];
      formatDs18b20Address(addr, addressText);
      addressesJsonString += "\"";
      addressesJsonString += addressText;
      addressesJsonString += "\"";
    }
  }

  addressesJsonString += "] }";
  return addressesJsonString;
}


