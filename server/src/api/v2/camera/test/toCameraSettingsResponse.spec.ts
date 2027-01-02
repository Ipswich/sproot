import { assert } from "chai";
import { CameraConfiguration } from "../../../../camera/CameraConfiguration";
import { toCameraSettingsResponse } from "../toCameraSettingsResponse";

describe("toCameraSettingsResponse", () => {
  const camera: CameraConfiguration = {
    id: 1,
    enabled: true,
    name: "Greenhouse",
    captureUrl: "http://camera:3002/capture",
    streamUrl: "http://camera:3002/stream.mjpg",
    healthUrl: "http://camera:3002/health",
    latestImageRefreshIntervalSeconds: 15,
    timelapseEnabled: true,
    imageRetentionDays: 7,
    imageRetentionSize: 1000,
    timelapseInterval: 60,
    timelapseStartTime: "sunrise",
    timelapseStartOffsetSeconds: -300,
    timelapseEndTime: "sunset",
    timelapseEndOffsetSeconds: 7200,
  };

  it("sends every setting of the camera", () => {
    assert.deepEqual<object>(toCameraSettingsResponse(camera), camera);
  });

  it("sends null for offsets that are not set", () => {
    const {
      timelapseStartOffsetSeconds: _start,
      timelapseEndOffsetSeconds: _end,
      ...rest
    } = camera;
    const response = toCameraSettingsResponse(rest);
    assert.isNull(response.timelapseStartOffsetSeconds);
    assert.isNull(response.timelapseEndOffsetSeconds);
  });

  it("leaves out properties that are not part of the API", () => {
    const row = { ...camera, internal: true };
    assert.notProperty(toCameraSettingsResponse(row), "internal");
  });
});
