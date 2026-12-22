import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLocation } from "../../test/location";
import { apiFetch } from "../apiFetch";

function respondWith(status: number) {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(null, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("apiFetch", () => {
  it("adds the header that changes need and keeps the others", async () => {
    const fetchMock = respondWith(200);
    await apiFetch("http://sproot.test/api/v2/outputs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.method).toBe("POST");
    expect(Object.fromEntries(new Headers(init.headers))).toEqual({
      "content-type": "application/json",
      "x-sproot-request": "1",
    });
  });

  it("opens the login page once the session has ended", async () => {
    const { assign } = stubLocation("http://sproot.test/journals");
    respondWith(401);
    await apiFetch("http://sproot.test/api/v2/journals");
    expect(assign.mock.calls).toEqual([["/login?returnTo=%2Fjournals"]]);
  });

  it.each([
    ["a wrong password", 401, "authenticate/login"],
    ["a role that is too low", 403, "outputs"],
  ])("stays on the page after %s", async (_name, status, path) => {
    const { assign } = stubLocation("http://sproot.test/journals");
    respondWith(status);
    await apiFetch(`http://sproot.test/api/v2/${path}`);
    expect(assign).not.toHaveBeenCalled();
  });
});
