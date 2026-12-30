enum ReadingType {
  temperature = "temperature",
  humidity = "humidity",
  pressure = "pressure",
  moisture = "moisture",
  voltage = "voltage",
}

enum Units {
  temperature = "°C",
  humidity = "%rH",
  pressure = "hPa",
  moisture = "%",
  voltage = "V",
}

export { ReadingType, Units };
