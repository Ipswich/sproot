#pragma once

#include <OneWire.h>
#include <DallasTemperature.h>
#include <ReadingJson.h>

#ifndef ONE_WIRE_BUS
#define ONE_WIRE_BUS 4
#endif

extern OneWire oneWire;
extern DallasTemperature ds18b20;

ReadingJson readDS18B20(const uint8_t (&address)[8]);
String getDS1820AddressesJson();