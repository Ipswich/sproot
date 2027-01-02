import { AutomationOperator } from "@sproot/common/automation/IAutomation";

export type AutomationConfiguration = {
  id: number;
  name: string;
  operator: AutomationOperator;
  enabled: boolean;
};
