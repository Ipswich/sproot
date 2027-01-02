import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { SDBOutputState } from "@sproot/common/database/SDBOutputState";
import { IOutputBase, ControlMode, OutputPowerValues } from "@sproot/common/outputs/IOutputBase";
import { OutputDataQueryRequest, OutputDataQueryResponse } from "@sproot/common/api/v2/QueryTypes";

export interface IOutputsRepository {
  getAllAsync(): Promise<SDBOutput[]>;
  getByIdAsync(id: number): Promise<SDBOutput[]>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  addAsync(output: Omit<SDBOutput, "id">): Promise<number>;
  /**
   * Throws `DeviceZoneNotFoundError` when the device zone does not exist, and `SubcontrollerNotFoundError` when the
   * subcontroller does not.
   */
  updateAsync(output: SDBOutput): Promise<void>;
  deleteAsync(id: number): Promise<void>;
  updateLastOutputStateAsync(output: {
    id: number;
    value: number;
    controlMode: ControlMode;
  }): Promise<void>;
  getLastOutputStateAsync(outputId: number): Promise<SDBOutputState[]>;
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
  ): Promise<SDBOutputState[]>;
  getBucketedOutputStatesAsync(
    output: IOutputBase | { id: number },
    since: Date,
    minutes: number,
    bucketMinutes: number,
  ): Promise<SDBOutputState[]>;
  hasPowerHistoryAsync(outputId: number): Promise<boolean>;
  getDataAsync(request: OutputDataQueryRequest): Promise<OutputDataQueryResponse>;
}
