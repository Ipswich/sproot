import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { AUTHENTICATION_OFF, sessionOf } from "../../../test/sessions";

let api: ReturnType<typeof stubApi>;
let responses: Record<string, unknown>;
let loaders: typeof import("../Loaders");
beforeEach(async () => {
  vi.resetModules();
  loaders = await import("../Loaders");
  responses = {
    "GET /authenticate/session": AUTHENTICATION_OFF,
    "GET /sensors/reading-types": {},
    "GET /outputs": {},
    "GET /camera": [],
  };
  api = stubApi(responses);
});
afterEach(() => vi.unstubAllGlobals());
const cameraRequests = () =>
  api.requests.filter(({ path }) => path === "/camera").length;

describe("rootLoader", () => {
  it("shares one load between the pages that need it", async () => {
    await Promise.all([loaders.rootLoader(), loaders.rootLoader()]);
    await loaders.rootLoader();
    expect(cameraRequests()).toBe(1);
  });

  it("opens the login page, and loads nothing else, when nobody is logged in", async () => {
    responses["GET /authenticate/session"] = {
      ...sessionOf("viewer"),
      user: null,
    };
    vi.stubGlobal("location", new URL("http://sproot.test/journals/3?tag=1"));
    const redirect = await loaders
      .rootLoader()
      .catch((thrown: unknown) => thrown);
    expect((redirect as Response).headers.get("Location")).toBe(
      "/login?returnTo=%2Fjournals%2F3%3Ftag%3D1",
    );
    expect(api.requests).toHaveLength(1);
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

describe("loginLoader", () => {
  const locationOf = async () => {
    const thrown = await loaders
      .loginLoader()
      .catch((reason: unknown) => reason);
    return (thrown as Response).headers.get("Location");
  };

  it("returns the session when someone has to log in", async () => {
    const session = { ...sessionOf("viewer"), user: null, passwordOnly: true };
    responses["GET /authenticate/session"] = session;
    expect(await loaders.loginLoader()).toEqual(session);
  });

  it("leaves the login page when logged in, or when authentication is off", async () => {
    vi.stubGlobal(
      "location",
      new URL("http://sproot.test/login?returnTo=/automations"),
    );
    expect(await locationOf()).toBe("http://sproot.test/automations");
    responses["GET /authenticate/session"] = sessionOf("viewer");
    expect(await locationOf()).toBe("http://sproot.test/automations");
  });
});
