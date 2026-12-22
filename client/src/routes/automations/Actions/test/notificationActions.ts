import type { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";

export const FROST_ALERT: SDBNotificationAction = {
  id: 1,
  automationId: 7,
  subject: "Frost risk",
  content: "Close the vents",
  resolveContent: null,
  severity: "failure",
  notifyOnResolve: true,
  triggerDelaySeconds: 0,
  resolveDelaySeconds: 60,
  cooldownSeconds: 300,
  renotifySeconds: null,
  destinationIds: [2],
};

/** Answers for the requests that every notification action form makes. */
export const NOTIFICATION_RESPONSES = {
  "GET /notification-destinations": [
    { id: 2, name: "Phone", enabled: true },
    { id: 3, name: "Email", enabled: false },
  ],
  "GET /notification-status": { enabled: true },
  "GET /notification-actions/placeholders": [
    {
      placeholder: "{{duration}}",
      label: "How long it was active",
      group: "episode",
      description: "",
    },
    {
      placeholder: "{{sensor:1.temperature}}",
      label: "Bench temperature",
      group: "sensors",
      description: "",
    },
  ],
  "POST /notification-actions/render": {
    title: "Rendered title",
    body: "Rendered body",
    missingPlaceholders: [],
  },
};
