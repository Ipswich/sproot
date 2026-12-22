import { Models } from "@sproot/common/sensors/Models";

const HOSTED_MODELS = new Set<string>([
  Models.ESP32_ADS1115,
  Models.ESP32_BME280,
  Models.ESP32_CAPACITIVE_MOISTURE_SENSOR,
  Models.ESP32_DS18B20,
]);

const PIN_MODELS = new Set<string>([
  Models.ADS1115,
  Models.CAPACITIVE_MOISTURE_SENSOR,
  Models.ESP32_ADS1115,
  Models.ESP32_CAPACITIVE_MOISTURE_SENSOR,
]);

/** Whether a sensor of this model is connected to a subcontroller. */
export const usesHost = (model: string) => HOSTED_MODELS.has(model);

/** Whether a sensor of this model is on one of several pins at its address. */
export const usesPin = (model: string) => PIN_MODELS.has(model);
