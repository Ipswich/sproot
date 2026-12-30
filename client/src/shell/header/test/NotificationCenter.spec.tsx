import type { IActiveNotification } from "@sproot/common/automation/IActiveNotification";
import { useQueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import NotificationCenter from "../NotificationCenter";

const STORAGE_KEY = "sproot.activeNotificationStates";
const HOUR = 60 * 60_000;
const ROUTE = "GET /notification-actions/active";

const notification = (notificationId: number, subject: string, episodeId = 1) =>
  ({
    notificationId,
    subject,
    content: `${subject} content`,
    payload: { automationName: "Climate" },
    conditionsMet: true,
    episode: {
      id: episodeId,
      triggeredAt: "2026-03-20T10:00:00Z",
      unknownSince: null,
    },
  }) as IActiveNotification;

const HOT = notification(1, "Too hot");
const DRY = notification(2, "Too dry");

function Reload() {
  const queryClient = useQueryClient();
  return (
    <button onClick={() => void queryClient.refetchQueries()}>Reload</button>
  );
}

const store = (states: Record<string, { state: string; expiresAt: number }>) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(states));
const stored = () =>
  Object.fromEntries(
    Object.entries(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<
        string,
        { state: string }
      >,
    ).map(([key, { state }]) => [key, state]),
  );

async function openCenter(notifications: IActiveNotification[]) {
  const responses: Record<string, unknown> = {
    [ROUTE]: { lastRunAt: 0, notifications },
  };
  const api = stubApi(responses);
  const user = userEvent.setup();
  renderWithProviders(
    <>
      <NotificationCenter />
      <Reload />
    </>,
  );
  await user.click(screen.getByRole("button", { name: "View notifications" }));
  await screen.findByText("Active");

  // A real click outside the list would close it.
  const reload = async () => {
    const before = api.requests.length;
    fireEvent.click(screen.getByText("Reload"));
    await waitFor(() => expect(api.requests).toHaveLength(before + 1));
  };
  return {
    api,
    user,
    reload,
    load: async (next: IActiveNotification[]) => {
      responses[ROUTE] = { lastRunAt: 0, notifications: next };
      await reload();
    },
  };
}

const activeCount = (count: number) => screen.findByText(`${count} active`);
const newBadges = () => screen.queryAllByText("New").length;

describe("NotificationCenter", () => {
  it("moves a notification to the read ones once it is opened", async () => {
    const { user } = await openCenter([HOT, DRY]);
    expect(await activeCount(2)).toBeInTheDocument();
    await user.click(screen.getByText("Too hot"));

    expect(await activeCount(1)).toBeInTheDocument();
    expect(await screen.findByText(/^Triggered by Climate/)).toBeVisible();
    expect(newBadges()).toBe(1);
    expect(stored()).toEqual({ "1:1": "read" });
  });

  it("hides a dismissed notification", async () => {
    const { user } = await openCenter([HOT, DRY]);
    await activeCount(2);
    await user.click(
      screen.getAllByRole("button", { name: "Dismiss notification" })[0]!,
    );
    expect(await activeCount(1)).toBeInTheDocument();
    expect(screen.queryByText("Too hot")).toBeNull();
    expect(stored()).toEqual({ "1:1": "dismissed" });
  });

  it("restores what was read, dismissed or has expired", async () => {
    store({
      "1:1": { state: "read", expiresAt: Date.now() + HOUR },
      "2:1": { state: "dismissed", expiresAt: Date.now() + HOUR },
      "3:1": { state: "dismissed", expiresAt: Date.now() - HOUR },
    });
    await openCenter([HOT, DRY, notification(3, "Too wet")]);
    expect(await activeCount(1)).toBeInTheDocument();
    expect(screen.getByText("Too hot")).toBeInTheDocument();
    expect(screen.queryByText("Too dry")).toBeNull();
    expect(screen.getByText("Too wet")).toBeInTheDocument();
    expect(stored()).toEqual({ "1:1": "read", "2:1": "dismissed" });
  });

  it("forgets a notification that is no longer active", async () => {
    store({ "1:1": { state: "dismissed", expiresAt: Date.now() + HOUR } });
    const { load } = await openCenter([HOT]);
    expect(await activeCount(0)).toBeInTheDocument();
    expect(stored()).toEqual({ "1:1": "dismissed" });

    await load([DRY]);
    expect(await activeCount(1)).toBeInTheDocument();
    expect(stored()).toEqual({});

    await load([HOT]);
    expect(await screen.findByText("Too hot")).toBeInTheDocument();
    expect(await activeCount(1)).toBeInTheDocument();
  });

  it("shows a new episode of a dismissed notification", async () => {
    store({ "1:1": { state: "dismissed", expiresAt: Date.now() + HOUR } });
    await openCenter([notification(1, "Too hot", 2)]);
    expect(await activeCount(1)).toBeInTheDocument();
    expect(stored()).toEqual({});
  });

  it("keeps what is stored when loading fails", async () => {
    store({ "1:1": { state: "read", expiresAt: Date.now() + HOUR } });
    const { api, reload } = await openCenter([HOT]);
    await activeCount(0);
    api.fail(ROUTE, { status: 503, details: ["Database error."] });
    await reload();
    expect(
      await screen.findByText("Unable to load notifications."),
    ).toBeInTheDocument();
    expect(stored()).toEqual({ "1:1": "read" });
  });

  it("keeps what was read in one of two lists when the notifications change", async () => {
    const responses: Record<string, unknown> = {
      [ROUTE]: { lastRunAt: 0, notifications: [HOT] },
    };
    stubApi(responses);
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <NotificationCenter />
        <NotificationCenter />
        <Reload />
      </>,
    );
    await user.click(
      screen.getAllByRole("button", { name: "View notifications" })[0]!,
    );
    await user.click(await screen.findByText("Too hot"));
    expect(stored()).toEqual({ "1:1": "read" });

    responses[ROUTE] = {
      lastRunAt: 1,
      notifications: [{ ...HOT, content: "Now 31 °C" }],
    };
    fireEvent.click(screen.getByText("Reload"));
    expect(await screen.findByText("Now 31 °C")).toBeInTheDocument();
    expect(stored()).toEqual({ "1:1": "read" });
  });
});
