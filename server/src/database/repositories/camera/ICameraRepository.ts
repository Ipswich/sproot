import { CameraConfiguration } from "../../../camera/CameraConfiguration";

export interface ICameraRepository {
  getAllAsync(): Promise<CameraConfiguration[]>;
  getByIdAsync(id: number): Promise<CameraConfiguration | null>;
  addAsync(camera: Omit<CameraConfiguration, "id">): Promise<number>;
  updateAsync(camera: CameraConfiguration): Promise<void>;
  deleteAsync(cameraId: number): Promise<void>;
}
