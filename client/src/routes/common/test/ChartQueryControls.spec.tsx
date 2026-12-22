import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseOption } from "../../../test/forms";
import { renderWithProviders } from "../../../test/render";
import ChartQueryControls from "../ChartQueryControls";
import { useChartQuerySettings } from "../useChartQuerySettings";

type Settings = ReturnType<typeof useChartQuerySettings>;

function renderControls() {
  const latest = {} as { settings: Settings };
  const report = vi.fn((settings: Settings) => {
    latest.settings = settings;
  });
  function Harness() {
    const settings = useChartQuerySettings("test");
    report(settings);
    return <ChartQueryControls {...settings.controlProps} />;
  }
  renderWithProviders(<Harness />);
  return { latest, user: userEvent.setup() };
}

const select = (name: string) => screen.getByRole("combobox", { name });

describe("ChartQueryControls", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 2, 20, 10, 30) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("picks an interval", async () => {
    const { latest, user } = renderControls();
    await user.click(screen.getByRole("radio", { name: "3 Days" }));
    expect(latest.settings.chartInterval).toBe("72");
  });

  it("uses a custom range only while it is chosen", async () => {
    const { latest, user } = renderControls();
    await user.click(screen.getByRole("radio", { name: "Custom" }));
    expect(latest.settings.customTimeRange).toBeNull();
    await user.click(screen.getByLabelText("Select date range"));
    for (const name of ["10 March 2026", "12 March 2026"]) {
      await user.click(await screen.findByRole("button", { name }));
    }
    await user.keyboard("{Escape}");
    const range = {
      start: new Date(2026, 2, 10),
      end: new Date(2026, 2, 12, 23, 59),
    };
    await waitFor(() => expect(latest.settings.customTimeRange).toEqual(range));

    await user.click(screen.getByRole("radio", { name: "1 Day" }));
    expect(latest.settings.customTimeRange).toBeNull();
  });

  it("keeps the custom resolution while it passes a preset", async () => {
    const { latest, user } = renderControls();
    await chooseOption(user, "Resolution", "Custom...");
    expect(select("Resolution")).toHaveValue("Custom...");
    const amount = screen.getByLabelText("Custom resolution");
    await user.clear(amount);
    await user.type(amount, "15");
    expect(latest.settings.downsampleSelection).toBe("15 minutes");
    expect(select("Resolution")).toHaveValue("Custom...");
    await chooseOption(user, "Unit", "Hours");
    expect(latest.settings.downsampleSelection).toBe("15 hours");
  });

  it("shows a stored custom resolution", () => {
    localStorage.setItem("testDownsample", "45 minutes");
    renderControls();
    expect(select("Resolution")).toHaveValue("Custom...");
    expect(screen.getByLabelText("Custom resolution")).toHaveValue("45");
    expect(select("Unit")).toHaveValue("Minutes");
  });

  it("has no statistic for the raw resolution", async () => {
    const { user } = renderControls();
    await chooseOption(user, "Resolution", "1 minute");
    expect(select("Statistic")).toBeDisabled();
    expect(select("Statistic")).toHaveValue("Raw");
  });
});
