import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import NewConditionWidget from "../NewConditionWidget";

const SENSOR = {
  id: 1,
  name: "Greenhouse",
  units: { [ReadingType.temperature]: Units.temperature },
};

function renderWidget(devices: { sensors?: object; outputs?: object } = {}) {
  const api = stubApi({
    "GET /sensors": devices.sensors ?? {},
    "GET /outputs": devices.outputs ?? {},
    "GET /settings": {},
    "GET /automations/7/conditions": {},
    "POST /automations/7/conditions/weekday": {},
  });
  const close = vi.fn();
  renderWithProviders(
    <NewConditionWidget automationId={7} toggleAddNewCondition={close} />,
  );
  return { api, close, user: userEvent.setup() };
}

async function offeredTypes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("combobox", { name: "Condition Type" }));
  const options = await screen.findAllByRole("option");
  return options.map((option) => option.textContent);
}

describe("NewConditionWidget", () => {
  it("leaves out sensors and outputs when there are none", async () => {
    const { user } = renderWidget();
    expect(await offeredTypes(user)).toEqual([
      "Weekday",
      "Month",
      "Date Range",
      "Time",
    ]);
  });

  it("offers sensors and outputs once they load", async () => {
    const { user } = renderWidget({
      sensors: { "1": SENSOR },
      outputs: { "3": { id: 3, name: "Lamp" } },
    });
    await waitFor(async () =>
      expect(await offeredTypes(user)).toEqual(
        expect.arrayContaining(["Sensor", "Output"]),
      ),
    );
  });

  it("saves the condition in the chosen group", async () => {
    const { api, close, user } = renderWidget();
    await chooseOption(user, "Condition Type", "Weekday");
    await chooseOption(user, "Condition Group", "Any Of");
    await user.click(screen.getByLabelText("Mon"));
    await user.click(screen.getByRole("button", { name: "Save Condition" }));

    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(api.changes()).toEqual([
      {
        method: "POST",
        path: "/automations/7/conditions/weekday",
        body: { groupType: "anyOf", weekdays: 2 },
      },
    ]);
  });

  it("keeps a group chosen when the current one is picked again", async () => {
    const { user } = renderWidget();
    await chooseOption(user, "Condition Group", "All Of");

    expect(
      screen.getByRole("combobox", { name: "Condition Group" }),
    ).toHaveValue("All Of");
  });
});
