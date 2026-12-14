#pragma once

#include <DallasTemperature.h>
#include <DeviceProtocol.h>
#include <OneWire.h>

#ifndef ONE_WIRE_BUS
#define ONE_WIRE_BUS 4
#endif

extern OneWire oneWire;
extern DallasTemperature ds18b20;

/** Starts a conversion on every sensor on the bus and waits for it to finish. */
void requestDS18B20Temperatures();

/** Reads the temperature from the last conversion. */
ReadResult readDS18B20(const uint8_t (&address)[8]);

/** Searches the bus and lists the sensors found. */
ReadResult scanDS18B20Addresses();
