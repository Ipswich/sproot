import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseOption, setNumber } from "../../../../../test/forms";
import TimeCondition from "../TimeCondition";
import { renderConditionForm } from "./conditionForms";

const LOCATION = { "system.latitude": "45", "system.longitude": "-122" };
const NOTHING_SET = {
  startTime: null,
  startOffsetSeconds: null,
  endTime: null,
  endOffsetSeconds: null,
  repeatInterval: null,
  repeatDuration: null,
  phaseAnchorType: null,
  phaseAnchorValue: null,
};

const renderForm = (settings: Record<string, string> = {}) =>
  renderConditionForm(
    "time",
    (props) => <TimeCondition {...props} />,
    settings,
  );
type Form = ReturnType<typeof renderForm>;

const choose = (form: Form, name: string) =>
  form.user.click(screen.getByRole("radio", { name }));

/** Finds the one clock time field with this label that is not inside a collapsed section, once it has opened. */
function findTimeInput(label: RegExp) {
  return waitFor(() => {
    const visible = screen
      .getAllByLabelText(label, { selector: "input[type=time]" })
      .filter((field) => field.closest("[style*='display: none']") === null);
    expect(visible).toHaveLength(1);
    return visible[0]!;
  });
}

async function setTime(label: RegExp, value: string) {
  fireEvent.change(await findTimeInput(label), { target: { value } });
}

/** Chooses a solar or lunar event for the last time on the form, once the location has loaded. */
async function chooseSolar(form: Form) {
  const solar = await waitFor(() => {
    const last = screen.getAllByRole("radio", { name: "Solar/Lunar" }).at(-1)!;
    expect(last).toBeEnabled();
    return last;
  });
  await form.user.click(solar);
}

describe("TimeCondition", () => {
  afterEach(() => vi.restoreAllMocks());

  it("saves a window between two clock times", async () => {
    const form = renderForm();
    await setTime(/^Start time/, "22:00");
    await setTime(/^End time/, "06:30");

    await form.expectSaved({
      ...NOTHING_SET,
      startTime: "22:00",
      endTime: "06:30",
    });
  });

  it("requires both ends of the window", async () => {
    const form = renderForm();
    await form.save();

    expect(await findTimeInput(/^Start time/)).toHaveAccessibleDescription(
      "Start time is required",
    );
    expect(await findTimeInput(/^End time/)).toHaveAccessibleDescription(
      "End time is required",
    );
    expect(form.changes()).toEqual([]);
  });

  it("drops the end time when changed to run once", async () => {
    const form = renderForm();
    await setTime(/^Start time/, "08:00");
    await setTime(/^End time/, "09:00");
    await choose(form, "Once");

    await form.expectSaved({ ...NOTHING_SET, startTime: "08:00" });
  });

  it("saves an offset from a solar event in seconds", async () => {
    const form = renderForm(LOCATION);
    await choose(form, "Once");
    await findTimeInput(/^Run at/);
    await chooseSolar(form);
    await chooseOption(form.user, "Run at", /^Sunset ?\(/);
    setNumber("Run at offset", "-30");

    await form.expectSaved({
      ...NOTHING_SET,
      startTime: "sunset",
      startOffsetSeconds: -1800,
    });
  });

  it("lets an iPhone type an offset before an event", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("iPhone");
    const form = renderForm(LOCATION);
    await choose(form, "Once");
    await findTimeInput(/^Run at/);
    await chooseSolar(form);

    expect(screen.getByLabelText("Run at offset")).toHaveAttribute(
      "inputmode",
      "text",
    );
  });

  it("offers solar events only when the location is set", async () => {
    renderForm();

    expect(
      screen.getByText("Dynamic time points are unavailable"),
    ).toBeVisible();
    for (const solar of screen.getAllByRole("radio", { name: "Solar/Lunar" })) {
      expect(solar).toBeDisabled();
    }
  });

  it("anchors a repeating window to its start", async () => {
    const form = renderForm();
    await setTime(/^Start time/, "08:00");
    await setTime(/^End time/, "20:00");
    await choose(form, "Periodic");
    setNumber("Period length", "60");
    setNumber("On duration", "5");

    await form.expectSaved({
      ...NOTHING_SET,
      startTime: "08:00",
      endTime: "20:00",
      repeatInterval: 60,
      repeatDuration: 5,
      phaseAnchorType: "window",
    });
  });

  it("anchors an always-on repeat to a clock time", async () => {
    const form = renderForm();
    await choose(form, "Always");
    await choose(form, "Periodic");
    setNumber("Period length", "90");
    setNumber("On duration", "10");
    await setTime(/^Period anchor/, "06:00");

    await form.expectSaved({
      ...NOTHING_SET,
      repeatInterval: 90,
      repeatDuration: 10,
      phaseAnchorType: "clock",
      phaseAnchorValue: "06:00",
    });
  });

  it("refuses a duration as long as the period", async () => {
    const form = renderForm();
    await choose(form, "Always");
    await choose(form, "Periodic");
    setNumber("Period length", "10");
    setNumber("On duration", "10");
    await setTime(/^Period anchor/, "06:00");
    await form.save();

    expect(
      screen.getByText("Repeat duration must be less than the interval"),
    ).toBeVisible();
    expect(form.changes()).toEqual([]);
  });

  it("forgets the anchor time when a repeat changes to a window", async () => {
    const form = renderForm();
    await choose(form, "Always");
    await choose(form, "Periodic");
    setNumber("Period length", "90");
    setNumber("On duration", "10");
    await setTime(/^Period anchor/, "06:00");
    await choose(form, "Between");
    await setTime(/^Start time/, "08:00");
    await setTime(/^End time/, "20:00");

    await form.expectSaved({
      ...NOTHING_SET,
      startTime: "08:00",
      endTime: "20:00",
      repeatInterval: 90,
      repeatDuration: 10,
      phaseAnchorType: "window",
    });
  });

  it("does not offer an offset for the period anchor, which has none", async () => {
    const form = renderForm(LOCATION);
    await choose(form, "Always");
    await choose(form, "Periodic");
    await chooseSolar(form);

    expect(
      screen.queryByRole("textbox", { name: "Period anchor offset" }),
    ).not.toBeInTheDocument();
  });

  it("stays open and shows why when saving fails", async () => {
    const form = renderForm(LOCATION);
    await waitFor(() =>
      expect(
        screen.queryByText("Dynamic time points are unavailable"),
      ).not.toBeInTheDocument(),
    );
    await choose(form, "Always");

    await form.expectFailureShown();
  });
});
