import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApplicationSettings,
  ApplicationSettingsUpdate,
} from "@sproot/common/api/v2/Schemas";
import { stubApi } from "../../../../test/api";
import { chooseOption } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import NotificationPreferencesPanel from "../NotificationPreferencesPanel";

const SAVED: Partial<ApplicationSettings> = {
  "notifications.stale_after": "10 minutes",
  "notifications.max_delivery_age": "1 hour",
  "notifications.episode_retention": null,
  "notifications.temperature_unit": "celsius",
  "notifications.heartbeat_url": "https://hc-ping.com/****",
};

function renderPanel() {
  const responses: Record<string, unknown> = {
    "GET /settings": SAVED,
    "PATCH /settings": null,
  };
  const api = stubApi(responses);
  renderWithProviders(<NotificationPreferencesPanel />);
  return { api, responses, user: userEvent.setup() };
}

const save = () => screen.findByRole("button", { name: "Save settings" });

afterEach(() => vi.unstubAllGlobals());

describe("NotificationPreferencesPanel", () => {
  it("has nothing to save until something changes", async () => {
    const { user } = renderPanel();
    expect(await save()).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: "°F" }));
    expect(await save()).toBeEnabled();

    await user.click(screen.getByRole("radio", { name: "°C" }));
    expect(await save()).toBeDisabled();
  });

  it("saves only what changed", async () => {
    const { api, responses, user } = renderPanel();
    await save();
    await user.click(screen.getByRole("radio", { name: "°F" }));
    await chooseOption(user, "Readings are out of date after", "Never");
    const changes: ApplicationSettingsUpdate = {
      "notifications.stale_after": null,
      "notifications.temperature_unit": "fahrenheit",
    };
    responses["GET /settings"] = { ...SAVED, ...changes };
    await user.click(await save());

    await waitFor(() =>
      expect(api.changes()).toEqual([
        { method: "PATCH", path: "/settings", body: changes },
      ]),
    );
    await waitFor(async () => expect(await save()).toBeDisabled());
    expect(screen.getByRole("radio", { name: "°F" })).toBeChecked();
  });

  it("says that it saved until something else changes", async () => {
    const { responses, user } = renderPanel();
    await save();
    await user.click(screen.getByRole("radio", { name: "°F" }));
    responses["GET /settings"] = {
      ...SAVED,
      "notifications.temperature_unit": "fahrenheit",
    };
    await user.click(await save());

    await waitFor(async () => expect(await save()).toBeDisabled());
    expect(
      await screen.findByText("Notification settings saved."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "°C" }));
    expect(
      screen.queryByText("Notification settings saved."),
    ).not.toBeInTheDocument();
  });

  it("replaces the heartbeat address with one that is masked the same", async () => {
    const { api, user } = renderPanel();
    await user.type(
      await screen.findByRole("textbox", { name: "Heartbeat URL" }),
      " https://hc-ping.com/basil ",
    );
    await user.click(await save());

    await waitFor(() =>
      expect(api.changes()[0]?.body).toEqual({
        "notifications.heartbeat_url": "https://hc-ping.com/basil",
      }),
    );
    expect(
      await screen.findByText("Notification settings saved."),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Heartbeat URL" })).toHaveValue(
      "",
    );
    expect(await save()).toBeDisabled();
  });

  it("removes the heartbeat address", async () => {
    const { api, user } = renderPanel();
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await user.click(await save());

    await waitFor(() =>
      expect(api.changes()[0]?.body).toEqual({
        "notifications.heartbeat_url": null,
      }),
    );
  });

  it("says why saving failed and keeps the changes", async () => {
    const { api, user } = renderPanel();
    api.fail("PATCH /settings", { status: 400, details: ["Not a valid URL."] });
    const heartbeat = await screen.findByRole("textbox", {
      name: "Heartbeat URL",
    });
    await user.type(heartbeat, "nowhere");
    await user.click(await save());

    expect(await screen.findByText("Not a valid URL.")).toBeInTheDocument();
    expect(heartbeat).toHaveValue("nowhere");
    expect(await save()).toBeEnabled();
  });

  it("says when the settings could not be loaded", async () => {
    stubApi();
    renderWithProviders(<NotificationPreferencesPanel />);

    expect(
      await screen.findByText("Could not load settings."),
    ).toBeInTheDocument();
  });
});
