import { LastReading, Sensor } from "@sproot/common/api/v2/Schemas";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";

/** Converts a sensor from the sensor list, which holds none without an address. */
export function toSensorResponse(sensor: ISensorBase): Sensor {
  return {
    id: sensor.id,
    name: sensor.name,
    model: sensor.model,
    subcontrollerId: sensor.subcontrollerId,
    address: sensor.address!,
    pin: sensor.pin,
    color: sensor.color,
    deviceZoneId: sensor.deviceZoneId,
    lowCalibrationPoint: sensor.lowCalibrationPoint,
    highCalibrationPoint: sensor.highCalibrationPoint,
    lastReading: sensor.lastReading as LastReading,
    lastReadingTime: sensor.lastReadingTime?.toISOString() ?? null,
    units: sensor.units,
  };
}
