import { vi } from "vitest";

/** Replaces `window.location`, which jsdom does not let a page leave, and returns the calls that would leave it. */
export function stubLocation(url: string) {
  const assign = vi.fn<(url: string) => void>();
  const reload = vi.fn<() => void>();
  vi.stubGlobal("location", Object.assign(new URL(url), { assign, reload }));
  return { assign, reload };
}
