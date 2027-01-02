import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Output } from "@sproot/common/api/v2/Schemas";
import { ModelList, Models } from "@sproot/common/outputs/Models";
import { describe, expect, it } from "vitest";
import { type ApiFailure, stubApi } from "../../../../test/api";
import { chooseOption, confirmDelete, setNumber } from "../../../../test/forms";
import { testOutput } from "../../../../test/outputs";
import { renderWithProviders } from "../../../../test/render";
import OutputSettings from "../OutputSettings";

const DIMMER = testOutput({
  id: 1,
  name: "Dimmer",
  model: Models.PCA9685,
  address: "0x40",
  pin: "3",
  isPwm: true,
  isInvertedPwm: false,
  color: "#2f9e44",
  automationTimeout: 60,
  failsafeValue: 0,
  subcontrollerId: null,
  deviceZoneId: 2,
});
const PUMP = testOutput({ ...DIMMER, id: 2, name: "Pump", pin: "4" });
const GROUP = testOutput({
  ...DIMMER,
  id: 3,
  name: "All lights",
  model: Models.OUTPUT_GROUP,
  address: "",
  automationTimeout: 0,
});
const device = (address: string, pins: string[] | null, rest = {}) => ({
  address,
  pins,
  alias: null,
  externalId: null,
  subcontrollerId: null,
  ...rest,
});

function renderPage(
  outputs: Output[] = [DIMMER, PUMP],
  failures: Record<string, ApiFailure> = {},
) {
  const responses: Record<string, unknown> = {
    "GET /outputs": outputs,
    "GET /outputs/supported-models": ModelList,
    "GET /device-zones": [{ id: 2, name: "Bench" }],
    "GET /subcontrollers": {
      recognized: [{ id: 9, name: "Greenhouse ESP32" }],
      unrecognized: [],
    },
    "GET /outputs/available-devices/PCA9685/": [
      device("0x40", ["3", "5"]),
      device("0x41", ["0", "1"]),
    ],
    "GET /outputs/available-devices/ESP32_PCA9685/": [device("0x42", ["7"])],
    "GET /outputs/available-devices/TPLINK_SMART_PLUG/": [
      device("10.0.0.5", null, { alias: "Fan plug", externalId: "plug-1" }),
    ],
    "POST /outputs": { ...PUMP, id: 20 },
    "PATCH /outputs/20": {},
  };
  for (const { id } of outputs) {
    responses[`PATCH /outputs/${id}`] = {};
    responses[`DELETE /outputs/${id}`] = {};
  }
  const api = stubApi(responses);
  for (const [route, failure] of Object.entries(failures)) {
    api.fail(route, failure);
  }
  renderWithProviders(<OutputSettings />);
  return { api, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

async function openNew(user: User) {
  await screen.findByText("Dimmer");
  await user.click(screen.getByRole("button", { name: "Add Output" }));
  return screen.findByRole("dialog");
}
async function openEdit(user: User, name: string) {
  await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  return screen.findByRole("dialog");
}
const nameDevice = (user: User, name: string) =>
  user.type(screen.getByRole("textbox", { name: "Name" }), name);
const submit = async (user: User, name: string) =>
  user.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
const expectClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const input = (name: string) => screen.getByRole("combobox", { name });

describe("OutputSettings", () => {
  it("lists the outputs", async () => {
    renderPage();
    expect(await screen.findByText("Dimmer")).toBeVisible();
    expect(screen.getByText("Pump")).toBeVisible();
  });

  it("sorts by name, then by when they were added", async () => {
    const { user } = renderPage([
      { ...DIMMER, id: 1, name: "pump" },
      { ...DIMMER, id: 2, name: "Fan" },
      { ...DIMMER, id: 3, name: "Light" },
    ]);
    const names = () =>
      screen
        .getAllByRole("button", { name: /^Edit/ })
        .map((button) => button.getAttribute("aria-label"));
    const sortBy = async (name: RegExp) => {
      await user.click(screen.getByRole("button", { name: "Sort" }));
      await user.click(await screen.findByRole("menuitem", { name }));
    };

    await screen.findByText("Fan");
    expect(names()).toEqual(["Edit Fan", "Edit Light", "Edit pump"]);
    await sortBy(/Name/);
    expect(names()).toEqual(["Edit pump", "Edit Light", "Edit Fan"]);
    await sortBy(/Create Date/);
    expect(names()).toEqual(["Edit Light", "Edit Fan", "Edit pump"]);
  });

  it("says why when the outputs cannot be loaded", async () => {
    renderPage([], { "GET /outputs": { status: 503, details: ["Refused"] } });
    expect(await screen.findByText("Refused")).toBeVisible();
  });

  describe("adding", () => {
    it("adds a PCA9685 output on the first free pin", async () => {
      const { api, user } = renderPage();
      const dialog = await openNew(user);
      await user.type(
        within(dialog).getByRole("textbox", { name: "Name" }),
        "Heater",
      );
      await chooseOption(user, "Model", "PCA9685");
      await waitFor(() => expect(input("Pin")).toHaveValue("3"));
      setNumber("Automation Timeout", "30");
      await chooseOption(user, "Zone", "Bench");
      await submit(user, "Add Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        {
          method: "POST",
          path: "/outputs",
          body: {
            name: "Heater",
            model: "PCA9685",
            address: "0x40",
            pin: "3",
            deviceZoneId: 2,
            subcontrollerId: null,
            automationTimeout: 30,
            isPwm: false,
            isInvertedPwm: false,
            failsafeValue: 0,
          },
        },
      ]);
    });

    it("takes a whole number of seconds as the timeout", async () => {
      const { user } = renderPage();
      await openNew(user);
      await chooseOption(user, "Model", "PCA9685");
      await user.type(screen.getByLabelText(/^Automation Timeout/), "1.5");
      expect(screen.getByLabelText(/^Automation Timeout/)).toHaveValue(
        "15 seconds",
      );
    });

    it("moves to the first pin of another address", async () => {
      const { user } = renderPage();
      await openNew(user);
      await chooseOption(user, "Model", "PCA9685");
      await waitFor(() => expect(input("Address")).toHaveValue("0x40"));
      await chooseOption(user, "Address", "0x41");
      expect(input("Pin")).toHaveValue("0");
    });

    it("adds an ESP32 output with its host and failsafe", async () => {
      const { api, user } = renderPage();
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "ESP32 PCA9685");
      await chooseOption(user, "Host", "Greenhouse ESP32");
      await waitFor(() => expect(input("Pin")).toHaveValue("7"));
      setNumber("Automation Timeout", "30");
      await user.click(screen.getByRole("switch", { name: "Pwm-able" }));
      await user.click(screen.getByRole("radio", { name: "Set value" }));
      setNumber("Failsafe value", "40");
      await submit(user, "Add Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        {
          body: {
            model: "ESP32_PCA9685",
            subcontrollerId: 9,
            address: "0x42",
            pin: "7",
            isPwm: true,
            failsafeValue: 40,
          },
        },
      ]);
    });

    it("leaves out the host when the model was changed to one without", async () => {
      const { api, user } = renderPage();
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "ESP32 PCA9685");
      await chooseOption(user, "Host", "Greenhouse ESP32");
      await waitFor(() => expect(input("Address")).toHaveValue("0x42"));
      await chooseOption(user, "Model", "PCA9685");
      await waitFor(() => expect(input("Address")).toHaveValue("0x40"));
      setNumber("Automation Timeout", "30");
      await submit(user, "Add Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        { body: { model: "PCA9685", subcontrollerId: null, pin: "3" } },
      ]);
    });

    it("adds a smart plug by its name", async () => {
      const { api, user } = renderPage();
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "TPLink Smart Plug");
      await chooseOption(user, "Plug ID", "Fan plug");
      setNumber("Automation Timeout", "30");
      await submit(user, "Add Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        { body: { pin: "plug-1", address: "10.0.0.5" } },
      ]);
    });

    it("adds a group, then puts the chosen outputs in it", async () => {
      const { api, user } = renderPage();
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "Output Group");
      await user.click(await screen.findByRole("checkbox", { name: "Pump" }));
      await submit(user, "Add Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        {
          method: "POST",
          body: { model: "OUTPUT_GROUP", automationTimeout: 0 },
        },
        {
          method: "PATCH",
          path: "/outputs/2",
          body: { parentOutputId: 20 },
        },
      ]);
    });

    it("does not add a group twice when its outputs could not be moved", async () => {
      const { api, user } = renderPage();
      api.fail("PATCH /outputs/2", { status: 503, details: ["Refused"] });
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "Output Group");
      await user.click(await screen.findByRole("checkbox", { name: "Pump" }));
      await submit(user, "Add Output");
      expect(await screen.findByText("Refused")).toBeVisible();

      await submit(user, "Add Output");
      await waitFor(() =>
        expect(
          api.changes().filter(({ path }) => path === "/outputs/2"),
        ).toHaveLength(2),
      );
      expect(
        api.changes().filter(({ method }) => method === "POST"),
      ).toHaveLength(1);
    });

    it("stays open and shows why when it fails", async () => {
      const { api, user } = renderPage();
      api.fail("POST /outputs", { status: 400, details: ["Refused"] });
      await openNew(user);
      await nameDevice(user, "Lamp");
      await chooseOption(user, "Model", "Output Group");
      await submit(user, "Add Output");

      expect(await screen.findByText("Refused")).toBeVisible();
      expect(screen.getByRole("dialog")).toBeVisible();
    });
  });

  describe("editing", () => {
    it("saves what changed and keeps the rest", async () => {
      const { api, user } = renderPage();
      const dialog = await openEdit(user, "Dimmer");
      const name = within(dialog).getByRole("textbox", { name: "Name" });
      expect(name).toHaveValue("Dimmer");
      expect(input("Zone")).toHaveValue("Bench");
      await user.type(name, " 2");
      await user.click(screen.getByRole("switch", { name: "Invert PWM" }));
      await submit(user, "Update Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        {
          method: "PATCH",
          path: "/outputs/1",
          body: {
            name: "Dimmer 2",
            address: "0x40",
            pin: "3",
            isPwm: true,
            isInvertedPwm: true,
            deviceZoneId: 2,
          },
        },
      ]);
    });

    it("does not save an output with a blank name", async () => {
      const { api, user } = renderPage();
      await openEdit(user, "Dimmer");
      const name = screen.getByRole("textbox", { name: "Name" });
      await user.clear(name);
      await user.type(name, "  ");
      await submit(user, "Update Output");

      expect(
        await screen.findByText("Name must be between 1 and 64 characters"),
      ).toBeVisible();
      expect(api.changes()).toEqual([]);
    });

    it("saves an output whose board is not connected", async () => {
      const { api, user } = renderPage([{ ...DIMMER, address: "0x55" }]);
      const dialog = await openEdit(user, "Dimmer");
      await user.click(input("Address"));
      await screen.findByRole("option", { name: "0x40" });
      await user.keyboard("{Escape}");
      expect(input("Address")).toHaveValue("0x55");
      expect(input("Pin")).toHaveValue("3");
      await user.type(
        within(dialog).getByRole("textbox", { name: "Name" }),
        " 2",
      );
      await submit(user, "Update Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        { body: { name: "Dimmer 2", address: "0x55", pin: "3" } },
      ]);
    });

    it("saves a smart plug that is not connected", async () => {
      const { api, user } = renderPage([
        {
          ...DIMMER,
          model: Models.TPLINK_SMART_PLUG,
          address: "10.0.0.9",
          pin: "plug-9",
        },
      ]);
      await openEdit(user, "Dimmer");
      await waitFor(() => expect(input("Plug ID")).toHaveValue("plug-9"));
      await submit(user, "Update Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        { body: { address: "10.0.0.9", pin: "plug-9" } },
      ]);
    });

    it("can hold the level of an ESP32 output as its failsafe", async () => {
      const { api, user } = renderPage([
        {
          ...DIMMER,
          model: Models.ESP32_PCA9685,
          subcontrollerId: 9,
          address: "0x42",
          pin: "7",
          failsafeValue: 40,
        },
      ]);
      await openEdit(user, "Dimmer");
      expect(
        screen.getByRole("textbox", { name: "Failsafe value" }),
      ).toHaveValue("40%");
      await user.click(screen.getByRole("radio", { name: "Hold" }));
      await submit(user, "Update Output");

      await expectClosed();
      expect(api.changes()).toMatchObject([
        { body: { failsafeValue: null, subcontrollerId: 9, pin: "7" } },
      ]);
    });

    it("does not offer the outputs of another group", async () => {
      const { user } = renderPage([{ ...DIMMER, parentOutputId: 4 }, GROUP]);
      await openEdit(user, "All lights");
      expect(
        await screen.findByRole("checkbox", { name: "Dimmer" }),
      ).toBeDisabled();
    });

    it("starts from the saved settings again after closing", async () => {
      const { user } = renderPage();
      const dialog = await openEdit(user, "Dimmer");
      await user.type(
        within(dialog).getByRole("textbox", { name: "Name" }),
        " 2",
      );
      await user.keyboard("{Escape}");
      await expectClosed();

      expect(
        within(await openEdit(user, "Dimmer")).getByRole("textbox", {
          name: "Name",
        }),
      ).toHaveValue("Dimmer");
    });

    it("moves outputs in and out of a group", async () => {
      const { api, user } = renderPage([
        { ...DIMMER, parentOutputId: 3 },
        PUMP,
        GROUP,
      ]);
      await openEdit(user, "All lights");
      const member = await screen.findByRole("checkbox", { name: "Dimmer" });
      expect(member).toBeChecked();
      await user.click(member);
      await user.click(screen.getByRole("checkbox", { name: "Pump" }));
      await submit(user, "Update Output");

      await expectClosed();
      const [group, ...members] = api.changes();
      expect(group).toMatchObject({ path: "/outputs/3" });
      expect(members).toMatchObject([
        { path: "/outputs/1", body: { parentOutputId: null } },
        { path: "/outputs/2", body: { parentOutputId: 3 } },
      ]);
    });

    it("stays open and shows why when it fails", async () => {
      const { api, user } = renderPage();
      api.fail("PATCH /outputs/1", { status: 400, details: ["Refused"] });
      await openEdit(user, "Dimmer");
      await submit(user, "Update Output");

      expect(await screen.findByText("Refused")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Update Output" }),
      ).toBeEnabled();
    });
  });

  describe("deleting", () => {
    it("closes once the output is gone", async () => {
      const { api, user } = renderPage();
      await confirmDelete(user, await openEdit(user, "Dimmer"));
      await expectClosed();
      expect(api.changes()).toMatchObject([
        { method: "DELETE", path: "/outputs/1" },
      ]);
    });

    it("stays open and shows why when it fails", async () => {
      const { api, user } = renderPage();
      api.fail("DELETE /outputs/1", { status: 503, details: ["Refused"] });
      await confirmDelete(user, await openEdit(user, "Dimmer"));
      expect(await screen.findByText("Refused")).toBeVisible();
    });
  });
});
