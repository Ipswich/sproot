const ReadingType = {
  temperature: "temperature",
  humidity: "humidity",
  pressure: "pressure",
  moisture: "moisture",
  voltage: "voltage",
} as const;
type ReadingType = keyof typeof ReadingType;

enum Units {
  temperature = "°C",
  humidity = "%rH",
  pressure = "hPa",
  moisture = "%",
  voltage = "V",
}

export { ReadingType, Units };
