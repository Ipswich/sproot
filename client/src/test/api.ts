import { vi } from "vitest";

export interface ApiRequest {
  method: string;
  path: string;
  /** The parsed JSON, or the file that was sent. */
  body: unknown;
}

/** The status and error details of a failed response. */
export interface ApiFailure {
  status: number;
  details: string[];
}

/**
 * Stubs `fetch` with the `content.data` to answer each "METHOD /path" with, relative to `/api/v2`, and returns the
 * requests made. Any other request fails with a 404.
 */
export function stubApi(responses: Record<string, unknown> = {}) {
  const failures = new Map<string, ApiFailure>();
  const requests: ApiRequest[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const method = init?.method ?? "GET";
      const path = new URL(String(input)).pathname.replace("/api/v2", "");
      const route = `${method} ${path}`;
      requests.push({
        method,
        path,
        body:
          typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
      });

      const failure =
        failures.get(route) ??
        (route in responses
          ? undefined
          : { status: 404, details: [`No stub for ${route}`] });
      if (failure) {
        return Response.json(
          { error: { name: "Error", url: path, details: failure.details } },
          { status: failure.status },
        );
      }
      return Response.json({ content: { data: responses[route] } });
    }),
  );

  return {
    requests,
    /** The requests that change something, which leaves out every GET. */
    changes: () => requests.filter(({ method }) => method !== "GET"),
    fail: (route: string, failure: ApiFailure) => failures.set(route, failure),
    stopFailing: (route: string) => failures.delete(route),
  };
}
