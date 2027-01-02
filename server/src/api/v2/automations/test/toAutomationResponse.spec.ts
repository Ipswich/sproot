import { assert } from "chai";
import { AutomationConfiguration } from "../../../../automation/AutomationConfiguration";
import { toAutomationResponse } from "../toAutomationResponse";

describe("toAutomationResponse", () => {
  const automation: AutomationConfiguration = {
    id: 1,
    name: "Cooling",
    operator: "and",
    enabled: false,
  };

  it("sends whether a running automation is triggered", () => {
    const enabled = { ...automation, enabled: true };
    assert.deepEqual(toAutomationResponse({ ...enabled, isTriggered: true }), {
      ...enabled,
      triggered: true,
    });
  });

  it("sends a disabled automation as not triggered", () => {
    assert.isFalse(toAutomationResponse({ ...automation, isTriggered: true }).triggered);
  });

  it("sends an automation from the database as not triggered", () => {
    assert.deepEqual(toAutomationResponse(automation), { ...automation, triggered: false });
  });

  it("leaves out properties that are not part of the API", () => {
    const row = { ...automation, internal: true };
    assert.notProperty(toAutomationResponse(row), "internal");
  });
});
