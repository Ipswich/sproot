import { describe, expect, it } from "vitest";

const sources = import.meta.glob<string>(
  ["../../**/*.{ts,tsx}", "!../../**/test/**"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

describe("requests", () => {
  it("are sent with apiFetch, since the server refuses changes without its header", () => {
    const callers = Object.keys(sources).filter((path) =>
      /(?<![\w.])fetch\(/.test(sources[path]!),
    );
    expect(callers).toEqual(["../apiFetch.ts"]);
  });
});
