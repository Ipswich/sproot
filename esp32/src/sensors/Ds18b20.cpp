#include "Ds18b20.h"

#include <vector>

OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature ds18b20(&oneWire);

void requestDS18B20Temperatures()
{
  ds18b20.requestTemperatures();
}

ReadResult readDS18B20(const uint8_t (&address)[8])
{
  DeviceAddress addr;
  memcpy(addr, address, sizeof(addr));
  if (!ds18b20.isConnected(addr))
  {
    return ds18b20Reading(address, kDs18b20DisconnectedC);
  }
  return ds18b20Reading(address, ds18b20.getTempC(addr));
}

ReadResult scanDS18B20Addresses()
{
  ds18b20.begin();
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
  return ds18b20Addresses(roms);
}
