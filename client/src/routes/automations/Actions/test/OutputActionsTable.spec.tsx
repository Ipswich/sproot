import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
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
  testOutput({ id: 5, name: "Red", parentOutputId: 3 }),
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

  it("leaves out the actions of an output that is part of another", async () => {
    renderTable([action(1, 5, 100)]);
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
