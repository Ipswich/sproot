import { ConditionOperator } from "../../../../automation/conditions/ConditionTypes";

/** The SQL comparison that is true exactly when a value fails the condition operator. */
export const NEGATED_SQL_OPERATORS: Readonly<Record<ConditionOperator, string>> = {
  equal: "<>",
  notEqual: "=",
  greater: "<=",
  greaterOrEqual: "<",
  less: ">=",
  lessOrEqual: ">",
};

/**
 * Builds a raw SQL predicate, with one `?` binding for the comparison value, that matches values
 * violating the condition.
 */
export function buildViolationPredicate(
  valueExpression: string,
  operator: ConditionOperator,
): string {
  return `${valueExpression} ${NEGATED_SQL_OPERATORS[operator]} ?`;
}
