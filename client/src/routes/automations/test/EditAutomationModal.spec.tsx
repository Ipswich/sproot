import type { Automation } from "@sproot/common/api/v2/Schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { confirmDelete } from "../../../test/forms";
import { testOutput } from "../../../test/outputs";
import { renderWithProviders } from "../../../test/render";
import EditAutomationModal from "../EditAutomationModal";

const VENT: Automation = {
  id: 7,
  name: "Vent",
  operator: "or",
  enabled: true,
  triggered: false,
};
const NO_CONDITIONS = { allOf: [], anyOf: [], oneOf: [] };

function renderModal(
  automation: Automation | null,
  readOnly = false,
  responses: Parameters<typeof stubApi>[0] = {},
) {
  const api = stubApi({
    "GET /automations": [VENT],
    "GET /outputs": [],
    "GET /sensors": [],
    "GET /settings": {},
    "GET /output-actions": [],
    "GET /notification-actions": [],
    "GET /notification-actions/missing-placeholders": [],
    "GET /notification-destinations": [],
    "GET /automations/7/conditions": {
      sensor: NO_CONDITIONS,
      output: NO_CONDITIONS,
      time: NO_CONDITIONS,
      weekday: NO_CONDITIONS,
      month: NO_CONDITIONS,
      dateRange: NO_CONDITIONS,
    },
    "POST /automations": VENT,
    "PATCH /automations/7": VENT,
    "DELETE /automations/7": {},
    ...responses,
  });
  const closeModal = vi.fn();

  function Wrapper() {
    const [target, setTarget] = useState(automation);
    return (
      <EditAutomationModal
        editAutomation={target}
        setTargetAutomation={setTarget}
        modalOpened
        closeModal={closeModal}
        readOnly={readOnly}
      />
    );
  }
  renderWithProviders(<Wrapper />);

  return {
    api,
    closeModal,
    user: userEvent.setup(),
    refuse: (method: string) =>
      api.fail(
        method === "POST" ? "POST /automations" : `${method} /automations/7`,
        { status: 400, details: ["Refused"] },
      ),
    expectSent: (method: string, body: object) =>
      waitFor(() => expect(api.changes()).toMatchObject([{ method, body }])),
  };
}

const nameField = () =>
  screen.getByRole("textbox", { name: "Automation name" });
const activeSwitch = () => screen.getByRole("switch", { name: "Active" });
const saveName = () => screen.getByRole("button", { name: "Save name" });
const expectRefusalShown = async () =>
  expect(await screen.findByText("Refused")).toBeVisible();

describe("EditAutomationModal", () => {
  describe("creating", () => {
    it("adds the automation, then offers its conditions and actions", async () => {
      const { user, expectSent } = renderModal(null);
      expect(screen.queryByText("Conditions")).toBeNull();
      await user.type(nameField(), "Vent");
      await user.click(screen.getByRole("button", { name: "Next" }));

      await expectSent("POST", { name: "Vent", operator: "or" });
      expect(await screen.findByText("Conditions")).toBeVisible();
      expect(nameField()).toHaveValue("Vent");
    });

    it("shows why when it fails", async () => {
      const { user, refuse } = renderModal(null);
      refuse("POST");
      await user.type(nameField(), "Vent");
      await user.click(screen.getByRole("button", { name: "Next" }));

      await expectRefusalShown();
      expect(nameField()).toHaveValue("Vent");
    });
  });

  describe("renaming", () => {
    it("saves the new name", async () => {
      const { user, expectSent } = renderModal(VENT);
      await user.type(nameField(), " fan");
      await user.click(saveName());

      await expectSent("PATCH", { name: "Vent fan" });
      expect(
        await screen.findByRole("heading", { name: "Vent fan" }),
      ).toBeVisible();
    });

    it("refuses an empty name", async () => {
      const { api, user } = renderModal(VENT);
      await user.clear(nameField());
      await user.click(saveName());

      expect(nameField()).toBeInvalid();
      expect(
        screen.getByText("Name must be between 1 and 64 characters"),
      ).toBeVisible();
      expect(api.changes()).toEqual([]);
    });

    it("keeps the old name and shows why when it fails", async () => {
      const { user, refuse } = renderModal(VENT);
      refuse("PATCH");
      await user.type(nameField(), " fan");
      await user.click(saveName());

      await expectRefusalShown();
      expect(screen.getByRole("heading", { name: "Vent" })).toBeVisible();
    });
  });

  describe("turning on and off", () => {
    it("saves the change", async () => {
      const { user, expectSent } = renderModal(VENT);
      await user.click(activeSwitch());

      await expectSent("PATCH", { enabled: false });
      expect(activeSwitch()).not.toBeChecked();
    });

    it("stays off after another change", async () => {
      const { api, user } = renderModal(VENT);
      await user.click(activeSwitch());
      await waitFor(() => expect(api.changes()).toHaveLength(1));
      await user.type(nameField(), " fan");
      await user.click(saveName());

      await screen.findByRole("heading", { name: "Vent fan" });
      expect(activeSwitch()).not.toBeChecked();
    });

    it("turns back on and shows why when it fails", async () => {
      const { user, refuse } = renderModal(VENT);
      refuse("PATCH");
      await user.click(activeSwitch());

      await expectRefusalShown();
      expect(activeSwitch()).toBeChecked();
    });
  });

  describe("choosing how groups match", () => {
    it("saves the change without losing a name being typed", async () => {
      const { user, expectSent } = renderModal(VENT);
      await user.type(nameField(), " fan");
      await user.click(screen.getByRole("radio", { name: "Match All Groups" }));

      await expectSent("PATCH", { operator: "and" });
      await waitFor(() =>
        expect(
          screen.getByRole("radio", { name: "Match All Groups" }),
        ).toBeChecked(),
      );
      expect(nameField()).toHaveValue("Vent fan");
    });

    it("changes back and shows why when it fails", async () => {
      const { user, refuse } = renderModal(VENT);
      refuse("PATCH");
      await user.click(screen.getByRole("radio", { name: "Match All Groups" }));

      await expectRefusalShown();
      expect(
        screen.getByRole("radio", { name: "Match Any Group" }),
      ).toBeChecked();
    });
  });

  describe("deleting", () => {
    const deleteAutomation = async (
      user: ReturnType<typeof userEvent.setup>,
    ) => {
      await screen.findByText("No conditions yet");
      await confirmDelete(user, document.body);
    };

    it("closes once the automation is gone", async () => {
      const { api, user, closeModal } = renderModal(VENT);
      await deleteAutomation(user);

      await waitFor(() => expect(closeModal).toHaveBeenCalled());
      expect(api.changes()).toMatchObject([
        { method: "DELETE", path: "/automations/7" },
      ]);
    });

    it("stays open and shows why when it fails", async () => {
      const { user, refuse, closeModal } = renderModal(VENT);
      refuse("DELETE");
      await deleteAutomation(user);

      await expectRefusalShown();
      expect(closeModal).not.toHaveBeenCalled();
    });
  });

  it("offers no changes when it is read-only", async () => {
    renderModal(VENT, true);
    await screen.findByText("No conditions yet");

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Builder$/ })).toBeNull();
  });

  describe("with a power condition and an action on the same output", () => {
    const WARNING = "Power condition and action on the same output";
    const responses = {
      "GET /outputs": [
        testOutput({ id: 1, name: "Lamp" }),
        testOutput({ id: 3, name: "Pump" }),
        testOutput({ id: 5, name: "Lights" }),
        testOutput({ id: 4, name: "Light", parentOutputId: 5 }),
      ],
      "GET /output-actions": [
        {
          id: 1,
          automationId: 7,
          outputId: 3,
          value: 0,
          precedence: "Normal",
        },
      ],
      "GET /automations/7/conditions": {
        sensor: NO_CONDITIONS,
        output: {
          ...NO_CONDITIONS,
          anyOf: [
            {
              id: 1,
              automationId: 7,
              groupType: "anyOf",
              outputId: 3,
              outputName: "Pump",
              metric: "watts",
              operator: "greater",
              comparisonValue: 100,
              comparisonLookback: null,
            },
          ],
        },
        time: NO_CONDITIONS,
        weekday: NO_CONDITIONS,
        month: NO_CONDITIONS,
        dateRange: NO_CONDITIONS,
      },
    };

    it("warns in the editor", async () => {
      renderModal(VENT, false, responses);
      expect(await screen.findByText(WARNING)).toBeVisible();
    });

    it("does not warn in the read-only view", async () => {
      renderModal(VENT, true, responses);
      await screen.findByText("Pump power");
      expect(screen.queryByText(WARNING)).toBeNull();
    });
  });
});
