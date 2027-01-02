import { describe, it, beforeEach, afterEach } from "mocha";
import { assert } from "chai";
import { createSandbox, SinonSandbox, SinonStub } from "sinon";
import { Request, Response } from "express";
import { ErrorResponse, SuccessResponse } from "@sproot/common/api/v2/Responses";
import {
  createCameraSettingsAsync,
  deleteCameraSettingsAsync,
  getCameraSettingsAsync,
  listCameraSettingsAsync,
  updateCameraSettingsAsync,
} from "../handlers/CameraSettingsHandlers";
import { CameraManager } from "../../../../camera/CameraManager";
import { CameraConfiguration } from "../../../../camera/CameraConfiguration";
import { SettingsService } from "../../../../settings/SettingsService";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";

describe("CameraSettingsHandlers.ts", () => {
  let sandbox: SinonSandbox;
  let mockResponse: Response;
  let mockCameraManager: Partial<CameraManager>;
  let mockSettingsService: Partial<SettingsService>;
  const cameraSettings: CameraConfiguration = {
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
        .callsFake(async (settings: CameraConfiguration) => settings),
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
    add.callsFake(async (settings: Omit<CameraConfiguration, "id">) => ({ ...settings, id: 4 }));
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

  for (const [name, changes, details] of [
    [
      "URLs that are not http or https",
      { captureUrl: "bad-url", streamUrl: "ftp://camera", healthUrl: "http://" },
      [
        "captureUrl must be a valid http or https URL",
        "streamUrl must be a valid http or https URL",
        "healthUrl must be a valid http or https URL",
      ],
    ],
    [
      "a camera without a capture or stream URL",
      { captureUrl: " ", streamUrl: "", timelapseEnabled: false },
      ["At least one of captureUrl or streamUrl must be configured"],
    ],
    [
      "a timelapse without an interval or a capture URL",
      { captureUrl: "", timelapseInterval: null },
      [
        "timelapseInterval is required when timelapseEnabled is true",
        "captureUrl is required when timelapseEnabled is true",
      ],
    ],
    [
      "a start time without an end time",
      { timelapseEndTime: null },
      ["Both timelapseStartTime and timelapseEndTime must be provided or both must be null"],
    ],
    [
      "offsets from fixed times",
      { timelapseStartOffsetSeconds: -300, timelapseEndOffsetSeconds: 0 },
      [
        "timelapseStartOffsetSeconds is only supported for solar/lunar time points",
        "timelapseEndOffsetSeconds is only supported for solar/lunar time points",
      ],
    ],
    [
      "offsets without times",
      {
        timelapseStartTime: null,
        timelapseStartOffsetSeconds: 60,
        timelapseEndTime: null,
        timelapseEndOffsetSeconds: 60,
      },
      [
        "timelapseStartOffsetSeconds requires timelapseStartTime to be set",
        "timelapseEndOffsetSeconds requires timelapseEndTime to be set",
      ],
    ],
  ] as const) {
    it(`refuses ${name}`, async () => {
      const body = { ...cameraSettings, ...changes };

      for (const handler of [createCameraSettingsAsync, updateCameraSettingsAsync]) {
        const result = await handler(createRequest({ body }), mockResponse);

        assert.equal(result.statusCode, 400);
        assert.deepEqual("error" in result ? result.error.details : null, [...details]);
      }
      assert.isTrue((mockCameraManager.addCameraSettingsAsync as SinonStub).notCalled);
      assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).notCalled);
    });
  }

  it("refuses an update that leaves the saved timelapse window with one end", async () => {
    (mockCameraManager.getCameraSettingsAsync as SinonStub).resolves({
      ...cameraSettings,
      timelapseStartTime: null,
      timelapseEndTime: null,
    });
    const { timelapseEndTime: _timelapseEndTime, ...body } = cameraSettings;

    const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 400);
    assert.deepEqual("error" in result ? result.error.details : null, [
      "Both timelapseStartTime and timelapseEndTime must be provided or both must be null",
    ]);
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).notCalled);
  });

  it("refuses a new camera with only one end of the timelapse window", async () => {
    const { timelapseEndTime: _timelapseEndTime, ...body } = cameraSettings;

    const result = await createCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 400);
    assert.isTrue((mockCameraManager.addCameraSettingsAsync as SinonStub).notCalled);
  });

  it("accepts an update that leaves out settings the camera already has", async () => {
    const { captureUrl: _captureUrl, streamUrl: _streamUrl, ...body } = cameraSettings;

    const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 200);
  });

  it("changes only what is sent", async () => {
    const body = { name: "Renamed" };

    const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 200);
    assert.deepEqual((mockCameraManager.updateCameraSettingsAsync as SinonStub).firstCall.args, [
      { id: 1, name: "Renamed" },
    ]);
  });

  it("checks a single setting against the saved ones", async () => {
    for (const [body, detail] of [
      [{ captureUrl: "" }, "captureUrl is required when timelapseEnabled is true"],
      [{ timelapseInterval: null }, "timelapseInterval is required when timelapseEnabled is true"],
    ] as const) {
      const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

      assert.equal(result.statusCode, 400);
      assert.deepEqual("error" in result ? result.error.details : [], [detail]);
    }
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).notCalled);
  });

  it("returns a 404 for an update of a camera that does not exist", async () => {
    (mockCameraManager.getCameraSettingsAsync as SinonStub).resolves(null);
    (mockCameraManager.updateCameraSettingsAsync as SinonStub).resolves(null);

    for (const body of [cameraSettings, { ...cameraSettings, captureUrl: "", streamUrl: "" }]) {
      const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

      assert.equal(result.statusCode, 404);
    }
  });

  it("returns a 404 for a camera that is deleted during its update", async () => {
    (mockCameraManager.updateCameraSettingsAsync as SinonStub).resolves(null);

    const result = await updateCameraSettingsAsync(
      createRequest({ body: cameraSettings }),
      mockResponse,
    );

    assert.equal(result.statusCode, 404);
  });

  it("returns a 503 when the saved camera cannot be read", async () => {
    (mockCameraManager.getCameraSettingsAsync as SinonStub).rejects(new Error("DB Error"));

    const result = await updateCameraSettingsAsync(
      createRequest({ body: cameraSettings }),
      mockResponse,
    );

    assert.equal(result.statusCode, 503);
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).notCalled);
  });

  it("refuses solar/lunar times without a location", async () => {
    (mockSettingsService.getManyAsync as SinonStub).resolves({});
    const body = { ...cameraSettings, timelapseEndTime: "sunset" };

    const result = await updateCameraSettingsAsync(createRequest({ body }), mockResponse);

    assert.equal(result.statusCode, 400);
    assert.deepEqual("error" in result ? result.error.details : null, [
      "Dynamic solar/lunar time points require system.latitude to be configured.",
      "Dynamic solar/lunar time points require system.longitude to be configured.",
    ]);
  });

  it("accepts an update that leaves out saved solar/lunar times without a location", async () => {
    (mockSettingsService.getManyAsync as SinonStub).resolves({});
    const saved = { ...cameraSettings, timelapseStartTime: "sunrise", timelapseEndTime: "sunset" };
    (mockCameraManager.getCameraSettingsAsync as SinonStub).resolves(saved);
    const { timelapseStartTime: _start, timelapseEndTime: _end, ...body } = saved;

    const result = await updateCameraSettingsAsync(
      createRequest({ body: { ...body, enabled: false } }),
      mockResponse,
    );

    assert.equal(result.statusCode, 200);
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).calledOnce);
  });

  it("refuses an update that sends one solar/lunar time without a location", async () => {
    (mockSettingsService.getManyAsync as SinonStub).resolves({});
    const { timelapseStartTime: _start, ...body } = cameraSettings;

    const result = await updateCameraSettingsAsync(
      createRequest({ body: { ...body, timelapseEndTime: "sunset" } }),
      mockResponse,
    );

    assert.equal(result.statusCode, 400);
    assert.isTrue((mockCameraManager.updateCameraSettingsAsync as SinonStub).notCalled);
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

  it("deletes a camera", async () => {
    const result = await deleteCameraSettingsAsync(createRequest(), mockResponse);

    assert.equal(result.statusCode, 200);
    assert.isTrue(
      (mockCameraManager.deleteCameraSettingsAsync as SinonStub).calledOnceWithExactly(1),
    );
  });

  it("returns a 404 for reading or deleting a camera that does not exist", async () => {
    (mockCameraManager.getCameraSettingsAsync as SinonStub).resolves(null);
    (mockCameraManager.deleteCameraSettingsAsync as SinonStub).resolves(false);

    for (const handler of [getCameraSettingsAsync, deleteCameraSettingsAsync]) {
      const result = await handler(createRequest(), mockResponse);

      assert.equal(result.statusCode, 404);
      assert.deepEqual((result as ErrorResponse).error.details, ["Camera 1 was not found"]);
    }
  });

  describe("when the database fails", () => {
    function assertServiceUnavailable(result: SuccessResponse | ErrorResponse, detail: string) {
      assert.equal(result.statusCode, 503);
      const { name, details } = (result as ErrorResponse).error;
      assert.equal(name, "Service Unavailable");
      assert.deepEqual(details, [detail]);
    }

    it("returns a 503 for reading a camera", async () => {
      (mockCameraManager.getCameraSettingsAsync as SinonStub).rejects(new Error("DB Error"));

      const result = await getCameraSettingsAsync(createRequest(), mockResponse);

      assertServiceUnavailable(result, "Failed to retrieve camera settings: DB Error");
    });

    it("returns a 503 for deleting a camera", async () => {
      (mockCameraManager.deleteCameraSettingsAsync as SinonStub).rejects(new Error("DB Error"));

      const result = await deleteCameraSettingsAsync(createRequest(), mockResponse);

      assertServiceUnavailable(result, "Failed to delete camera: DB Error");
    });

    it("returns a 503 for a new camera whose location cannot be read", async () => {
      (mockSettingsService.getManyAsync as SinonStub).rejects(new Error("DB Error"));

      const result = await createCameraSettingsAsync(
        createRequest({
          body: { ...cameraSettings, timelapseStartTime: "sunrise", timelapseEndTime: "sunset" },
        }),
        mockResponse,
      );

      assertServiceUnavailable(result, "Failed to create camera settings: DB Error");
      assert.isTrue((mockCameraManager.addCameraSettingsAsync as SinonStub).notCalled);
    });
  });
});
