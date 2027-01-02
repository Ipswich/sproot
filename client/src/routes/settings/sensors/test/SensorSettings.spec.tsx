import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Sensor } from "@sproot/common/api/v2/Schemas";
import { ModelList, Models } from "@sproot/common/sensors/Models";
import { describe, expect, it } from "vitest";
import { type ApiFailure, stubApi } from "../../../../test/api";
import { chooseOption, confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import SensorSettings from "../SensorSettings";

const SENSOR = {
  id: 1,
  name: "Bench",
  model: Models.ESP32_ADS1115,
  subcontrollerId: 9,
  address: "0x48",
  pin: "1",
  color: "#2f9e44",
  deviceZoneId: 2,
} as Sensor;
const device = (address: string, pins: string[] | null) => ({ address, pins });

function renderPage(failures: Record<string, ApiFailure> = {}) {
  const responses: Record<string, unknown> = {
    "GET /sensors": [SENSOR],
    "GET /sensors/supported-models": ModelList,
    "GET /device-zones": [{ id: 2, name: "Bench zone" }],
    "GET /subcontrollers": {
      recognized: [
        { id: 9, name: "First ESP32" },
        { id: 10, name: "Second ESP32" },
      ],
      unrecognized: [],
    },
    "GET /sensors/available-devices/ESP32_ADS1115/": [
      device("0x48", ["0", "1"]),
    ],
    "GET /sensors/available-devices/ADS1115/": [device("0x4a", ["2"])],
    "GET /sensors/available-devices/BME280/": [device("0x76", null)],
    "POST /sensors": {},
    "PATCH /sensors/1": {},
    "DELETE /sensors/1": {},
  };
  const api = stubApi(responses);
  for (const [route, failure] of Object.entries(failures)) {
    api.fail(route, failure);
  }
  renderWithProviders(<SensorSettings />);
  return { api, responses, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

async function openNew(user: User) {
  await screen.findByText("Bench");
  await user.click(screen.getByRole("button", { name: "Add Sensor" }));
  return screen.findByRole("dialog");
}
async function openEdit(user: User) {
  await user.click(await screen.findByRole("button", { name: "Edit Bench" }));
  return screen.findByRole("dialog");
}
const nameDevice = (user: User, name: string) =>
  user.type(screen.getByRole("textbox", { name: "Name" }), name);
const submit = async (user: User, name: string) =>
  user.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
const expectClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const input = (name: string) => screen.getByRole("combobox", { name });

describe("SensorSettings", () => {
  it("says why when the sensors cannot be loaded", async () => {
    renderPage({ "GET /sensors": { status: 503, details: ["Refused"] } });
    expect(await screen.findByText("Refused")).toBeVisible();
  });

  it("adds a sensor without pins", async () => {
    const { api, user } = renderPage();
    const dialog = await openNew(user);
    await user.type(
      within(dialog).getByRole("textbox", { name: "Name" }),
      "Air",
    );
    await chooseOption(user, "Model", "BME280");
    await waitFor(() => expect(input("Address")).toHaveValue("0x76"));
    expect(screen.queryByRole("combobox", { name: "Pin" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Host" })).toBeNull();
    await submit(user, "Add Sensor");

    await expectClosed();
    expect(api.changes()).toMatchObject([
      {
        method: "POST",
        path: "/sensors",
        body: {
          name: "Air",
          model: "BME280",
          address: "0x76",
          pin: null,
          subcontrollerId: null,
          deviceZoneId: null,
        },
      },
    ]);
  });

  it("adds an ESP32 sensor with its host and pin", async () => {
    const { api, user } = renderPage();
    await openNew(user);
    await nameDevice(user, "Air");
    await chooseOption(user, "Model", "ESP32 ADS1115");
    await chooseOption(user, "Host", "Second ESP32");
    await waitFor(() => expect(input("Pin")).toHaveValue("0"));
    await submit(user, "Add Sensor");

    await expectClosed();
    expect(api.changes()).toMatchObject([
      { body: { subcontrollerId: 10, address: "0x48", pin: "0" } },
    ]);
  });

  it("does not save a sensor with a blank name", async () => {
    const { api, user } = renderPage();
    await openEdit(user);
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "  ");
    await submit(user, "Update Sensor");

    expect(
      await screen.findByText("Name must be between 1 and 64 characters"),
    ).toBeVisible();
    expect(api.changes()).toEqual([]);
  });

  it("starts empty again after a sensor was added", async () => {
    const { user } = renderPage();
    await user.type(
      within(await openNew(user)).getByRole("textbox", { name: "Name" }),
      "Air",
    );
    await chooseOption(user, "Model", "BME280");
    await waitFor(() => expect(input("Address")).toHaveValue("0x76"));
    await submit(user, "Add Sensor");
    await expectClosed();

    const dialog = await openNew(user);
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue(
      "",
    );
    expect(input("Model")).toHaveValue("");
  });

  it("keeps the saved address and pin while editing", async () => {
    const { api, user } = renderPage();
    const dialog = await openEdit(user);
    expect(input("Host")).toHaveValue("First ESP32");
    await waitFor(() => expect(input("Pin")).toHaveValue("1"));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Name" }),
      " 2",
    );
    await submit(user, "Update Sensor");

    await expectClosed();
    expect(api.changes()).toMatchObject([
      {
        method: "PATCH",
        path: "/sensors/1",
        body: {
          name: "Bench 2",
          subcontrollerId: 9,
          address: "0x48",
          pin: "1",
          deviceZoneId: 2,
        },
      },
    ]);
  });

  it("releases the host when the new model has none", async () => {
    const { api, user } = renderPage();
    await openEdit(user);
    await chooseOption(user, "Model", "BME280");
    await waitFor(() => expect(input("Address")).toHaveValue("0x76"));
    await submit(user, "Update Sensor");

    await expectClosed();
    expect(api.changes()).toMatchObject([
      { body: { model: "BME280", subcontrollerId: null, pin: null } },
    ]);
  });

  it("does not keep the address of another host", async () => {
    const { responses, user } = renderPage();
    await openEdit(user);
    await waitFor(() => expect(input("Address")).toHaveValue("0x48"));
    responses["GET /sensors/available-devices/ESP32_ADS1115/"] = [
      device("0x49", ["3"]),
    ];
    await chooseOption(user, "Host", "Second ESP32");

    await waitFor(() => expect(input("Address")).toHaveValue("0x49"));
    expect(input("Pin")).toHaveValue("3");
  });

  it("starts at the first pin of another host with the same address", async () => {
    const { user } = renderPage();
    await openEdit(user);
    await waitFor(() => expect(input("Pin")).toHaveValue("1"));
    await chooseOption(user, "Host", "Second ESP32");
    await waitFor(() => expect(input("Pin")).toHaveValue("0"));
    expect(input("Address")).toHaveValue("0x48");
  });

  it("keeps the model when it is picked again", async () => {
    const { user } = renderPage();
    await openEdit(user);
    await chooseOption(user, "Model", "ESP32 ADS1115");
    expect(input("Model")).toHaveValue("ESP32 ADS1115");
  });

  it.each([
    ["adding", "POST /sensors"],
    ["saving", "PATCH /sensors/1"],
    ["deleting", "DELETE /sensors/1"],
  ])("stays open and shows why when %s fails", async (action, route) => {
    const { api, user } = renderPage();
    api.fail(route, { status: 503, details: ["Refused"] });
    if (action === "adding") {
      await openNew(user);
      await nameDevice(user, "Air");
      await chooseOption(user, "Model", "BME280");
      await waitFor(() => expect(input("Address")).toHaveValue("0x76"));
      await submit(user, "Add Sensor");
    } else if (action === "saving") {
      await openEdit(user);
      await submit(user, "Update Sensor");
    } else {
      await confirmDelete(user, await openEdit(user));
    }

    expect(await screen.findByText("Refused")).toBeVisible();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("deletes a sensor", async () => {
    const { api, user } = renderPage();
    await confirmDelete(user, await openEdit(user));
    await expectClosed();
    expect(api.changes()).toMatchObject([
      { method: "DELETE", path: "/sensors/1" },
    ]);
  });
});
