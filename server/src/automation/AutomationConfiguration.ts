import { AutomationOperator } from "./IAutomation";

export type AutomationConfiguration = {
  id: number;
  name: string;
  operator: AutomationOperator;
  enabled: boolean;
};
