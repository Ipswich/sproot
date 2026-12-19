import { NotificationSeverity } from "@sproot/common/notifications/NotificationSeverity";
import { NotificationMessage } from "./NotificationSink";

export interface RenderedNotification {
  title: string;
  body: string;
  /** The Apprise message type. */
  severity: NotificationSeverity;
  /** The severity compared with a destination's minimum: a resolve or reminder reaches every destination its trigger reached. */
  filterSeverity: NotificationSeverity;
}

const TITLE_PREFIX: Record<NotificationMessage["kind"], string> = {
  triggered: "",
  renotify: "Still active: ",
  resolved: "Resolved: ",
  data_unavailable: "Data unavailable: ",
  data_restored: "Data restored: ",
};

/** Builds a message's title and body from its action's subject and content. */
export function renderNotification(message: NotificationMessage): RenderedNotification {
  const { action, kind } = message;
  const severity: NotificationSeverity =
    kind === "resolved" || kind === "data_restored"
      ? "success"
      : kind === "data_unavailable"
        ? "warning"
        : action.severity;
  return {
    title: `${TITLE_PREFIX[kind]}${action.subject}`,
    body: action.content,
    severity,
    filterSeverity:
      kind === "data_unavailable" || kind === "data_restored" ? "warning" : action.severity,
  };
}
