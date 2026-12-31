import { describe, it, beforeEach, afterEach } from "mocha";
import { assert } from "chai";
import { createSandbox, SinonSandbox, SinonStub } from "sinon";
import { Request, Response } from "express";
import {
  createCameraSettingsAsync,
  deleteCameraSettingsAsync,
  getCameraSettingsAsync,
  listCameraSettingsAsync,
  updateCameraSettingsAsync,
} from "../handlers/CameraSettingsHandlers";
import { CameraManager } from "../../../../camera/CameraManager";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { SettingsService } from "../../../../settings/SettingsService";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

describe("CameraSettingsHandlers.ts", () => {
  let sandbox: SinonSandbox;
  let mockResponse: Response;
  let mockCameraManager: Partial<CameraManager>;
  let mockSettingsService: Partial<SettingsService>;
  const cameraSettings: SDBCameraSettings = {
    id: 1,
    enabled: true,
    name: "Test Camera",
    captureUrl: "http://camera:3002/capture",
    streamUrl: "http://camera:3002/stream.mjpg",
    healthUrl: "http://camera:3002/health",
    latestImageRefreshIntervalSeconds: 60,
    timelapseEnabled: true,
    imageRetentionDays: 7,
    imageRetentionSize: 1000,
    timelapseInterval: 60,
    timelapseStartTime: "08:00",
    timelapseStartOffsetSeconds: null,
    timelapseEndTime: "20:00",
    timelapseEndOffsetSeconds: null,
  };

  beforeEach(() => {
    sandbox = createSandbox();
    mockCameraManager = {
      listCameraSettingsAsync: sandbox.stub().resolves([cameraSettings]),
      getCameraSettingsAsync: sandbox.stub().resolves(cameraSettings),
      addCameraSettingsAsync: sandbox.stub().resolves(cameraSettings),
      updateCameraSettingsAsync: sandbox
        .stub()
        .callsFake(async (settings: SDBCameraSettings) => settings),
      deleteCameraSettingsAsync: sandbox.stub().resolves(true),
    };
    mockSettingsService = {
      getManyAsync: sandbox.stub().resolves({
        "system.latitude": "-27.4679",
        "system.longitude": "153.0281",
      }),
    };

    mockResponse = {
      locals: {
        defaultProperties: { timestamp: "2023-01-01T00:00:00Z" },
      },
    } as unknown as Response;
  });

  afterEach(() => {
    sandbox.restore();
  });

  function createRequest(overrides: Partial<Request> = {}) {
    return {
      app: {
        get: (key: string) => {
          if (key === DI_KEYS.CameraManager) return mockCameraManager;
          if (key === DI_KEYS.SettingsService) return mockSettingsService;
          return undefined;
        },
      },
      originalUrl: "/api/v2/camera/1/settings",
      params: { cameraId: "1" },
      ...overrides,
    } as Request;
  }

  it("lists all camera settings", async () => {
    const result = await listCameraSettingsAsync(createRequest(), mockResponse);

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.content?.data, [cameraSettings]);
  });

  it("gets one camera by id", async () => {
    const result = await getCameraSettingsAsync(createRequest(), mockResponse);

    assert.equal(result.statusCode, 200);
    assert.property(result, "content");
    if (!("content" in result)) {
      assert.fail("Expected success response content");
    }
    assert.deepEqual(result.content?.data, cameraSettings);
  });

  it("creates a new camera", async () => {
    const request = createRequest({
      originalUrl: "/api/v2/camera",
      body: { ...cameraSettings, id: undefined },
      params: {},
    });

    const result = await createCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 201);
    assert.property(result, "content");
    if (!("content" in result)) {
      assert.fail("Expected success response content");
    }
    assert.equal(result.content?.data.id, 1);
  });

  it("completes a new camera with defaults for the settings left out", async () => {
    const add = mockCameraManager.addCameraSettingsAsync as SinonStub;
    add.callsFake(async (settings: Omit<SDBCameraSettings, "id">) => ({ ...settings, id: 4 }));
    const body = {
      enabled: false,
      name: "Stream only",
      streamUrl: "http://camera:3002/stream.mjpg",
      latestImageRefreshIntervalSeconds: 60,
      timelapseEnabled: false,
      imageRetentionDays: 7,
      imageRetentionSize: 1000,
    };

    const result = await createCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 201);
    assert.deepEqual("content" in result ? result.content?.data : null, {
      ...body,
      id: 4,
      captureUrl: "",
      healthUrl: "",
      timelapseInterval: null,
      timelapseStartTime: null,
      timelapseStartOffsetSeconds: null,
      timelapseEndTime: null,
      timelapseEndOffsetSeconds: null,
    });
  });

  it("updates a camera", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        name: "Updated Camera",
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 200);
    assert.property(result, "content");
    if (!("content" in result)) {
      assert.fail("Expected success response content");
    }
    assert.equal(result.content?.data.name, "Updated Camera");
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).calledOnce);
  });

  it("validates camera urls", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        captureUrl: "bad-url",
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 400);
    assert.property(result, "error");
    if (!("error" in result)) {
      assert.fail("Expected error response details");
    }
    assert.include(result.error?.details ?? [], "captureUrl must be a valid http or https URL");
  });

  it("validates latest image refresh interval", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        latestImageRefreshIntervalSeconds: 61,
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 400);
    assert.property(result, "error");
    if (!("error" in result)) {
      assert.fail("Expected error response details");
    }
    assert.include(
      result.error?.details ?? [],
      "latestImageRefreshIntervalSeconds must be a number between 1 and 60",
    );
  });

  it("allows a stream-only camera", async () => {
    const request = createRequest({
      originalUrl: "/api/v2/camera",
      body: {
        ...cameraSettings,
        id: undefined,
        captureUrl: "",
        streamUrl: "http://camera:3002/stream.mjpg",
        healthUrl: "",
        timelapseEnabled: false,
      },
      params: {},
    });

    const result = await createCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 201);
  });

  it("requires a capture url when timelapse is enabled", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        captureUrl: "",
        timelapseEnabled: true,
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 400);
    assert.property(result, "error");
    if (!("error" in result)) {
      assert.fail("Expected error response details");
    }
    assert.include(
      result.error?.details ?? [],
      "captureUrl is required when timelapseEnabled is true",
    );
  });

  it("accepts solar/lunar offsets for timelapse windows", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        timelapseStartTime: "sunrise",
        timelapseStartOffsetSeconds: -5 * 60,
        timelapseEndTime: "sunset",
        timelapseEndOffsetSeconds: 2 * 60 * 60,
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 200);
  });

  it("rejects timelapse offsets for fixed clock values", async () => {
    const request = createRequest({
      body: {
        ...cameraSettings,
        timelapseStartOffsetSeconds: -5 * 60,
      },
    });

    const result = await updateCameraSettingsAsync(request, mockResponse);

    assert.equal(result.statusCode, 400);
    assert.property(result, "error");
    if (!("error" in result)) {
      assert.fail("Expected error response details");
    }
    assert.include(
      result.error?.details ?? [],
      "timelapseStartOffsetSeconds is only supported for solar/lunar time points",
    );
  });

  it("deletes a camera", async () => {
    const result = await deleteCameraSettingsAsync(createRequest(), mockResponse);

    assert.equal(result.statusCode, 200);
    assert.isTrue(
      (mockCameraManager.deleteCameraSettingsAsync as SinonStub).calledOnceWithExactly(1),
    );
  });
});
