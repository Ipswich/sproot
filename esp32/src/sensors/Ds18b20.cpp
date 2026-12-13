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

String getDS1820AddressesJson()
{
  std::vector<Ds18b20Rom> roms;
  int count = ds18b20.getDeviceCount();
  for (int i = 0; i < count; i++)
  {
    Ds18b20Rom rom;
    if (ds18b20.getAddress(rom.bytes, i))
    {
      roms.push_back(rom);
    }
  }
  return String(ds18b20AddressesJson(roms).c_str());
}
