import { describe, expect, it } from "vitest";
import { actsOnOwnPower } from "../ownPower";

const PUMP = 1;
const GROUP = 2;
const MEMBER = 3;
/** The API sends the outputs as a list, whatever its type says. */
const OUTPUTS = [
  { id: PUMP, parentOutputId: null },
  { id: GROUP, parentOutputId: null },
  { id: MEMBER, parentOutputId: GROUP },
] as unknown as Parameters<typeof actsOnOwnPower>[2];

describe("actsOnOwnPower", () => {
  it.each([
    ["the same output", PUMP, PUMP, true],
    ["another output", PUMP, GROUP, false],
    ["the group of the output", MEMBER, GROUP, true],
    ["a member that follows its group instead", GROUP, MEMBER, false],
  ])("for an action on %s", (_name, conditionId, actionId, expected) => {
    expect(
      actsOnOwnPower(
        [{ metric: "watts", outputId: conditionId }],
        [{ outputId: actionId }],
        OUTPUTS,
      ),
    ).toBe(expected);
  });

  it("ignores conditions on the level", () => {
    expect(
      actsOnOwnPower(
        [{ metric: "value", outputId: PUMP }],
        [{ outputId: PUMP }],
        OUTPUTS,
      ),
    ).toBe(false);
  });
});
