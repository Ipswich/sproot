import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ControlMode,
  type IOutputBase,
} from "@sproot/common/outputs/IOutputBase";
import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { testOutput } from "../../../test/outputs";
import { renderWithProviders } from "../../../test/render";
import {
  outputStateOrderKey,
  outputStateToggledZonesKey,
  outputsToggledKey,
  outputZoneOrderKey,
} from "../../utility/LocalStorageKeys";
import OutputStates from "../OutputStates";

vi.mock("../components/StatesChartContainer", () => ({ default: () => null }));

const ZONES = [
  { id: 1, name: "Bench" },
  { id: 2, name: "Empty" },
  { id: 3, name: "Propagator" },
];

function renderPage(outputs: IOutputBase[]) {
  const responses: Record<string, unknown> = {
    "GET /outputs": Object.fromEntries(outputs.map((o) => [o.id, o])),
    "GET /device-zones": ZONES,
  };
  for (const { id } of outputs) {
    responses[`PUT /outputs/${id}/control-mode`] = {};
    responses[`PUT /outputs/${id}/manual-state`] = {};
  }
  const api = stubApi(responses);
  renderWithProviders(<OutputStates />);
  return {
    api,
    user: userEvent.setup(),
    /** Changes what the server returns for the outputs from now on. */
    setOutputs: (changed: IOutputBase[]) => {
      responses["GET /outputs"] = Object.fromEntries(
        changed.map((o) => [o.id, o]),
      );
    },
  };
}

/** The names of the zones, and of the outputs of the open ones, from top to bottom. */
const names = () =>
  screen
    .getAllByLabelText(/^Move /)
    .map((handle) => handle.getAttribute("aria-label")!.replace("Move ", ""));

describe("OutputStates", () => {
  describe("listing outputs", () => {
    const outputs = [
      testOutput({ id: 1, name: "Fan", deviceZoneId: 3 }),
      testOutput({ id: 2, name: "Pump", deviceZoneId: 1 }),
      testOutput({ id: 3, name: "Heater" }),
      testOutput({ id: 4, name: "Lamp", deviceZoneId: 1 }),
      testOutput({ id: 5, name: "Red", deviceZoneId: 1, parentOutputId: 4 }),
    ];

    it("groups them by zone, with those without a zone first", async () => {
      renderPage(outputs);
      await screen.findByText("Pump");
      expect(names()).toEqual([
        "Default",
        "Heater",
        "Bench",
        "Pump",
        "Lamp",
        "Propagator",
        "Fan",
      ]);
    });

    it("leaves out the zone when there is only one", async () => {
      renderPage(outputs.slice(1, 2));
      await screen.findByText("Pump");
      expect(names()).toEqual(["Pump"]);
    });

    it("keeps the saved order, with new ones last", async () => {
      localStorage.setItem(
        outputZoneOrderKey(),
        JSON.stringify([{ id: 3 }, { id: -1 }, { id: 99 }]),
      );
      localStorage.setItem(outputStateOrderKey(1), JSON.stringify([{ id: 4 }]));
      renderPage(outputs);
      await screen.findByText("Pump");
      expect(names()).toEqual([
        "Propagator",
        "Fan",
        "Default",
        "Heater",
        "Bench",
        "Lamp",
        "Pump",
      ]);
    });

    it("remembers which zones are closed", async () => {
      const { user } = renderPage(outputs);
      await user.click(await screen.findByRole("button", { name: "Bench" }));

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Bench" })).toHaveAttribute(
          "aria-expanded",
          "false",
        ),
      );
      expect(
        JSON.parse(localStorage.getItem(outputStateToggledZonesKey())!),
      ).toEqual(["1"]);
    });

    it("shows the value of the mode that each output is in", async () => {
      renderPage([
        testOutput({
          id: 1,
          name: "Fan",
          state: {
            controlMode: ControlMode.automatic,
            manual: { value: 10 },
            automatic: { value: 60 },
          } as IOutputBase["state"],
        }),
      ]);
      expect(await screen.findByText("60%")).toBeVisible();
    });

    it("shows the power of an output with a meter in its card", async () => {
      const { user } = renderPage([
        testOutput({
          id: 1,
          name: "Fan",
          power: {
            watts: 42.46,
            volts: 120,
            amps: 0.4,
            isPartial: false,
            logTime: null,
          },
        }),
        testOutput({ id: 2, name: "Pump" }),
      ]);
      await user.click(
        await screen.findByRole("button", { name: "Control Fan" }),
      );
      expect(await screen.findByText("42.5 W")).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Control Pump" }));
      await waitFor(() => expect(screen.queryByText("42.5 W")).toBeNull());
      expect(screen.queryByText(/ W$/)).toBeNull();
    });

    it("remembers which outputs are hidden", async () => {
      const { user } = renderPage(outputs);
      await user.click(
        await screen.findByRole("button", { name: "Show Pump" }),
      );
      expect(screen.getByText("3 of 4 shown")).toBeVisible();
      expect(localStorage.getItem(outputsToggledKey())).toBe('["2"]');
    });

    it("still lists an output whose zone is not known", async () => {
      renderPage([
        outputs[1]!,
        testOutput({ id: 9, name: "Stray", deviceZoneId: 42 }),
      ]);
      expect(await screen.findByText("Stray")).toBeVisible();
    });
  });

  describe("controlling an output", () => {
    const manual = (value: number, isPwm = false) =>
      testOutput({
        id: 1,
        name: "Fan",
        isPwm,
        state: {
          controlMode: ControlMode.manual,
          manual: { value },
          automatic: { value: 0 },
        } as IOutputBase["state"],
      });
    const automatic = (value: number, rest: Partial<IOutputBase> = {}) =>
      testOutput({
        id: 1,
        name: "Fan",
        state: {
          controlMode: ControlMode.automatic,
          manual: { value: 0 },
          automatic: { value },
        } as IOutputBase["state"],
        ...rest,
      });

    async function openFan(output: IOutputBase) {
      const page = renderPage([output]);
      await page.user.click(
        await screen.findByRole("button", { name: "Control Fan" }),
      );
      await screen.findByRole("radio", { name: "Manual" });
      return page;
    }
    const mode = (name: string) => screen.getByRole("radio", { name });
    const cardSwitch = () => screen.getByRole("switch");

    it("switches between manual and automatic", async () => {
      const { api, user, setOutputs } = await openFan(manual(0));
      setOutputs([automatic(0)]);
      await user.click(mode("Automatic"));

      await waitFor(() => expect(mode("Automatic")).toBeEnabled());
      expect(mode("Automatic")).toBeChecked();
      expect(api.changes()).toEqual([
        {
          method: "PUT",
          path: "/outputs/1/control-mode",
          body: { controlMode: "automatic" },
        },
      ]);
    });

    it("goes back to the old mode and shows why when it fails", async () => {
      const { api, user } = await openFan(manual(0));
      api.fail("PUT /outputs/1/control-mode", {
        status: 503,
        details: ["Refused"],
      });
      await user.click(mode("Automatic"));

      expect(await screen.findByText("Refused")).toBeVisible();
      expect(mode("Manual")).toBeChecked();
      expect(mode("Automatic")).toBeEnabled();
    });

    it.each([
      [0, 100],
      [100, 0],
    ])("switches a switched output from %i to %i", async (from, to) => {
      const { api, user, setOutputs } = await openFan(manual(from));
      setOutputs([manual(to)]);
      await user.click(cardSwitch());

      await waitFor(() =>
        expect(api.changes()).toEqual([
          {
            method: "PUT",
            path: "/outputs/1/manual-state",
            body: { value: to },
          },
        ]),
      );
      expect(cardSwitch()).toHaveProperty("checked", to === 100);
    });

    it("switches back and shows why when it fails", async () => {
      const { api, user } = await openFan(manual(0));
      api.fail("PUT /outputs/1/manual-state", {
        status: 503,
        details: ["Refused"],
      });
      await user.click(cardSwitch());

      expect(await screen.findByText("Refused")).toBeVisible();
      expect(cardSwitch()).not.toBeChecked();
    });

    it("sets the level of a dimmable output", async () => {
      const { api, setOutputs } = await openFan(manual(30, true));
      expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "30");
      setOutputs([manual(100, true)]);
      fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });

      await waitFor(() =>
        expect(api.changes()).toMatchObject([
          { path: "/outputs/1/manual-state", body: { value: 100 } },
        ]),
      );
      expect(screen.getByRole("slider")).toHaveAttribute(
        "aria-valuenow",
        "100",
      );
    });

    it("moves the level back and shows why when it fails", async () => {
      const { api } = await openFan(manual(30, true));
      api.fail("PUT /outputs/1/manual-state", {
        status: 503,
        details: ["Refused"],
      });
      fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });

      expect(await screen.findByText("Refused")).toBeVisible();
      await waitFor(() =>
        expect(screen.getByRole("slider")).toHaveAttribute(
          "aria-valuenow",
          "30",
        ),
      );
    });

    it("shows the level that the slider is dragged to", async () => {
      await openFan(manual(40, true));
      const ring = document.querySelector(".mantine-RingProgress-label")!;
      expect(ring).toHaveTextContent("40%");
      fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
      expect(ring).toHaveTextContent("41%");
    });

    it.each([
      [0, ".tabler-icon-power-off"],
      [100, ".tabler-icon-power"],
    ])("shows a power icon in place of %i%%", async (value, icon) => {
      await openFan(automatic(value));
      const ring = document.querySelector(".mantine-RingProgress-label")!;
      expect(ring.querySelectorAll("svg")).toHaveLength(1);
      expect(ring.querySelector(icon)).toBeVisible();
    });

    it("shows the automatic level and what triggered it", async () => {
      await openFan(
        automatic(40, {
          triggeredBy: [{ automationId: 7, automationName: "Vent" }],
        }),
      );
      expect(screen.getAllByText("40%")[0]).toBeVisible();
      expect(screen.getByText("Triggered by:")).toBeVisible();
      expect(screen.getByText("Vent")).toBeVisible();
    });

    it("names an automation that keeps the output off", async () => {
      await openFan(
        automatic(0, {
          triggeredBy: [{ automationId: 7, automationName: "Vent" }],
        }),
      );
      expect(screen.getByText("Vent")).toBeVisible();
    });

    it("tells when no automation is active", async () => {
      await openFan(automatic(0));
      expect(screen.getByText("No active automations")).toBeVisible();
    });

    const conflict: IOutputBase["activeConflict"] = {
      precedence: "High",
      actions: [
        { automationId: 7, automationName: "Vent", value: 100 },
        { automationId: 8, automationName: "Heat", value: 0 },
      ],
    };

    it("names the automations that conflict", async () => {
      await openFan(automatic(0, { activeConflict: conflict }));
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("High");
      expect(alert).toHaveTextContent("Vent");
      expect(alert).toHaveTextContent("Heat");
    });

    describe("while its controls are closed", () => {
      const conflictIcon = () =>
        screen.queryByRole("img", { name: "Automation conflict detected" });

      it("marks a conflict", async () => {
        renderPage([automatic(0, { activeConflict: conflict })]);
        await screen.findByText("Fan");
        expect(conflictIcon()).toBeVisible();
        expect(conflictIcon()).toHaveTextContent("Conflict");
        expect(screen.queryByText("Manual")).toBeNull();
      });

      it("marks an output in manual, whose conflict has no effect", async () => {
        renderPage([{ ...manual(0), activeConflict: conflict }]);
        expect(await screen.findByText("Manual")).toBeVisible();
        expect(conflictIcon()).toBeNull();
      });

      it("marks nothing on an output that follows its automations", async () => {
        renderPage([automatic(40)]);
        await screen.findByText("Fan");
        expect(screen.queryByText("Manual")).toBeNull();
        expect(conflictIcon()).toBeNull();
      });
    });
  });
});
