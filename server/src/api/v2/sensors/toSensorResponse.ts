import { LastReading, Sensor } from "@sproot/common/api/v2/Schemas";
import { ISensorBase } from "../../../sensors/base/ISensorBase";

const READING_DECIMALS = 3;

function toLastReading(readings: ISensorBase["lastReading"]): LastReading {
  return Object.fromEntries(
    Object.entries(readings).map(([type, value]) => [type, value?.toFixed(READING_DECIMALS)]),
  );
}

/** Converts a sensor from the sensor list, which holds none without an address. */
export function toSensorResponse(sensor: ISensorBase): Sensor {
  return {
    id: sensor.id,
    name: sensor.name,
    model: sensor.model,
    subcontrollerId: sensor.subcontrollerId,
    address: sensor.address,
    pin: sensor.pin,
    color: sensor.color,
    deviceZoneId: sensor.deviceZoneId,
    lowCalibrationPoint: sensor.lowCalibrationPoint,
    highCalibrationPoint: sensor.highCalibrationPoint,
    lastReading: toLastReading(sensor.lastReading),
    lastReadingTime: sensor.lastReadingTime?.toISOString() ?? null,
    units: sensor.units,
  };
}
