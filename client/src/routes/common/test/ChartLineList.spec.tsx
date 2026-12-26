import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import ChartLineList from "../ChartLineList";
import ChartWithLineList from "../ChartWithLineList";
import { lineStyle } from "../lineHighlight";
import type { ChartLine } from "../lineVisibility";

const line = (id: number, name: string, deviceZoneId: number) => ({
  id,
  name,
  color: "teal",
  deviceZoneId,
});
const LINES = [line(1, "Fan", 1), line(2, "Pump", 1), line(3, "Lamp", 2)];
const ZONES = [
  { id: 1, name: "Bench" },
  { id: 2, name: "Shelf" },
];

function TestList({
  lines = LINES,
  initialHidden = [] as string[],
  withControls = false,
  chartControls = null as ReactNode,
}) {
  const [hiddenKey] = useState(() => {
    localStorage.setItem("hidden", JSON.stringify(initialHidden));
    return "hidden";
  });
  const [closedZoneIds, setClosedZoneIds] = useState<string[]>([]);
  return (
    <ChartWithLineList
      hiddenKey={hiddenKey}
      renderChart={(hidden) => <div data-testid="chart">{hidden.join()}</div>}
      controls={chartControls}
      renderList={({ hidden, onHiddenChange, onHighlight }) => (
        <ChartLineList
          lines={lines}
          zones={ZONES}
          zoneOrderKey="zones"
          lineOrderKey={(zoneId) => `zone-${zoneId}`}
          hidden={hidden}
          onHiddenChange={onHiddenChange}
          closedZoneIds={closedZoneIds}
          onClosedZoneIdsChange={setClosedZoneIds}
          onHighlight={onHighlight}
          renderValue={({ id }) => `${id}%`}
          {...(withControls && {
            renderControls: ({ name }: ChartLine) => <p>{name} controls</p>,
          })}
        />
      )}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const shownLines = () =>
  LINES.map(({ name }) => name).filter(
    (name) =>
      screen
        .queryByRole("button", { name: `Show ${name}` })
        ?.getAttribute("aria-pressed") === "true",
  );
/** The styles that a line of the chart takes from the elements around it. */
const chartStyle = () => screen.getByTestId("chart").parentElement!.style;

describe("ChartLineList", () => {
  it("shows and hides a line, and counts those shown", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList />);
    expect(screen.getByText("3 of 3 shown")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();

    await user.click(button("Show Fan"));
    expect(shownLines()).toEqual(["Pump", "Lamp"]);
    expect(screen.getByText("2 of 3 shown")).toBeVisible();
    expect(screen.getByText("1/2")).toBeVisible();

    await user.click(button("Show Fan"));
    expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
  });

  it("tells the chart what is hidden without rendering its controls again", async () => {
    const user = userEvent.setup();
    const renderControls = vi.fn(() => null);
    const Controls = () => renderControls();
    renderWithProviders(<TestList chartControls={<Controls />} />);
    const rendersBefore = renderControls.mock.calls.length;

    await user.click(button("Show Bench"));
    await waitFor(() =>
      expect(screen.getByTestId("chart")).toHaveTextContent("1,2"),
    );
    expect(renderControls).toHaveBeenCalledTimes(rendersBefore);
  });

  it("shows all lines again", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList initialHidden={["1", "3"]} />);
    await user.click(button("Show all"));
    expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
  });

  it("hides a zone when any of it is shown, and shows it otherwise", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList initialHidden={["1"]} />);
    await user.click(button("Show Bench"));
    expect(shownLines()).toEqual(["Lamp"]);
    await user.click(button("Show Bench"));
    expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
  });

  it("closes a zone without hiding its lines", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList />);
    await user.click(button("Bench"));
    expect(screen.queryByRole("button", { name: "Show Fan" })).toBeNull();
    expect(screen.getByText("3 of 3 shown")).toBeVisible();
    expect(screen.getByText("2/2")).toBeVisible();

    await user.click(button("Bench"));
    expect(button("Show Fan")).toBeVisible();
  });

  it("leaves out the header of the only zone", () => {
    renderWithProviders(<TestList lines={LINES.slice(0, 2)} />);
    expect(screen.queryByText("Bench")).toBeNull();
    expect(button("Show Fan")).toBeVisible();
  });

  it("shows nothing without lines", () => {
    renderWithProviders(<TestList lines={[]} />);
    expect(screen.queryByText(/shown/)).toBeNull();
  });

  it("shows only one line, and then all of them again", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList />);
    await user.click(button("Show only Pump"));
    expect(shownLines()).toEqual(["Pump"]);
    await user.click(button("Show only Pump"));
    expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
  });

  it("opens the controls of one line at a time", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList withControls />);
    await user.click(button("Control Fan"));
    expect(screen.getByText("Fan controls")).toBeVisible();
    expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);

    await user.click(button("Control Pump"));
    expect(screen.queryByText("Fan controls")).toBeNull();
    await user.click(button("Control Pump"));
    expect(screen.queryByText("Pump controls")).toBeNull();
  });

  it("shows and hides a line with controls from its eye button", async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestList withControls />);
    await user.click(button("Show Fan"));
    expect(shownLines()).toEqual(["Pump", "Lamp"]);
    expect(screen.queryByText("Fan controls")).toBeNull();
  });

  describe("holding a line on a touch screen", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const press = (name: string, pointerType = "touch") =>
      fireEvent.pointerDown(screen.getByText(name), {
        pointerType,
        clientX: 50,
        clientY: 50,
      });
    const wait = (milliseconds: number) =>
      act(() => vi.advanceTimersByTime(milliseconds));
    const release = (name: string) => {
      fireEvent.pointerUp(screen.getByText(name));
      fireEvent.click(screen.getByText(name));
    };

    it("shows only that line, and then all of them again", () => {
      renderWithProviders(<TestList />);
      press("Pump");
      wait(500);
      release("Pump");
      expect(shownLines()).toEqual(["Pump"]);
      press("Pump");
      wait(500);
      release("Pump");
      expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
    });

    it("does not open the controls of a line that has them", () => {
      renderWithProviders(<TestList withControls />);
      press("Pump");
      wait(500);
      release("Pump");
      expect(shownLines()).toEqual(["Pump"]);
      expect(screen.queryByText("Pump controls")).toBeNull();
    });

    it("opens the controls after a short tap", () => {
      renderWithProviders(<TestList withControls />);
      press("Pump");
      wait(200);
      release("Pump");
      wait(500);
      expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
      expect(screen.getByText("Pump controls")).toBeVisible();
    });

    it("does nothing after a short tap without controls", () => {
      renderWithProviders(<TestList />);
      press("Pump");
      wait(200);
      release("Pump");
      wait(500);
      expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
    });

    it("does nothing when the finger moves to scroll", () => {
      renderWithProviders(<TestList />);
      press("Pump");
      fireEvent.pointerMove(screen.getByText("Pump"), {
        clientX: 50,
        clientY: 90,
      });
      wait(500);
      expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
    });

    it("keeps the browser's menu closed, but not for a mouse", () => {
      renderWithProviders(<TestList />);
      press("Pump");
      expect(fireEvent.contextMenu(screen.getByText("Pump"))).toBe(false);
      press("Pump", "mouse");
      expect(fireEvent.contextMenu(screen.getByText("Pump"))).toBe(true);
    });

    it("does not apply to a mouse", () => {
      renderWithProviders(<TestList />);
      press("Pump", "mouse");
      wait(500);
      expect(shownLines()).toEqual(["Fan", "Pump", "Lamp"]);
    });
  });

  describe("highlighting", () => {
    const opacityOf = (id: number) => {
      const style = chartStyle();
      return (
        style.getPropertyValue(`--chart-line-${id}-opacity`) ||
        style.getPropertyValue("--chart-lines-opacity")
      );
    };

    it("fades the other lines while the mouse is on one", async () => {
      const user = userEvent.setup();
      renderWithProviders(<TestList />);
      await user.hover(button("Show Fan"));
      expect([1, 2, 3].map(opacityOf)).toEqual(["1", "0.15", "0.15"]);

      await user.unhover(button("Show Fan"));
      expect([1, 2, 3].map(opacityOf)).toEqual(["", "", ""]);
    });

    it("highlights a whole zone from its header", async () => {
      const user = userEvent.setup();
      renderWithProviders(<TestList />);
      await user.hover(button("Bench"));
      expect([1, 2, 3].map(opacityOf)).toEqual(["1", "1", "0.15"]);
    });

    it("does not fade the others for a hidden line", async () => {
      const user = userEvent.setup();
      renderWithProviders(<TestList />);
      await user.click(button("Show Fan"));
      await waitFor(() => expect(opacityOf(2)).toBe(""));
    });

    it("stops when lines are shown or hidden, until the mouse returns", async () => {
      const user = userEvent.setup();
      renderWithProviders(<TestList />);
      await user.hover(button("Show Bench"));
      expect(chartStyle().getPropertyValue("--chart-lines-opacity")).toBe(
        "0.15",
      );

      for (let click = 0; click < 4; click++) {
        await user.click(button("Show Bench"));
        expect(chartStyle().getPropertyValue("--chart-lines-opacity")).toBe("");
      }

      await user.hover(button("Show Lamp"));
      await user.hover(button("Show Bench"));
      expect(chartStyle().getPropertyValue("--chart-lines-opacity")).toBe(
        "0.15",
      );
    });

    it("reads the same variables in the chart", () => {
      const series = [{ id: 2, name: "Pump", color: "teal" }];
      expect(lineStyle(series, "Pump").strokeOpacity).toBe(
        "var(--chart-line-2-opacity, var(--chart-lines-opacity, 1))",
      );
    });
  });
});
