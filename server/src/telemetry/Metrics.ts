import { Histogram, metrics } from "@opentelemetry/api";
import { SPROOT_SCOPE_NAME } from "./Spans";

export const SENSOR_READ_DURATION_METRIC = "sproot.sensor.read.duration";
export const OUTPUT_STATE_CHANGES_METRIC = "sproot.output.state.changes";
export const CRON_RUN_DURATION_METRIC = "sproot.cron.run.duration";
export const SENSOR_READ_SKIPS_METRIC = "sproot.sensor.read.skips";
export const CRON_SKIPS_METRIC = "sproot.cron.skips";
export const AUTOMATION_EVALUATION_DURATION_METRIC = "sproot.automation.evaluation.duration";
export const AUTOMATION_TRIGGERS_METRIC = "sproot.automation.triggers";
export const AUTOMATIONS_TRIGGERED_METRIC = "sproot.automations.triggered";
export const AUTOMATION_OUTPUT_ACTIONS_METRIC = "sproot.automation.output_actions";
export const EVENT_BUS_EVENTS_METRIC = "sproot.event_bus.events";
export const EVENT_BUS_HANDLER_DURATION_METRIC = "sproot.event_bus.handler.duration";
export const SUBCONTROLLER_REQUEST_DURATION_METRIC = "sproot.subcontroller.request.duration";
export const SUBCONTROLLER_MDNS_FAILURES_METRIC = "sproot.subcontroller.mdns.failures";
export const CAMERA_IMAGE_CAPTURES_METRIC = "sproot.camera.image.captures";
export const NOTIFICATION_DELIVERIES_METRIC = "sproot.notification.deliveries";
export const NOTIFICATION_HEARTBEATS_METRIC = "sproot.notification.heartbeats";
export const LOGIN_ATTEMPTS_METRIC = "sproot.login.attempts";

export const EVENT_TYPE_ATTRIBUTE = "sproot.event.type";

export const OUTCOME_ATTRIBUTE = "sproot.outcome";
export type Outcome = "success" | "failure";

export const BLOCK_REASON_ATTRIBUTE = "sproot.automation.block_reason";
export type OutputActionOutcome = "applied" | "blocked";
export type OutputActionBlockReason = "timeout" | "conflict" | "manual_control";

/** Histogram bucket boundaries in seconds, from a local sensor read to a backup. */
export const DURATION_BUCKETS_SECONDS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300,
];

/**
 * Instruments are looked up on each call so that they bind to the meter provider registered when
 * telemetry starts. Looking up an existing instrument returns the same one.
 */
function getMeter() {
  return metrics.getMeter(SPROOT_SCOPE_NAME);
}

function getDurationHistogram(name: string, description: string): Histogram {
  return getMeter().createHistogram(name, {
    description,
    unit: "s",
    advice: { explicitBucketBoundaries: DURATION_BUCKETS_SECONDS },
  });
}

/** Returns a function that gives the seconds elapsed since this call. */
export function startDurationTimer(): () => number {
  const start = performance.now();
  return () => (performance.now() - start) / 1000;
}

export function recordSensorRead(
  sensor: { id: number; model: string },
  durationSeconds: number,
  outcome: Outcome,
): void {
  getDurationHistogram(SENSOR_READ_DURATION_METRIC, "Time taken to read a sensor.").record(
    durationSeconds,
    {
      "sproot.sensor.id": sensor.id,
      "sproot.sensor.model": sensor.model,
      [OUTCOME_ATTRIBUTE]: outcome,
    },
  );
}

export function recordSensorReadSkip(sensor: { id: number; model: string }): void {
  getMeter()
    .createCounter(SENSOR_READ_SKIPS_METRIC, {
      description: "Sensor reads skipped because the previous read was still going.",
      unit: "{read}",
    })
    .add(1, { "sproot.sensor.id": sensor.id, "sproot.sensor.model": sensor.model });
}

export function recordOutputStateChange(
  output: { id: number; model: string },
  controlMode: string,
  outcome: Outcome,
): void {
  getMeter()
    .createCounter(OUTPUT_STATE_CHANGES_METRIC, {
      description: "State changes sent to outputs.",
      unit: "{change}",
    })
    .add(1, {
      "sproot.output.id": output.id,
      "sproot.output.model": output.model,
      "sproot.output.control_mode": controlMode,
      [OUTCOME_ATTRIBUTE]: outcome,
    });
}

export function recordCronRun(job: string, durationSeconds: number, outcome: Outcome): void {
  getDurationHistogram(CRON_RUN_DURATION_METRIC, "Time taken by a cron job run.").record(
    durationSeconds,
    { "sproot.cron.job": job, [OUTCOME_ATTRIBUTE]: outcome },
  );
}

export function recordCronSkip(job: string): void {
  getMeter()
    .createCounter(CRON_SKIPS_METRIC, {
      description: "Cron job runs skipped because the previous run was still going.",
      unit: "{run}",
    })
    .add(1, { "sproot.cron.job": job });
}

/** Records one pass over all automations, and the automations that became triggered in it. */
export function recordAutomationEvaluation(
  durationSeconds: number,
  triggeredCount: number,
  newlyTriggeredIds: number[],
): void {
  const meter = getMeter();
  getDurationHistogram(
    AUTOMATION_EVALUATION_DURATION_METRIC,
    "Time taken to evaluate the conditions of all automations.",
  ).record(durationSeconds);
  meter
    .createGauge(AUTOMATIONS_TRIGGERED_METRIC, {
      description: "Automations whose conditions are currently met.",
      unit: "{automation}",
    })
    .record(triggeredCount);
  const triggers = meter.createCounter(AUTOMATION_TRIGGERS_METRIC, {
    description: "Times an automation's conditions became met.",
    unit: "{trigger}",
  });
  for (const id of newlyTriggeredIds) {
    triggers.add(1, { "sproot.automation.id": id });
  }
}

/** Records a change in the value automations ask an output for, and whether it was applied. */
export function recordOutputAction(
  outputId: number,
  outcome: OutputActionOutcome,
  blockReason: OutputActionBlockReason | undefined,
): void {
  getMeter()
    .createCounter(AUTOMATION_OUTPUT_ACTIONS_METRIC, {
      description: "Changes in the value automations ask an output for, applied or blocked.",
      unit: "{action}",
    })
    .add(1, {
      "sproot.output.id": outputId,
      [OUTCOME_ATTRIBUTE]: outcome,
      ...(blockReason != null ? { [BLOCK_REASON_ATTRIBUTE]: blockReason } : {}),
    });
}

export function recordEventPublished(eventType: string): void {
  getMeter()
    .createCounter(EVENT_BUS_EVENTS_METRIC, {
      description: "Events published to the event bus.",
      unit: "{event}",
    })
    .add(1, { [EVENT_TYPE_ATTRIBUTE]: eventType });
}

export function recordEventHandled(
  eventType: string,
  durationSeconds: number,
  outcome: Outcome,
): void {
  getDurationHistogram(
    EVENT_BUS_HANDLER_DURATION_METRIC,
    "Time taken by one event bus handler to handle an event.",
  ).record(durationSeconds, { [EVENT_TYPE_ATTRIBUTE]: eventType, [OUTCOME_ATTRIBUTE]: outcome });
}

/** Records a request to an ESP32 subcontroller. `errorCode` is the ESP32RequestError code of a failed request. */
export function recordSubcontrollerRequest(
  subcontrollerId: number,
  op: string,
  durationSeconds: number,
  errorCode?: string,
): void {
  getDurationHistogram(
    SUBCONTROLLER_REQUEST_DURATION_METRIC,
    "Time taken by a request to an ESP32 subcontroller, including any wait for its connection.",
  ).record(durationSeconds, {
    "sproot.subcontroller.id": subcontrollerId,
    "sproot.esp32.op": op,
    [OUTCOME_ATTRIBUTE]: errorCode == null ? "success" : "failure",
    ...(errorCode != null ? { "sproot.esp32.error.code": errorCode } : {}),
  });
}

export function recordSubcontrollerMdnsFailure(subcontrollerId: number): void {
  getMeter()
    .createCounter(SUBCONTROLLER_MDNS_FAILURES_METRIC, {
      description:
        "Connection attempts to an ESP32 subcontroller whose host name did not resolve over mDNS.",
      unit: "{failure}",
    })
    .add(1, { "sproot.subcontroller.id": subcontrollerId });
}

/** Records one request to a camera for a still image. */
export function recordCameraImageCapture(cameraId: number, outcome: Outcome): void {
  getMeter()
    .createCounter(CAMERA_IMAGE_CAPTURES_METRIC, {
      description: "Still images Sproot requested from a camera, by outcome.",
      unit: "{image}",
    })
    .add(1, { "sproot.camera.id": cameraId, [OUTCOME_ATTRIBUTE]: outcome });
}

export const NOTIFICATION_OUTCOME_ATTRIBUTE = "sproot.notification.outcome";
/**
 * sent: Apprise accepted it. retry: an attempt failed and another is scheduled. failed and expired
 * are final. cancelled: its destination was disabled or deleted before it was sent.
 */
export type NotificationDeliveryOutcome = "sent" | "retry" | "failed" | "expired" | "cancelled";

/** Records one delivery attempt, or a message that expired or was cancelled without one. */
export function recordNotificationDelivery(
  notificationDestinationId: number,
  outcome: NotificationDeliveryOutcome,
): void {
  getMeter()
    .createCounter(NOTIFICATION_DELIVERIES_METRIC, {
      description: "Outbound notification delivery attempts and expiries, by outcome.",
      unit: "{delivery}",
    })
    .add(1, {
      "sproot.notification.destination_id": notificationDestinationId,
      [NOTIFICATION_OUTCOME_ATTRIBUTE]: outcome,
    });
}

/** sent: the watchdog answered with a 2xx. failed: it did not. stalled: no ping was sent because automations stopped evaluating. */
export type HeartbeatOutcome = "sent" | "failed" | "stalled";

export function recordHeartbeat(outcome: HeartbeatOutcome): void {
  getMeter()
    .createCounter(NOTIFICATION_HEARTBEATS_METRIC, {
      description: "Heartbeat pings to the outside watchdog, by outcome.",
      unit: "{ping}",
    })
    .add(1, { [NOTIFICATION_OUTCOME_ATTRIBUTE]: outcome });
}

export const LOGIN_OUTCOME_ATTRIBUTE = "sproot.login.outcome";
/** failure: the username or password was wrong. rate_limited: refused without checking them. */
export type LoginOutcome = "success" | "failure" | "rate_limited";

export function recordLoginAttempt(outcome: LoginOutcome): void {
  getMeter()
    .createCounter(LOGIN_ATTEMPTS_METRIC, {
      description: "Attempts to log in, by outcome.",
      unit: "{attempt}",
    })
    .add(1, { [LOGIN_OUTCOME_ATTRIBUTE]: outcome });
}
