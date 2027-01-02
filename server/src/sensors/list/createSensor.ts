import { SensorConfiguration } from "../SensorConfiguration";
import { Subcontroller } from "../../subcontrollers/Subcontroller";
import { ModelList, Models } from "@sproot/common/sensors/Models";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import winston from "winston";
import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { ADS1115 } from "../ADS1115";
import { BME280 } from "../BME280";
import { CapacitiveMoistureSensor } from "../CapacitiveMoistureSensor";
import { DS18B20 } from "../DS18B20";
import { ESP32_ADS1115 } from "../ESP32_ADS1115";
import { ESP32_BME280 } from "../ESP32_BME280";
import { ESP32_CapacitiveMoistureSensor } from "../ESP32_CapacitiveMoistureSensor";
import { ESP32_DS18B20 } from "../ESP32_DS18B20";
import { SensorBase } from "../base/SensorBase";

type Model = keyof typeof Models;

export type SensorDependencies = {
  sensorsRepository: ISensorsRepository;
  esp32Connections: ESP32ConnectionRegistry;
  cacheAndLogger: [
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ];
};

type SensorDefinition = { usesPin: boolean } & (
  | {
      isHosted: false;
      createAsync: (
        sensor: SensorConfiguration,
        deps: SensorDependencies,
      ) => Promise<SensorBase | null>;
    }
  | {
      isHosted: true;
      createAsync: (
        sensor: SensorConfiguration,
        subcontroller: Subcontroller,
        deps: SensorDependencies,
      ) => Promise<SensorBase | null>;
    }
);

const SENSOR_DEFINITIONS: Record<Model, SensorDefinition> = {
  [Models.BME280]: {
    usesPin: false,
    isHosted: false,
    createAsync: (sensor, { sensorsRepository, cacheAndLogger }) =>
      BME280.createInstanceAsync(sensor, sensorsRepository, ...cacheAndLogger),
  },
  [Models.DS18B20]: {
    usesPin: false,
    isHosted: false,
    createAsync: (sensor, { sensorsRepository, cacheAndLogger }) =>
      DS18B20.createInstanceAsync(sensor, sensorsRepository, ...cacheAndLogger),
  },
  [Models.ADS1115]: {
    usesPin: true,
    isHosted: false,
    createAsync: (sensor, { sensorsRepository, cacheAndLogger }) =>
      ADS1115.createInstanceAsync(
        sensor,
        ReadingType.voltage,
        "1",
        sensorsRepository,
        ...cacheAndLogger,
      ),
  },
  [Models.CAPACITIVE_MOISTURE_SENSOR]: {
    usesPin: true,
    isHosted: false,
    createAsync: (sensor, { sensorsRepository, cacheAndLogger }) =>
      CapacitiveMoistureSensor.createInstanceAsync(sensor, sensorsRepository, ...cacheAndLogger),
  },
  [Models.ESP32_BME280]: {
    usesPin: false,
    isHosted: true,
    createAsync: (sensor, subcontroller, { sensorsRepository, esp32Connections, cacheAndLogger }) =>
      ESP32_BME280.createInstanceAsync(
        sensor,
        subcontroller,
        sensorsRepository,
        esp32Connections,
        ...cacheAndLogger,
      ),
  },
  [Models.ESP32_DS18B20]: {
    usesPin: false,
    isHosted: true,
    createAsync: (sensor, subcontroller, { sensorsRepository, esp32Connections, cacheAndLogger }) =>
      ESP32_DS18B20.createInstanceAsync(
        sensor,
        subcontroller,
        sensorsRepository,
        esp32Connections,
        ...cacheAndLogger,
      ),
  },
  [Models.ESP32_ADS1115]: {
    usesPin: true,
    isHosted: true,
    createAsync: (sensor, subcontroller, { sensorsRepository, esp32Connections, cacheAndLogger }) =>
      ESP32_ADS1115.createInstanceAsync(
        sensor,
        subcontroller,
        ReadingType.voltage,
        "1",
        sensorsRepository,
        esp32Connections,
        ...cacheAndLogger,
      ),
  },
  [Models.ESP32_CAPACITIVE_MOISTURE_SENSOR]: {
    usesPin: true,
    isHosted: true,
    createAsync: (sensor, subcontroller, { sensorsRepository, esp32Connections, cacheAndLogger }) =>
      ESP32_CapacitiveMoistureSensor.createInstanceAsync(
        sensor,
        subcontroller,
        sensorsRepository,
        esp32Connections,
        ...cacheAndLogger,
      ),
  },
};

/** Throws when the model is unknown, or when the sensor lacks something that its model needs. */
export async function createSensorAsync(
  sensor: SensorConfiguration,
  subcontrollers: Subcontroller[],
  deps: SensorDependencies,
): Promise<SensorBase | null> {
  const model = sensor.model.toUpperCase();
  if (!isModel(model)) {
    throw new SensorListError(`Unrecognized sensor model ${sensor.model}`);
  }
  const definition = SENSOR_DEFINITIONS[model];
  const modelName = ModelList[model];
  const sensorName = modelName.endsWith("Sensor") ? modelName : `${modelName} sensor`;

  if (definition.isHosted && !sensor.subcontrollerId) {
    throw new SensorListError(`${modelName} external address cannot be null`);
  }
  if (!sensor.address) {
    throw new SensorListError(`${sensorName} address cannot be null`);
  }
  if (definition.usesPin && !sensor.pin) {
    throw new SensorListError(`${sensorName} pin cannot be null`);
  }
  if (!definition.isHosted) {
    return definition.createAsync(sensor, deps);
  }

  const subcontroller = subcontrollers.find((device) => device.id == sensor.subcontrollerId);
  if (!subcontroller) {
    throw new SensorListError(
      `${modelName} references non-existent subcontrollerId ${sensor.subcontrollerId}.`,
    );
  }
  return definition.createAsync(sensor, subcontroller, deps);
}

function isModel(model: string): model is Model {
  return Object.hasOwn(SENSOR_DEFINITIONS, model);
}

class SensorListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SensorListError";
  }
}
