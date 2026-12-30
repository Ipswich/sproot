import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSystemLogStream } from "../useSystemLogStream";

class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn<() => void>();

  constructor() {
    streams.push(this);
  }
}

let streams: FakeEventSource[];

beforeEach(() => {
  streams = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

function renderStream(enabled: boolean) {
  const { result, rerender, unmount } = renderHook(
    (props) => useSystemLogStream(props.enabled),
    { initialProps: { enabled } },
  );
  return {
    status: () => [
      result.current.logConnectionState,
      result.current.logStreamError,
    ],
    messages: () => result.current.logEntries.map(({ message }) => message),
    setEnabled: (next: boolean) => rerender({ enabled: next }),
    unmount,
  };
}

const log = (message: string) => ({
  data: JSON.stringify({
    timestamp: "2026-03-20T10:00:00Z",
    level: "\u001b[32minfo\u001b[39m",
    message,
  }),
});

it("connects only while it is enabled", () => {
  const { status, setEnabled, unmount } = renderStream(false);
  expect(status()).toEqual(["disconnected", null]);
  expect(streams).toHaveLength(0);

  setEnabled(true);
  expect(status()).toEqual(["connecting", null]);
  act(() => streams[0]!.onopen!());
  expect(status()).toEqual(["connected", null]);

  setEnabled(false);
  expect(status()).toEqual(["disconnected", null]);
  expect(streams[0]!.close).toHaveBeenCalled();

  setEnabled(true);
  expect(status()).toEqual(["connecting", null]);
  expect(streams).toHaveLength(2);
  unmount();
  expect(streams[1]!.close).toHaveBeenCalled();
});

it("starts connecting at once when it starts enabled", () => {
  expect(renderStream(true).status()).toEqual(["connecting", null]);
});

it("keeps the messages while it is disabled", () => {
  const { messages, setEnabled } = renderStream(true);
  act(() => streams[0]!.onmessage!(log("first")));
  setEnabled(false);
  expect(messages()).toEqual(["first"]);
  setEnabled(true);
  act(() => streams[1]!.onmessage!(log("second")));
  expect(messages()).toEqual(["first", "second"]);
});

it("keeps an error until it is enabled again", () => {
  const { status, setEnabled } = renderStream(true);
  act(() => streams[0]!.onerror!());
  const interrupted = "Live stream interrupted. Retrying automatically.";
  expect(status()).toEqual(["reconnecting", interrupted]);

  setEnabled(false);
  expect(status()).toEqual(["disconnected", interrupted]);
  setEnabled(true);
  expect(status()).toEqual(["connecting", null]);
});

it("says when the server closed the stream", () => {
  const { status } = renderStream(true);
  streams[0]!.readyState = FakeEventSource.CLOSED;
  act(() => streams[0]!.onerror!());
  expect(status()).toEqual([
    "disconnected",
    "The server closed the live stream.",
  ]);
});

it("reports a message it cannot read and carries on", () => {
  const { messages, status } = renderStream(true);
  act(() => streams[0]!.onmessage!({ data: "{" }));
  expect(status()).toEqual(["connecting", "Received an unreadable log event."]);
  act(() => streams[0]!.onmessage!(log("next")));
  expect(status()).toEqual(["connected", null]);
  expect(messages()).toEqual(["next"]);
});
