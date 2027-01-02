import { assert } from "chai";
import { NamedOutputActionConfiguration } from "../../../../automation/outputs/OutputActionConfiguration";
import { toOutputActionResponse } from "../toOutputActionResponse";

describe("toOutputActionResponse", () => {
  const action: NamedOutputActionConfiguration = {
    id: 1,
    outputId: 2,
    automationId: 3,
    automationName: "Cooling",
    value: null,
    curve: { input: "sun", latitude: 45, date: null, noon: null, fullSun: "day" },
    range: { minimum: 10, maximum: 60, fit: "scale", belowMinimum: "raise" },
    variation: { seed: 7, drift: { amount: 10, everyMinutes: 30 } },
    precedence: "High",
  };

  it("sends every setting of the action", () => {
    assert.deepEqual<object>(toOutputActionResponse(action), action);
  });

  it("sends null for a curve, range or variation that is not set", () => {
    const { curve: _curve, range: _range, variation: _variation, ...fixed } = action;
    assert.deepEqual(toOutputActionResponse({ ...fixed, value: 40 }), {
      ...fixed,
      value: 40,
      curve: null,
      range: null,
      variation: null,
    });
  });

  it("leaves out properties that are not part of the API", () => {
    const row = { ...action, internal: true };
    assert.notProperty(toOutputActionResponse(row), "internal");
  });
});
