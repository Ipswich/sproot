import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import DeviceZonesModal from "../DeviceZonesModal";

async function renderModal() {
  const responses: Record<string, unknown> = {
    "GET /device-zones": [
      { id: 1, name: "Shelf" },
      { id: 2, name: "bench" },
    ],
    "POST /device-zones": {},
    "PATCH /device-zones/1": {},
    "DELETE /device-zones/1": {},
  };
  const api = stubApi(responses);
  renderWithProviders(<DeviceZonesModal modalOpened closeModal={() => {}} />);
  await screen.findByDisplayValue("Shelf");
  return { api, responses, user: userEvent.setup() };
}
const zoneName = (id: number) => screen.getByLabelText(`Name of zone ${id}`);
const button = (name: string) => screen.getByRole("button", { name });

describe("DeviceZonesModal", () => {
  it("lists the zones by name", async () => {
    await renderModal();
    expect(
      screen
        .getAllByLabelText<HTMLInputElement>(/^Name of zone/)
        .map(({ value }) => value),
    ).toEqual(["bench", "Shelf"]);
  });

  it("adds a zone", async () => {
    const { api, user } = await renderModal();
    expect(button("Add zone")).toBeDisabled();
    await user.type(screen.getByLabelText("New zone name"), " Tent ");
    await user.click(button("Add zone"));

    await waitFor(() =>
      expect(screen.getByLabelText("New zone name")).toHaveValue(""),
    );
    expect(api.changes()).toMatchObject([
      { method: "POST", path: "/device-zones", body: { name: "Tent" } },
    ]);
  });

  it("renames a zone without losing what is typed for another", async () => {
    const { api, responses, user } = await renderModal();
    await user.type(zoneName(2), " two");
    await user.type(zoneName(1), " one ");
    responses["GET /device-zones"] = [
      { id: 1, name: "Shelf one" },
      { id: 2, name: "bench" },
    ];
    await user.click(button("Save zone 1"));

    await waitFor(() =>
      expect(api.changes()).toMatchObject([
        { path: "/device-zones/1", body: { name: "Shelf one" } },
      ]),
    );
    await waitFor(() =>
      expect(
        api.requests.filter(({ path }) => path === "/device-zones").length,
      ).toBeGreaterThan(1),
    );
    await waitFor(() => expect(zoneName(1)).toHaveValue("Shelf one"));
    expect(zoneName(2)).toHaveValue("bench two");
  });

  it("does not save an empty name", async () => {
    const { user } = await renderModal();
    await user.clear(zoneName(1));
    expect(button("Save zone 1")).toBeDisabled();
  });

  it.each([
    ["adding", "POST /device-zones"],
    ["renaming", "PATCH /device-zones/1"],
    ["deleting", "DELETE /device-zones/1"],
  ])("shows why when %s fails, and keeps the text", async (action, route) => {
    const { api, user } = await renderModal();
    api.fail(route, { status: 503, details: ["Refused"] });
    if (action === "adding") {
      await user.type(screen.getByLabelText("New zone name"), "Tent");
      await user.click(button("Add zone"));
    } else if (action === "renaming") {
      await user.type(zoneName(1), " one");
      await user.click(button("Save zone 1"));
    } else {
      await confirmDelete(
        user,
        zoneName(1).closest<HTMLElement>(".mantine-Paper-root")!,
      );
    }

    expect(await screen.findByText("Refused")).toBeVisible();
    if (action === "adding") {
      expect(screen.getByLabelText("New zone name")).toHaveValue("Tent");
    }
    if (action === "renaming") {
      expect(zoneName(1)).toHaveValue("Shelf one");
    }
  });
});
