import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import AddActionWidget from "../AddActionWidget";
import { testOutput } from "../../../../test/outputs";

const DIMMER = testOutput({ id: 3, name: "Dimmer", isPwm: true });
const PUMP = testOutput({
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
});
const DIMMER_CHANNEL = testOutput({ id: 5, name: "Red", parentOutputId: 3 });

function renderWidget(
  settings: object = {},
  outputs: IOutputBase[] = [DIMMER, PUMP, DIMMER_CHANNEL],
  sensors: object = {},
) {
  const api = stubApi({
    "POST /output-actions": {},
    "GET /settings": settings,
    "GET /sensors": sensors,
    "GET /notification-destinations": [],
    "GET /notification-status": { enabled: true },
  });
  const onSaved = vi.fn();
  const widget = (current: IOutputBase[]) => (
    <AddActionWidget automationId={7} outputs={current} onSaved={onSaved} />
  );
  const { rerender } = renderWithProviders(widget(outputs));
  const user = userEvent.setup();
  const save = () =>
    user.click(screen.getByRole("button", { name: "Save Action" }));

  return {
    api,
    user,
    onSaved,
    save,
    setOutputs: (current: IOutputBase[]) => rerender(widget(current)),
    async expectSaved(action: object) {
      await save();
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(api.changes()).toEqual([
        {
          method: "POST",
          path: "/output-actions",
          body: { automationId: 7, range: null, variation: null, ...action },
        },
      ]);
    },
  };
}

describe("AddActionWidget", () => {
  it("starts a dimmable output at half", async () => {
    await renderWidget().expectSaved({
      outputId: 3,
      value: 50,
      precedence: "Normal",
    });
  });

  it("saves the chosen level and precedence", async () => {
    const widget = renderWidget();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    await chooseOption(widget.user, "Precedence", "Emergency");

    await widget.expectSaved({
      outputId: 3,
      value: 100,
      precedence: "Emergency",
    });
  });

  it.each(["Dimmer", "Pump"])("saves a curve for the %s", async (name) => {
    const widget = renderWidget();
    await chooseOption(widget.user, "Output", name);
    await widget.user.click(screen.getByRole("radio", { name: "Daily" }));

    await widget.expectSaved({
      outputId: name === "Dimmer" ? 3 : 4,
      curve: {
        input: "timeOfDay",
        points: [
          { time: "06:00", level: 0, transition: "easeOut" },
          { time: "12:00", level: 100, transition: "easeIn" },
          { time: "18:00", level: 0, transition: "step" },
        ],
      },
      precedence: "Normal",
    });
  });

  it("saves a cycle", async () => {
    const widget = renderWidget();
    await widget.user.click(screen.getByRole("radio", { name: "Cycle" }));

    await widget.expectSaved({
      outputId: 3,
      curve: {
        input: "cycle",
        everySeconds: 600,
        points: [
          { atSeconds: 0, level: 0, transition: "smooth" },
          { atSeconds: 300, level: 100, transition: "smooth" },
        ],
      },
      precedence: "Normal",
    });
  });

  it("saves the sun of the location", async () => {
    const { api, user, save, onSaved } = renderWidget({
      "system.latitude": "45.5",
      "system.longitude": "-122.6",
    });
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === "/settings")).toBe(true),
    );
    await new Promise((resolve) => setTimeout(resolve));
    await user.click(screen.getByRole("radio", { name: "Solar" }));
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.changes()[0]?.body).toMatchObject({
      curve: {
        input: "sun",
        latitude: 45.5,
        date: null,
        noon: null,
        fullSun: "year",
      },
    });
  });

  it("saves a curve of the first sensor", async () => {
    const { api, user, save, onSaved } = renderWidget({}, undefined, {
      3: { id: 3, name: "Bed", units: { moisture: "%" }, lastReading: {} },
    });
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === "/sensors")).toBe(true),
    );
    await new Promise((resolve) => setTimeout(resolve));
    await user.click(screen.getByRole("radio", { name: "Sensor" }));
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.changes()[0]?.body).toMatchObject({
      curve: {
        input: "sensor",
        sensorId: 3,
        readingType: "moisture",
        fallbackLevel: 0,
      },
    });
  });

  it("starts at the equator and 12:00 without a location", async () => {
    const { api, user, save, onSaved } = renderWidget();
    await user.click(screen.getByRole("radio", { name: "Solar" }));
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.changes()[0]?.body).toMatchObject({
      curve: { input: "sun", latitude: 0, noon: "12:00" },
    });
  });

  it("saves a curve with a range", async () => {
    const { api, user, save, onSaved } = renderWidget();
    await user.click(screen.getByRole("radio", { name: "Daily" }));
    await user.click(screen.getByRole("switch", { name: "Output limits" }));
    setNumber("Maximum value", "60");
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.changes()[0]?.body).toMatchObject({
      range: { minimum: 0, maximum: 60, fit: "clamp", belowMinimum: "hold" },
    });
  });

  it("varies a fixed level within limits, with a preview", async () => {
    const { api, user, save, onSaved } = renderWidget();
    const limits = screen.getByRole("switch", { name: "Output limits" });
    expect(limits).toBeDisabled();
    await user.click(screen.getByRole("switch", { name: "Random drift" }));
    expect(limits).toBeEnabled();
    await user.click(limits);
    setNumber("Maximum value", "55");
    expect(screen.getByText(/^Now, at/)).toBeVisible();
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.changes()[0]?.body).toMatchObject({
      value: 50,
      range: { minimum: 0, maximum: 55 },
      variation: { drift: { amount: 10, everyMinutes: 30 } },
    });
  });

  it("shows the chart of a fixed level above its fields from the start", async () => {
    const { user } = renderWidget();
    const now = screen.getByText(/^Now, at .*: 50%$/);
    const slider = screen.getByRole("slider", { name: "Target level" });
    expect(
      now.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await chooseOption(user, "Output", "Pump");
    expect(screen.getByText(/^Now, at .*: On$/)).toBeVisible();
    await user.click(screen.getByRole("switch", { name: "Power state" }));
    expect(screen.getByText(/^Now, at .*: Off$/)).toBeVisible();
    expect(screen.queryByText(/^On at/)).toBeNull();
  });

  it("offers to follow a sensor only for a dimmable output", async () => {
    const { user } = renderWidget();
    expect(screen.getByRole("radio", { name: "Sensor" })).toBeInTheDocument();
    await chooseOption(user, "Output", "Pump");
    expect(screen.queryByRole("radio", { name: "Sensor" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Solar" })).toBeInTheDocument();
  });

  it("says what each level type does while the conditions are met", async () => {
    const { user } = renderWidget();
    expect(
      screen.getByText(
        /^While the conditions are met, the output stays at one level/,
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("radio", { name: "Cycle" }));
    expect(
      screen.getByText(/^While the conditions are met, the level repeats/),
    ).toBeVisible();
    expect(screen.queryByRole("slider", { name: "Target level" })).toBeNull();
  });

  it("offers no random changes for a switched output at a fixed level", async () => {
    const { user } = renderWidget();
    await chooseOption(user, "Output", "Pump");
    expect(screen.queryByRole("switch", { name: "Random drift" })).toBeNull();
  });

  it("does not save a curve with a mistake", async () => {
    const { api, user, save, onSaved } = renderWidget();
    await user.click(screen.getByRole("radio", { name: "Daily" }));
    fireEvent.change(screen.getAllByLabelText("At")[0]!, {
      target: { value: "12:00" },
    });
    await save();

    expect(screen.getByText("Already used")).toBeVisible();
    expect(api.changes()).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("starts a switched output on", async () => {
    const widget = renderWidget();
    await chooseOption(widget.user, "Output", "Pump");

    await widget.expectSaved({ outputId: 4, value: 100, precedence: "Normal" });
  });

  it("turns a switched output off", async () => {
    const widget = renderWidget();
    await chooseOption(widget.user, "Output", "Pump");
    await widget.user.click(
      screen.getByRole("switch", { name: "Power state" }),
    );

    await widget.expectSaved({ outputId: 4, value: 0, precedence: "Normal" });
  });

  it("offers only outputs that are not part of another", async () => {
    const { user } = renderWidget();
    await user.click(screen.getByRole("combobox", { name: "Output" }));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Dimmer",
      "Pump",
    ]);
  });

  it("warns about other automations at the same precedence", async () => {
    const { user } = renderWidget();
    await chooseOption(user, "Output", "Pump");
    expect(screen.queryByRole("alert")).toBeNull();

    await chooseOption(user, "Precedence", "High");
    expect(screen.getByRole("alert")).toHaveTextContent("Night watering");
    expect(screen.getByRole("alert")).not.toHaveTextContent("This automation");
  });

  it("keeps the output and precedence when they are picked again", async () => {
    const widget = renderWidget();
    await chooseOption(widget.user, "Output", "Dimmer");
    await chooseOption(widget.user, "Precedence", "Normal");

    await widget.expectSaved({ outputId: 3, value: 50, precedence: "Normal" });
  });

  it("chooses the first output once the outputs load", async () => {
    const widget = renderWidget({}, []);
    widget.setOutputs([DIMMER, PUMP]);

    await widget.expectSaved({ outputId: 3, value: 50, precedence: "Normal" });
  });

  it("offers nothing to save without outputs", () => {
    renderWidget({}, []);

    expect(screen.getByText(/^No outputs are available/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save Action" })).toBeNull();
  });

  it("stays open and shows why when saving fails", async () => {
    const { api, save, onSaved } = renderWidget();
    api.fail("POST /output-actions", { status: 400, details: ["Refused"] });
    await save();

    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("switches to the notification form", async () => {
    const { user } = renderWidget();
    await user.click(screen.getByRole("radio", { name: "Notification" }));

    expect(screen.getByRole("textbox", { name: "Subject" })).toBeVisible();
  });
});
