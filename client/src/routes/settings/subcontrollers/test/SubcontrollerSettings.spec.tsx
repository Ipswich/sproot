import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { type ApiFailure, stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import SubcontrollerSettings from "../SubcontrollerSettings";

const REFUSED = { status: 503, details: ["Refused"] };
const SINCE = "2026-01-02T03:04:05.000Z";
const connected = {
  online: true,
  version: "1.0.0",
  status: { state: "connected", detail: null, since: SINCE },
};

function renderPage(
  overrides: Record<string, unknown> = {},
  failures: Record<string, ApiFailure> = {},
) {
  const responses: Record<string, unknown> = {
    "GET /subcontrollers": {
      recognized: [
        { id: 1, name: "Greenhouse", hostName: "sproot-a.local" },
        { id: 2, name: "bench", hostName: "sproot-b.local" },
      ],
      unrecognized: [],
    },
    "GET /subcontrollers/1/connection-status": connected,
    "GET /subcontrollers/2/connection-status": connected,
    "GET /subcontrollers/1/hotspot-password": { hotspotPassword: "secret-ap" },
    "GET /subcontrollers/firmware/esp32/manifest": { version: "1.1.0" },
    "GET /subcontrollers/firmware/esp32/ota-update/1": { state: "idle" },
    "POST /subcontrollers/firmware/esp32/ota-update/1": {
      message: "Started",
      update: { state: "updating", version: "1.1.0", size: 200, received: 50 },
    },
    "PATCH /subcontrollers/1": {},
    "DELETE /subcontrollers/1": {},
    ...overrides,
  };
  const api = stubApi(responses);
  for (const [route, failure] of Object.entries(failures)) {
    api.fail(route, failure);
  }
  renderWithProviders(<SubcontrollerSettings />);
  return { api, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

async function openEdit(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Edit Greenhouse" }),
  );
  return screen.findByRole("dialog", { name: "Edit Subcontroller" });
}
const expectClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const button = (name: string) => screen.getByRole("button", { name });

describe("SubcontrollerSettings", () => {
  it("lists the subcontrollers by name with their connection", async () => {
    renderPage();
    await screen.findByText("Greenhouse");
    expect(
      screen
        .getAllByRole("button", { name: /^Edit/ })
        .map((edit) => edit.getAttribute("aria-label")),
    ).toEqual(["Edit bench", "Edit Greenhouse"]);
    await waitFor(() =>
      expect(screen.getAllByRole("img", { name: "Connected" })).toHaveLength(2),
    );
  });

  it("says why when the subcontrollers cannot be loaded", async () => {
    renderPage({}, { "GET /subcontrollers": REFUSED });
    expect(await screen.findByText("Refused")).toBeVisible();
  });

  it("does not call a device unreachable when its status is unknown", async () => {
    renderPage(
      {},
      {
        "GET /subcontrollers/1/connection-status": REFUSED,
        "GET /subcontrollers/2/connection-status": REFUSED,
      },
    );
    await waitFor(() =>
      expect(screen.getAllByRole("img", { name: "Unknown" })).toHaveLength(2),
    );
  });

  it("renames a subcontroller", async () => {
    const { api, user } = renderPage();
    const dialog = await openEdit(user);
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    expect(name).toHaveValue("Greenhouse");
    await user.type(name, " 2");
    await user.click(button("Save Changes"));

    await expectClosed();
    expect(api.changes()).toMatchObject([
      {
        method: "PATCH",
        path: "/subcontrollers/1",
        body: { name: "Greenhouse 2" },
      },
    ]);
  });

  it("refuses a blank name until it is filled in", async () => {
    const { api, user } = renderPage();
    const dialog = await openEdit(user);
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "  ");
    await user.click(button("Save Changes"));

    expect(within(dialog).getByText("Name is required")).toBeVisible();
    expect(api.changes()).toEqual([]);

    await user.type(name, "Bench");
    expect(within(dialog).queryByText("Name is required")).toBeNull();
    await user.click(button("Save Changes"));
    await expectClosed();
    expect(api.changes()).toHaveLength(1);
  });

  it("deletes a subcontroller", async () => {
    const { api, user } = renderPage();
    await confirmDelete(user, await openEdit(user));
    await expectClosed();
    expect(api.changes()).toMatchObject([
      { method: "DELETE", path: "/subcontrollers/1" },
    ]);
  });

  it.each([
    ["renaming", "PATCH /subcontrollers/1"],
    ["deleting", "DELETE /subcontrollers/1"],
  ])("stays open and shows why when %s fails", async (action, route) => {
    const { user } = renderPage({}, { [route]: REFUSED });
    const dialog = await openEdit(user);
    if (action === "renaming") {
      await user.click(button("Save Changes"));
    } else {
      await confirmDelete(user, dialog);
    }
    expect(await screen.findByText("Refused")).toBeVisible();
    expect(dialog).toBeVisible();
  });

  it("shows the hotspot password only when asked", async () => {
    const { api, user } = renderPage();
    await openEdit(user);
    expect(
      api.requests.some(({ path }) => path.endsWith("hotspot-password")),
    ).toBe(false);
    await user.click(button("Show hotspot password"));
    expect(await screen.findByText("secret-ap")).toBeVisible();
    await user.click(button("Hide hotspot password"));
    expect(screen.queryByText("secret-ap")).toBeNull();
  });

  it("offers to set up a device that is not adopted", async () => {
    const { user } = renderPage({
      "GET /subcontrollers/1/connection-status": {
        online: false,
        status: { state: "notAdopted", detail: null, since: SINCE },
      },
    });
    await openEdit(user);
    await user.click(
      await screen.findByRole("button", { name: "Set up over USB" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Set up Greenhouse over USB" }),
    ).toBeVisible();
  });

  describe("firmware", () => {
    it("marks only the connected devices with older firmware", async () => {
      const { api } = renderPage({
        "GET /subcontrollers/2/connection-status": {
          ...connected,
          version: "1.1.0",
        },
      });
      const icon = await screen.findByRole("img", {
        name: "Firmware update available",
      });
      expect(icon.closest("tr")).toHaveTextContent("Greenhouse");
      await waitFor(() =>
        expect(screen.getAllByRole("img", { name: "Connected" })).toHaveLength(
          2,
        ),
      );
      expect(
        screen.getAllByRole("img", { name: "Firmware update available" }),
      ).toHaveLength(1);
      expect(
        api.requests.filter(({ path }) => path.endsWith("/manifest")),
      ).toHaveLength(1);
    });

    it("still shows the connection when the published version cannot be loaded", async () => {
      renderPage(
        {},
        { "GET /subcontrollers/firmware/esp32/manifest": REFUSED },
      );
      await waitFor(() =>
        expect(screen.getAllByRole("img", { name: "Connected" })).toHaveLength(
          2,
        ),
      );
      expect(
        screen.queryByRole("img", { name: "Firmware update available" }),
      ).toBeNull();
    });

    it("updates over the network and shows the progress", async () => {
      const { api, user } = renderPage();
      await openEdit(user);
      const update = button("Update over the network");
      await waitFor(() => expect(update).toBeEnabled());
      await user.click(update);
      expect(await screen.findByText("Updating to 1.1.0: 25%")).toBeVisible();
      expect(api.changes()).toHaveLength(1);
    });

    it.each([
      ["it already runs Sproot's version", { ...connected, version: "1.1.0" }],
      ["it is offline", { ...connected, online: false }],
    ])("cannot update when %s", async (_, status) => {
      const { user } = renderPage({
        "GET /subcontrollers/1/connection-status": status,
      });
      await openEdit(user);
      await screen.findByText(`Current version: ${status.version}`);
      await screen.findByText("Sproot's version: 1.1.0");
      expect(button("Update over the network")).toBeDisabled();
    });

    it("shows why an update did not start", async () => {
      const { user } = renderPage(
        {},
        { "POST /subcontrollers/firmware/esp32/ota-update/1": REFUSED },
      );
      await openEdit(user);
      await waitFor(() =>
        expect(button("Update over the network")).toBeEnabled(),
      );
      await user.click(button("Update over the network"));
      expect(await screen.findByText("Refused")).toBeVisible();
    });
  });
});
