import { assert } from "chai";
import { ConditionOperator } from "../../../../../automation/conditions/ConditionTypes";
import { evaluateNumber } from "../../../../../automation/conditions/ConditionUtils";
import { buildViolationPredicate, NEGATED_SQL_OPERATORS } from "../ViolationPredicate";

const SQL_COMPARISONS: Record<string, (a: number, b: number) => boolean> = {
  "=": (a, b) => a === b,
  "<>": (a, b) => a !== b,
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
};

describe("ViolationPredicate", () => {
  describe("NEGATED_SQL_OPERATORS", () => {
    for (const operator of Object.keys(NEGATED_SQL_OPERATORS) as ConditionOperator[]) {
      it(`matches exactly the values that fail "${operator}"`, () => {
        const compare = SQL_COMPARISONS[NEGATED_SQL_OPERATORS[operator]];
        assert.exists(compare);

        for (const value of [19, 20, 21]) {
          assert.equal(compare!(value, 20), !evaluateNumber(value, operator, 20), `value ${value}`);
        }
      });
    }
  });

  describe("buildViolationPredicate", () => {
    it("compares the value expression against one binding", () => {
      assert.equal(buildViolationPredicate("d.value", "greater"), "d.value <= ?");
      assert.equal(
        buildViolationPredicate("CAST(d.data AS DOUBLE PRECISION)", "equal"),
        "CAST(d.data AS DOUBLE PRECISION) <> ?",
      );
    });
  });
});
