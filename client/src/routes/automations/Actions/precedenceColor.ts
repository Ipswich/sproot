import type { OutputActionPrecedence } from "@sproot/common/automation/OutputActionPrecedence";

const OUTPUT_ACTION_PRECEDENCE_COLORS: Record<OutputActionPrecedence, string> =
  {
    Normal: "blue",
    High: "yellow",
    Emergency: "red",
  };

export function getOutputActionPrecedenceColor(precedence: string): string {
  return (
    OUTPUT_ACTION_PRECEDENCE_COLORS[precedence as OutputActionPrecedence] ??
    "gray"
  );
}
