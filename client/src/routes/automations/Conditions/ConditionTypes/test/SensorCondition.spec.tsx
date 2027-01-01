import { screen } from "@testing-library/react";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseOption, setNumber } from "../../../../../test/forms";
import SensorCondition from "../SensorCondition";
import { renderConditionForm } from "./conditionForms";

const SENSORS = [
  {
    id: 1,
    name: "Greenhouse",
    units: {
      [ReadingType.temperature]: Units.temperature,
      [ReadingType.humidity]: Units.humidity,
    },
  },
  {
    id: 2,
    name: "Bed",
    units: { [ReadingType.moisture]: Units.moisture },
  },
];

const renderForm = () =>
  renderConditionForm("sensor", (props) => (
    <SensorCondition {...props} sensors={SENSORS} />
  ));

describe("SensorCondition", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("lets an iPhone type a target value below zero", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("iPhone");
    renderForm();
    expect(screen.getByLabelText(/^Target value/)).toHaveAttribute(
      "inputmode",
      "text",
    );
  });

  it("saves the comparison and closes", async () => {
    const form = renderForm();
    await chooseOption(form.user, "Reading type", "Humidity");
    await chooseOption(form.user, "Comparison", "Greater than or equal");
    setNumber("Target value", "62.5");
    setNumber("Hold time", "15");

    await form.expectSaved({
      sensorId: 1,
      readingType: "humidity",
      operator: "greaterOrEqual",
      comparisonValue: 62.5,
      comparisonLookback: 15,
    });
  });

  it("saves numbers typed with extra zeros as numbers", async () => {
    const form = renderForm();
    setNumber("Target value", "21.50");
    setNumber("Hold time", "05");

    await form.expectSaved(
      {
        sensorId: 1,
        readingType: "temperature",
        operator: "less",
        comparisonValue: 21.5,
        comparisonLookback: 5,
      },
      () => form.saveWithEnter("Hold time"),
    );
  });

  it("only takes whole minutes as the hold time", async () => {
    const { user } = renderForm();
    const holdTime = screen.getByLabelText(/^Hold time/);
    setNumber("Hold time", "15");
    await user.type(holdTime, ".", {
      initialSelectionStart: 1,
      initialSelectionEnd: 1,
    });
    expect(holdTime).toHaveValue("15 minutes");
  });

  it("sends no hold time when it is zero", async () => {
    const form = renderForm();
    setNumber("Target value", "20");

    await form.expectSaved({
      sensorId: 1,
      readingType: "temperature",
      operator: "less",
      comparisonValue: 20,
      comparisonLookback: null,
    });
  });

  it("converts a Fahrenheit target to Celsius", async () => {
    localStorage.setItem("temperature-useAlternateUnits", "true");
    const form = renderForm();
    expect(screen.getByRole("textbox", { name: "Target value" })).toHaveValue(
      "0°F",
    );
    setNumber("Target value", "68");

    await form.expectSaved({
      sensorId: 1,
      readingType: "temperature",
      operator: "less",
      comparisonValue: 20,
      comparisonLookback: null,
    });
  });

  it("leaves other readings alone when temperatures are in Fahrenheit", async () => {
    localStorage.setItem("temperature-useAlternateUnits", "true");
    const form = renderForm();
    await chooseOption(form.user, "Reading type", "Humidity");
    setNumber("Target value", "68");

    await form.expectSaved({
      sensorId: 1,
      readingType: "humidity",
      operator: "less",
      comparisonValue: 68,
      comparisonLookback: null,
    });
  });

  it("switches to a reading the newly chosen sensor has", async () => {
    const form = renderForm();
    await chooseOption(form.user, "Sensor", "Bed");
    expect(screen.getByRole("combobox", { name: "Reading type" })).toHaveValue(
      "Moisture",
    );
    setNumber("Target value", "30");

    await form.expectSaved({
      sensorId: 2,
      readingType: "moisture",
      operator: "less",
      comparisonValue: 30,
      comparisonLookback: null,
    });
  });

  it("stays open and shows why when saving fails", async () => {
    const form = renderForm();
    setNumber("Target value", "20");

    await form.expectFailureShown();
    expect(screen.getByRole("textbox", { name: "Target value" })).toHaveValue(
      "20°C",
    );
  });
});
