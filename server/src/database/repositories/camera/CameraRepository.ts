import type { ICameraRepository } from "./ICameraRepository";
import { CameraConfiguration } from "../../../camera/CameraConfiguration";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

export class CameraRepository extends BaseKnexRepository implements ICameraRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<CameraConfiguration[]> {
    return this.table("camera_settings").select("*").orderBy("id", "asc");
  }

  async getByIdAsync(id: number): Promise<CameraConfiguration | null> {
    const camera = await this.table("camera_settings").where("id", id).first();
    return camera ?? null;
  }

  async addAsync(camera: Omit<CameraConfiguration, "id">): Promise<number> {
    return this.insertAndGetIdAsync("camera_settings", {
      enabled: camera.enabled,
      name: camera.name,
      captureUrl: camera.captureUrl,
      streamUrl: camera.streamUrl,
      healthUrl: camera.healthUrl,
      latestImageRefreshIntervalSeconds: camera.latestImageRefreshIntervalSeconds,
      timelapseEnabled: camera.timelapseEnabled,
      imageRetentionDays: camera.imageRetentionDays,
      imageRetentionSize: camera.imageRetentionSize,
      timelapseInterval: camera.timelapseInterval,
      timelapseStartTime: camera.timelapseStartTime,
      timelapseStartOffsetSeconds: camera.timelapseStartOffsetSeconds,
      timelapseEndTime: camera.timelapseEndTime,
      timelapseEndOffsetSeconds: camera.timelapseEndOffsetSeconds,
    });
  }

  async updateAsync(camera: CameraConfiguration): Promise<void> {
    return this.table("camera_settings").where("id", camera.id).update({
      id: camera.id,
      enabled: camera.enabled,
      name: camera.name,
      captureUrl: camera.captureUrl,
      streamUrl: camera.streamUrl,
      healthUrl: camera.healthUrl,
      latestImageRefreshIntervalSeconds: camera.latestImageRefreshIntervalSeconds,
      timelapseEnabled: camera.timelapseEnabled,
      imageRetentionDays: camera.imageRetentionDays,
      imageRetentionSize: camera.imageRetentionSize,
      timelapseInterval: camera.timelapseInterval,
      timelapseStartTime: camera.timelapseStartTime,
      timelapseStartOffsetSeconds: camera.timelapseStartOffsetSeconds,
      timelapseEndTime: camera.timelapseEndTime,
      timelapseEndOffsetSeconds: camera.timelapseEndOffsetSeconds,
    });
  }

  async deleteAsync(cameraId: number): Promise<void> {
    await this.table("camera_settings").where("id", cameraId).delete();
  }
}
