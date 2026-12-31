export type ConditionOperator =
  "equal" | "notEqual" | "greater" | "less" | "greaterOrEqual" | "lessOrEqual";

export type ConditionGroupType = "allOf" | "anyOf" | "oneOf";

export const OUTPUT_CONDITION_METRICS = ["value", "watts"] as const;

/** What an output condition compares: `value` is the output's level in percent, and `watts` its power. */
export type OutputConditionMetric = (typeof OUTPUT_CONDITION_METRICS)[number];
