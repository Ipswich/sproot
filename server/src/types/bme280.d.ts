declare module "bme280" {
  interface OpenOptions {
    i2cBusNumber?: number;
    i2cAddress?: number;
    humidityOversampling?: OVERSAMPLE;
    pressureOversampling?: OVERSAMPLE;
    temperatureOversampling?: OVERSAMPLE;
    filterCoefficient?: FILTER;
    standby?: STANDBY;
    forcedMode?: boolean;
  }

  type data = {
    temperature: number;
    humidity: number;
    pressure: number;
  };

  // Values mirror the OVERSAMPLE/FILTER/STANDBY objects exported by bme280.js.
  // The driver ships no type declarations of its own, so these are maintained here.
  enum OVERSAMPLE {
    SKIPPED = 0,
    X1 = 1,
    X2 = 2,
    X4 = 3,
    X8 = 4,
    X16 = 5,
  }

  enum FILTER {
    OFF = 0,
    F2 = 1,
    F4 = 2,
    F8 = 3,
    F16 = 4,
  }

  enum STANDBY {
    MS_0_5 = 0,
    MS_62_5 = 1,
    MS_125 = 2,
    MS_250 = 3,
    MS_500 = 4,
    MS_1000 = 5,
    MS_10 = 6,
    MS_20 = 7,
  }

  interface Bme280 {
    read(): Promise<data>;
    close(): Promise<void>;
    triggerForcedMeasurement(): Promise<void>;
    typicalMeasurementTime(): number;
    maximumMeasurementTime(): number;
  }

  namespace bme280 {
    export { OVERSAMPLE, FILTER, STANDBY };
    export function open(options?: OpenOptions): Promise<Bme280>;
    export { Bme280 as Bme280 };
    export { data };
  }

  export = bme280;
  export { Bme280 };
}
