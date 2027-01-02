import { SensorConfiguration } from "../../../sensors/SensorConfiguration";
import { Reading } from "../../../sensors/Reading";
import { ISensorBase } from "../../../sensors/base/ISensorBase";
import { SensorDataQueryRequest, SensorDataQueryResponse } from "@sproot/common/api/v2/QueryTypes";

export interface ISensorsRepository {
  getAllAsync(): Promise<SensorConfiguration[]>;
  getByIdAsync(id: number): Promise<SensorConfiguration[]>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  addAsync(sensor: Omit<SensorConfiguration, "id">): Promise<number>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  updateAsync(sensor: SensorConfiguration): Promise<void>;
  updateSensorCalibrationAsync(
    sensorId: number,
    lowCalibrationPoint: number,
    highCalibrationPoint: number,
  ): Promise<void>;
  deleteAsync(id: number): Promise<void>;
  addSensorReadingAsync(sensor: ISensorBase): Promise<void>;
  getSensorReadingsAsync(
    sensor: ISensorBase | { id: number },
    since: Date,
    minutes: number,
  ): Promise<Reading[]>;
  getBucketedSensorReadingsAsync(
    sensor: ISensorBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
  ): Promise<Reading[]>;
  getDataAsync(request: SensorDataQueryRequest): Promise<SensorDataQueryResponse>;
}
