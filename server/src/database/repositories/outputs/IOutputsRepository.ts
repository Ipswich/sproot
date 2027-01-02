import { OutputConfiguration } from "../../../outputs/OutputConfiguration";
import { OutputModeState } from "../../../outputs/OutputModeState";
import { IOutputBase, ControlMode, OutputPowerValues } from "../../../outputs/base/IOutputBase";
import { OutputDataQueryRequest, OutputDataQueryResponse } from "@sproot/common/api/v2/QueryTypes";

export interface IOutputsRepository {
  getAllAsync(): Promise<OutputConfiguration[]>;
  getByIdAsync(id: number): Promise<OutputConfiguration[]>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  addAsync(output: Omit<OutputConfiguration, "id">): Promise<number>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  updateAsync(output: OutputConfiguration): Promise<void>;
  deleteAsync(id: number): Promise<void>;
  updateLastOutputStateAsync(output: {
    id: number;
    value: number;
    controlMode: ControlMode;
  }): Promise<void>;
  getLastOutputStateAsync(outputId: number): Promise<OutputModeState[]>;
  addOutputStateAsync(
    output: {
      id: number;
      value: number;
      controlMode: ControlMode;
    } & Partial<OutputPowerValues>,
  ): Promise<void>;
  getOutputStatesAsync(
    output: IOutputBase | { id: number },
    since: Date,
    minutes: number,
  ): Promise<OutputModeState[]>;
  getBucketedOutputStatesAsync(
    output: IOutputBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
  ): Promise<OutputModeState[]>;
  hasPowerHistoryAsync(outputId: number): Promise<boolean>;
  getDataAsync(request: OutputDataQueryRequest): Promise<OutputDataQueryResponse>;
}
