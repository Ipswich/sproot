const OUTPUT_ACTION_PRECEDENCE_VALUES = ["Normal", "High", "Emergency"] as const;

type OutputActionPrecedence = (typeof OUTPUT_ACTION_PRECEDENCE_VALUES)[number];

export { OUTPUT_ACTION_PRECEDENCE_VALUES };
export type { OutputActionPrecedence };
