import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";

export const SEVERITY_OPTIONS: {
  value: NotificationSeverity;
  label: string;
}[] = [
  { value: "info", label: "Info" },
  { value: "success", label: "Success" },
  { value: "warning", label: "Warning" },
  { value: "failure", label: "Failure" },
];

export const SEVERITY_COLORS: Record<NotificationSeverity, string> = {
  info: "blue",
  success: "teal",
  warning: "yellow",
  failure: "red",
};
