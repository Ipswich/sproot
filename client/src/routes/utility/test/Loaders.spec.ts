import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";

let api: ReturnType<typeof stubApi>;
let loaders: typeof import("../Loaders");
beforeEach(async () => {
  vi.resetModules();
  loaders = await import("../Loaders");
  api = stubApi({
    "GET /sensors/reading-types": {},
    "GET /outputs": {},
    "GET /camera": [],
  });
});
const cameraRequests = () =>
  api.requests.filter(({ path }) => path === "/camera").length;

describe("rootLoader", () => {
  it("shares one load between the pages that need it", async () => {
    await Promise.all([loaders.rootLoader(), loaders.rootLoader()]);
    await loaders.rootLoader();
    expect(cameraRequests()).toBe(1);
  });

  it("loads again after something changed", async () => {
    await loaders.rootLoader();
    loaders.clearRootData();
    await loaders.rootLoader();
    expect(cameraRequests()).toBe(2);
  });

  it("tries again after a failure", async () => {
    api.fail("GET /camera", { status: 503, details: ["Away"] });
    await expect(loaders.rootLoader()).rejects.toThrow("Away");
    api.stopFailing("GET /camera");
    await expect(loaders.rootLoader()).resolves.toMatchObject({
      cameraSettings: [],
    });
  });
});
