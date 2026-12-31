import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import ConditionsTable from "../ConditionsTable";

const base = { automationId: 7, groupType: "allOf" as const };
const SENSOR = {
  ...base,
  id: 1,
  sensorId: 1,
  sensorName: "Greenhouse",
  readingType: ReadingType.temperature,
  operator: "greater",
  comparisonValue: 20,
  comparisonLookback: 1,
};
const OUTPUT = {
  ...base,
  id: 1,
  outputId: 3,
  outputName: "Lamp",
  operator: "lessOrEqual",
  comparisonValue: 40,
  comparisonLookback: null,
};
const TIME = {
  ...base,
  id: 1,
  startTime: "08:00",
  startOffsetSeconds: null,
  endTime: "20:30",
  endOffsetSeconds: null,
  repeatInterval: null,
  repeatDuration: null,
  phaseAnchorType: null,
  phaseAnchorValue: null,
};
const WEEKDAY = { ...base, id: 1, weekdays: 0b0101010 };
const MONTH = { ...base, id: 1, months: 0b100000000001 };
const DATE_RANGE = {
  ...base,
  id: 1,
  startMonth: 10,
  startDate: 31,
  endMonth: 3,
  endDate: 2,
};

type Groups = { allOf?: object[]; anyOf?: object[]; oneOf?: object[] };

function renderTable(conditions: Record<string, Groups>, readOnly = false) {
  const api = stubApi({
    "GET /automations/7/conditions": Object.fromEntries(
      ["sensor", "output", "time", "weekday", "month", "dateRange"].map(
        (type) => [
          type,
          { allOf: [], anyOf: [], oneOf: [], ...conditions[type] },
        ],
      ),
    ),
    "GET /settings": {},
    "GET /sensors": [],
    "GET /outputs": {},
    ...Object.fromEntries(
      ["sensor", "output", "time", "weekday", "month", "date-range"].map(
        (type) => [`DELETE /automations/7/conditions/${type}/1`, null],
      ),
    ),
  });
  renderWithProviders(<ConditionsTable automationId={7} readOnly={readOnly} />);
  return api;
}

describe("ConditionsTable", () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("describes every type of condition, in a fixed order", async () => {
    const consoleError = vi.spyOn(console, "error");
    renderTable(
      {
        time: { allOf: [TIME] },
        dateRange: { allOf: [DATE_RANGE] },
        weekday: { allOf: [WEEKDAY] },
        month: { allOf: [MONTH] },
        output: { allOf: [OUTPUT] },
        sensor: { allOf: [SENSOR] },
      },
      true,
    );
    await screen.findByText("Greenhouse");

    const text = document.body.textContent;
    const expected = [
      "Greenhouseis>20°CHeld for 1 minute",
      "Lampis<=40%",
      "Month is January or December",
      "Day is Monday, Wednesday, or Friday",
      "Date is between October 31st and March 2nd",
      "Between 8:00AM and 8:30PM",
    ];
    const positions = expected.map((line) => text.indexOf(line));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // React warns here about rows that share a key.
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("shows temperatures in Fahrenheit when that is chosen", async () => {
    localStorage.setItem("temperature-useAlternateUnits", "true");
    renderTable({ sensor: { allOf: [SENSOR] } });

    expect(await screen.findByText("68°F")).toBeInTheDocument();
  });

  it("describes a condition on an output's power in watts", async () => {
    renderTable({
      output: {
        allOf: [{ ...OUTPUT, metric: "watts", comparisonValue: 7.5 }],
      },
    });
    await screen.findByText("Lamp power");

    expect(document.body.textContent).toContain("Lamp poweris<=7.5 W");
  });

  it("shows only the groups that have conditions", async () => {
    renderTable({ weekday: { anyOf: [WEEKDAY] } }, true);

    expect(
      await screen.findByRole("heading", { name: "Any Of" }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: "All Of" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "One Of" })).toBeNull();
  });

  it("says when there are no conditions", async () => {
    renderTable({});
    expect(await screen.findByText("No conditions yet")).toBeVisible();
  });

  it("offers no way to change a read-only automation", async () => {
    renderTable({ weekday: { allOf: [WEEKDAY] } }, true);
    await screen.findByText(/^Day is/);

    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["sensor", { sensor: { allOf: [SENSOR] } }],
    ["output", { output: { allOf: [OUTPUT] } }],
    ["time", { time: { allOf: [TIME] } }],
    ["weekday", { weekday: { allOf: [WEEKDAY] } }],
    ["month", { month: { allOf: [MONTH] } }],
    ["date-range", { dateRange: { allOf: [DATE_RANGE] } }],
  ])("deletes a %s condition through its own endpoint", async (type, data) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = renderTable(data);
    const group = (
      await screen.findByRole("heading", { name: "All Of" })
    ).closest<HTMLElement>(".mantine-Paper-root")!;

    fireEvent.click(within(group).getByRole("button", { name: "Delete" }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    fireEvent.click(
      within(group).getByRole("button", { name: "Confirm delete" }),
    );

    await waitFor(() =>
      expect(api.changes()).toEqual([
        {
          method: "DELETE",
          path: `/automations/7/conditions/${type}/1`,
          body: undefined,
        },
      ]),
    );
  });

  it("says why when deleting fails", async () => {
    const api = renderTable({ weekday: { allOf: [WEEKDAY] } }, false);
    api.fail("DELETE /automations/7/conditions/weekday/1", {
      status: 500,
      details: ["Refused by test"],
    });
    await confirmDelete(
      userEvent.setup(),
      (
        await screen.findByRole("heading", { name: "All Of" })
      ).closest<HTMLElement>(".mantine-Paper-root")!,
    );

    expect(await screen.findByText("Refused by test")).toBeVisible();
  });
});
