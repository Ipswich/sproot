import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../test/api";
import { ApiError, queryBuilder, requestAsync } from "../api";

describe("requestAsync", () => {
  it("returns the data of the response", async () => {
    stubApi({ "GET /outputs": [1, 2] });
    expect(await requestAsync("GET", "/outputs", "Failed")).toEqual([1, 2]);
  });

  it("sends a body as JSON, and no content type without one", async () => {
    stubApi({ "POST /outputs": {}, "DELETE /outputs/1": {} });
    await requestAsync("POST", "/outputs", "Failed", { name: "Pump" });
    await requestAsync("DELETE", "/outputs/1", "Failed");

    const [post, remove] = vi.mocked(fetch).mock.calls.map(([, init]) => init);
    const contentType = (init?: RequestInit) =>
      new Headers(init?.headers).get("Content-Type");
    expect(contentType(post)).toBe("application/json");
    expect(post?.body).toBe('{"name":"Pump"}');
    expect(contentType(remove)).toBeNull();
    expect(remove).toMatchObject({ method: "DELETE", mode: "cors" });
    expect(remove).not.toHaveProperty("body");
  });

  it("throws the server's reasons and status when it refuses", async () => {
    stubApi().fail("GET /outputs", {
      status: 400,
      details: ["Bad pin", "Bad name"],
    });

    const error = await requestAsync("GET", "/outputs", "Failed").catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      message: "Bad pin, Bad name",
      statusCode: 400,
    });
  });

  it.each([
    [
      "the kind of error",
      { error: { name: "Not Found", details: [] } },
      "Not Found",
    ],
    ["the fallback message", {}, "Failed"],
  ])("throws %s without reasons", async (_name, body, message) => {
    vi.stubGlobal("fetch", async () => Response.json(body, { status: 404 }));
    await expect(requestAsync("GET", "/outputs", "Failed")).rejects.toThrow(
      new ApiError(message, 404),
    );
  });

  it("throws the status when the answer is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response("<html></html>", { status: 502 }),
    );
    await expect(requestAsync("GET", "/outputs", "Failed")).rejects.toThrow(
      "Failed (HTTP 502)",
    );
  });
});

describe("queryBuilder", () => {
  it("leaves out only the parameters without a value", () => {
    expect(
      queryBuilder({ address: undefined, filterUsed: false, id: 0, pin: "1" }),
    ).toBe("filterUsed=false&id=0&pin=1");
  });

  it("does not accept undefined for a required parameter", () => {
    queryBuilder<{ id: number; limit?: number }>({ id: 1, limit: undefined });
    // @ts-expect-error The id is required.
    queryBuilder<{ id: number; limit?: number }>({ id: undefined });
  });

  it("repeats the parameter for each item of a list", () => {
    expect(queryBuilder({ aggregates: ["min", "max"], readingTypes: [] })).toBe(
      "aggregates=min&aggregates=max",
    );
  });

  it("encodes names and values", () => {
    const query = {
      "timeRange.start": "2026-03-20T10:00:00+01:00",
      downsample: "15 minutes",
      cursor: "a&b=",
    };
    expect(
      Object.fromEntries(new URLSearchParams(queryBuilder(query))),
    ).toEqual(query);
  });
});
