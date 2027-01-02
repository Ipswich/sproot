import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import OutputActionsTable from "../OutputActionsTable";
import { testOutput } from "../../../../test/outputs";

const OUTPUTS = [
  testOutput({ id: 3, name: "Dimmer", isPwm: true }),
  testOutput({
    id: 4,
    name: "Pump",
    actionWarnings: [
      {
        precedence: "High",
        actions: [
          { automationId: 7, automationName: "This automation" },
          { automationId: 8, automationName: "Night watering" },
        ],
      },
    ],
  }),
  testOutput({
    id: 5,
    name: "Red",
    parentOutputId: 3,
    actionWarnings: [
      {
        precedence: "Normal",
        actions: [{ automationId: 8, automationName: "Night watering" }],
      },
    ],
  }),
];
const action = (id: number, outputId: number, value: number) => ({
  id,
  automationId: 7,
  outputId,
  value,
  precedence: "Normal",
});

function renderTable(actions: object[], readOnly = false) {
  const api = stubApi({
    "GET /output-actions": actions,
    "DELETE /output-actions/1": {},
    "PATCH /output-actions/1": {},
  });
  renderWithProviders(
    <OutputActionsTable
      automationId={7}
      outputs={OUTPUTS}
      readOnly={readOnly}
    />,
  );
  return api;
}

describe("OutputActionsTable", () => {
  it.each([
    ["Set level to 40%", action(1, 3, 40)],
    [
      "Follow a daily curve from 10% to 60%",
      {
        ...action(1, 3, 0),
        value: null,
        curve: {
          input: "timeOfDay",
          points: [
            { time: "06:00", level: 10, transition: "easeOut" },
            { time: "12:00", level: 60, transition: "easeIn" },
            { time: "18:00", level: 20, transition: "step" },
          ],
        },
      },
    ],
    ["Turn On", action(1, 4, 100)],
    ["Turn Off", action(1, 4, 0)],
  ])("describes an action as %j", async (text, outputAction) => {
    renderTable([outputAction]);
    expect(await screen.findByText(text)).toBeVisible();
  });

  describe("for an output in a group", () => {
    it("marks only its actions as inactive", async () => {
      renderTable([action(1, 5, 100), action(2, 4, 0)]);

      expect(await screen.findByText("Red")).toBeVisible();
      expect(screen.getByText("Turn On")).toBeVisible();
      expect(screen.getByText("Turn Off")).toBeVisible();
      expect(screen.getAllByText("Inactive")).toHaveLength(1);
    });

    it("does not warn about other automations", async () => {
      renderTable([action(1, 5, 100)]);
      await screen.findByText("Inactive");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("deletes an action but does not offer to edit it", async () => {
      const api = renderTable([action(1, 5, 100)]);
      await screen.findByText("Inactive");
      expect(screen.queryByRole("button", { name: "Edit Red" })).toBeNull();
      await confirmDelete(userEvent.setup(), document.body);

      await waitFor(() =>
        expect(api.changes()).toMatchObject([
          { method: "DELETE", path: "/output-actions/1" },
        ]),
      );
    });

    it("offers no way to delete when it is read-only", async () => {
      renderTable([action(1, 5, 100)], true);
      await screen.findByText("Inactive");
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  it("leaves out the actions of an output that is not known", async () => {
    renderTable([action(1, 99, 100)]);
    expect(await screen.findByText("None")).toBeVisible();
  });

  it("warns about other automations at the same precedence", async () => {
    renderTable([{ ...action(1, 4, 100), precedence: "High" }]);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Night watering");
    expect(alert).not.toHaveTextContent("This automation");
  });

  it("offers no way to delete when it is read-only", async () => {
    renderTable([action(1, 4, 100)], true);
    await screen.findByText("Turn On");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the sensor choice of a switched output that already follows one", async () => {
    const user = userEvent.setup();
    renderTable([
      {
        ...action(1, 4, 0),
        value: null,
        curve: {
          input: "sensor",
          sensorId: 1,
          readingType: "temperature",
          points: [
            { reading: 20, level: 0, transition: "linear" },
            { reading: 30, level: 100, transition: "linear" },
          ],
          fallbackLevel: 0,
        },
      },
    ]);
    await user.click(await screen.findByRole("button", { name: "Edit Pump" }));
    expect(screen.getByRole("radio", { name: "Sensor" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Fixed" }));
    expect(screen.getByRole("radio", { name: "Sensor" })).not.toBeChecked();
  });

  it("edits a level and precedence in place", async () => {
    const user = userEvent.setup();
    const api = renderTable([action(1, 4, 100)]);
    await user.click(await screen.findByRole("button", { name: "Edit Pump" }));
    await user.click(screen.getByRole("switch", { name: "Power state" }));
    await chooseOption(user, "Precedence", "Emergency");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(
      await screen.findByRole("button", { name: "Edit Pump" }),
    ).toBeVisible();
    expect(api.changes()).toEqual([
      {
        method: "PATCH",
        path: "/output-actions/1",
        body: {
          value: 0,
          range: null,
          variation: null,
          precedence: "Emergency",
        },
      },
    ]);
  });

  it("edits a curve that is already there", async () => {
    const user = userEvent.setup();
    const curve = {
      input: "timeOfDay",
      points: [
        { time: "08:00", level: 10, transition: "smooth" },
        { time: "20:00", level: 40, transition: "step" },
      ],
    };
    const range = {
      minimum: 15,
      maximum: 60,
      fit: "clamp",
      belowMinimum: "hold",
    };
    const api = renderTable([
      { ...action(1, 3, 0), value: null, curve, range },
    ]);
    await user.click(
      await screen.findByRole("button", { name: "Edit Dimmer" }),
    );
    fireEvent.change(
      within(screen.getByRole("group", { name: "Point 2" })).getByRole(
        "textbox",
        { name: "Level" },
      ),
      { target: { value: "25" } },
    );
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(api.changes()).toEqual([
        {
          method: "PATCH",
          path: "/output-actions/1",
          body: {
            curve: {
              ...curve,
              points: [curve.points[0], { ...curve.points[1], level: 25 }],
            },
            range,
            variation: null,
            precedence: "Normal",
          },
        },
      ]),
    );
  });

  it("changes nothing when editing is cancelled", async () => {
    const user = userEvent.setup();
    const api = renderTable([action(1, 4, 100)]);
    await user.click(await screen.findByRole("button", { name: "Edit Pump" }));
    await user.click(screen.getByRole("switch", { name: "Power state" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText("Turn On")).toBeVisible();
    expect(api.changes()).toEqual([]);
  });

  it("stays open and says why when saving fails", async () => {
    const user = userEvent.setup();
    const api = renderTable([action(1, 4, 100)]);
    api.fail("PATCH /output-actions/1", { status: 400, details: ["Refused"] });
    await user.click(await screen.findByRole("button", { name: "Edit Pump" }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeVisible();
  });

  it("deletes an action", async () => {
    const api = renderTable([action(1, 4, 100)]);
    await screen.findByText("Turn On");
    await confirmDelete(userEvent.setup(), document.body);

    await waitFor(() =>
      expect(api.changes()).toMatchObject([
        { method: "DELETE", path: "/output-actions/1" },
      ]),
    );
  });

  it("says why when deleting fails", async () => {
    const api = renderTable([action(1, 4, 100)]);
    api.fail("DELETE /output-actions/1", { status: 500, details: ["Refused"] });
    await screen.findByText("Turn On");
    await confirmDelete(userEvent.setup(), document.body);

    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
  });
});
