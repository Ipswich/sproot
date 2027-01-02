import { assert } from "chai";
import { ControlMode, IOutputBase } from "../../../../outputs/base/IOutputBase";
import { toOutputResponse } from "../toOutputResponse";

describe("toOutputResponse", () => {
  const LOG_TIME = "2026-05-10T12:00:00.000Z";
  const participant = { automationId: 4, automationName: "Cooling" };
  const state = {
    controlMode: ControlMode.automatic,
    manual: { controlMode: ControlMode.manual, value: 20, logTime: new Date(LOG_TIME) },
    automatic: { controlMode: ControlMode.automatic, value: 80, logTime: new Date(LOG_TIME) },
  };
  const output: IOutputBase = {
    id: 1,
    name: "Fan",
    model: "ESP32_PCA9685",
    subcontrollerId: 2,
    address: "0x40",
    pin: "3",
    deviceZoneId: 5,
    parentOutputId: 6,
    isPwm: true,
    isInvertedPwm: true,
    color: "#ff0000",
    automationTimeout: 60,
    failsafeValue: 10,
    state: { ...state, value: 80 },
    actionWarnings: [{ precedence: "High", actions: [participant] }],
    triggeredBy: [participant],
    activeConflict: { precedence: "High", actions: [{ ...participant, value: 80 }] },
    power: { watts: 42.5, volts: 120.4, amps: 0.36, isPartial: false, logTime: new Date(LOG_TIME) },
  };

  it("sends every setting and live value of the output", () => {
    assert.deepEqual(toOutputResponse(output), {
      ...output,
      state: {
        controlMode: state.controlMode,
        manual: { ...state.manual, logTime: LOG_TIME },
        automatic: { ...state.automatic, logTime: LOG_TIME },
      },
      power: { ...output.power!, logTime: LOG_TIME },
    });
  });

  it("sends no power time while there is no current reading", () => {
    const power = { watts: null, volts: null, amps: null, isPartial: false, logTime: null };

    assert.deepEqual(toOutputResponse({ ...output, power }).power, power);
  });

  it("sends no power for an output without a meter", () => {
    assert.isNull(toOutputResponse({ ...output, power: null }).power);
  });

  it("leaves out properties that are not part of the API", () => {
    const response = toOutputResponse({
      ...output,
      internal: true,
      state: { ...output.state, lastValue: 80 },
    } as IOutputBase);

    assert.notProperty(response, "internal");
    assert.hasAllKeys(response.state, ["controlMode", "manual", "automatic"]);
  });
});
