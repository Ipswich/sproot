import { assert } from "chai";
import {
  IAutomationEventPayload,
  IConditionEvaluation,
  IConditionEvaluations,
} from "@sproot/common/automation/IAutomationEventPayload";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import {
  classifyEvaluation,
  INITIAL_TRACKER_STATE,
  NotificationInputState,
  NotificationTiming,
  NotificationTrackerState,
  stepNotification,
  stopNotification,
} from "../NotificationStateMachine";

const T0 = Date.parse("2026-12-19T23:32:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);

function sensorEvaluation(
  result: boolean,
  observedAt: Date | null,
  observedValue: number | null = observedAt == null ? null : 1,
): IConditionEvaluation {
  return {
    condition: {
      kind: "sensor",
      id: 1,
      sensorId: 1,
      readingType: ReadingType.temperature,
      operator: "less",
      comparisonValue: 2,
      comparisonLookback: null,
    },
    result,
    observedValue,
    observedAt: observedAt?.toISOString() ?? null,
  };
}

function weekdayEvaluation(result: boolean): IConditionEvaluation {
  return {
    condition: { kind: "weekday", id: 2, weekdays: 127 },
    result,
    observedValue: null,
    observedAt: null,
  };
}

function payload(
  anyOf: IConditionEvaluation[],
  groups: Partial<IConditionEvaluations> = {},
  operator: "and" | "or" = "or",
): IAutomationEventPayload {
  return {
    automationId: 1,
    automationName: "Cold weather",
    operator,
    conditions: { allOf: [], anyOf, oneOf: [], ...groups },
  };
}

const conditions = (label: number): IConditionEvaluations => ({
  allOf: [],
  anyOf: [sensorEvaluation(label < 2, at(0), label)],
  oneOf: [],
});

const TIMING: NotificationTiming = {
  triggerDelayMs: 0,
  resolveDelayMs: 0,
  cooldownMs: 0,
  renotifyMs: null,
  notifyOnResolve: true,
};

/** Runs a sequence of inputs, one per listed second, and returns every step's effects and the last state. */
function run(
  inputs: [seconds: number, input: NotificationInputState][],
  timing: Partial<NotificationTiming> = {},
  initial: NotificationTrackerState = INITIAL_TRACKER_STATE,
  ignoreUnknown = false,
) {
  let state = initial;
  const steps = inputs.map(([seconds, input]) => {
    const step = stepNotification(
      state,
      input,
      conditions(seconds),
      at(seconds),
      { ...TIMING, ...timing },
      ignoreUnknown,
    );
    state = step.state;
    if (state.episode != null && state.episode.id === 0) {
      state = { ...state, episode: { ...state.episode, id: 1 } };
    }
    return step.effects;
  });
  return { steps, state };
}

const kinds = (effects: ReturnType<typeof run>["steps"][number]) =>
  effects.map((effect) => (effect.type === "send" ? `send:${effect.kind}` : effect.type));

describe("NotificationStateMachine.ts tests", () => {
  describe("classifyEvaluation", () => {
    const now = at(600);

    it("follows the automation's result when every input is current", () => {
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(true, at(590))]), true, now, 300_000),
        "triggered",
      );
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(false, at(590))]), false, now, 300_000),
        "clear",
      );
    });

    it("is unknown when an input is missing or older than the staleness limit", () => {
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(false, null)]), false, now, 300_000),
        "unknown",
      );
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(true, at(0))]), true, now, 300_000),
        "unknown",
      );
    });

    it("never treats a reading as stale when there is no staleness limit", () => {
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(true, at(-86_400))]), true, now, null),
        "triggered",
      );
      assert.equal(
        classifyEvaluation(payload([sensorEvaluation(false, null)]), false, now, null),
        "unknown",
      );
    });

    const fresh = (result: boolean) => sensorEvaluation(result, at(590));
    const stale = (result: boolean) => sensorEvaluation(result, null);

    it("stays triggered when an anyOf condition that is met is current", () => {
      assert.equal(
        classifyEvaluation(payload([fresh(true), stale(false)]), true, now, 300_000),
        "triggered",
      );
      assert.equal(
        classifyEvaluation(payload([fresh(false), stale(true)]), true, now, 300_000),
        "unknown",
      );
    });

    it("is clear when a current allOf condition that is not met rules out a trigger", () => {
      const evaluation = payload([], { allOf: [fresh(false), stale(true)] }, "and");
      assert.equal(classifyEvaluation(evaluation, false, now, 300_000), "clear");
      assert.equal(
        classifyEvaluation(
          payload([], { allOf: [fresh(true), stale(true)] }, "and"),
          true,
          now,
          300_000,
        ),
        "unknown",
      );
    });

    it("is unknown for oneOf when a stale condition could be the second one met", () => {
      assert.equal(
        classifyEvaluation(payload([], { oneOf: [fresh(true), stale(false)] }), true, now, 300_000),
        "unknown",
      );
      assert.equal(
        classifyEvaluation(
          payload([], { oneOf: [fresh(true), fresh(true), stale(false)] }),
          false,
          now,
          300_000,
        ),
        "clear",
      );
      assert.equal(
        classifyEvaluation(
          payload([], { oneOf: [fresh(false), stale(false)] }),
          false,
          now,
          300_000,
        ),
        "unknown",
      );
    });

    it("combines groups with the automation's operator", () => {
      const andOperator = payload([stale(true)], { allOf: [fresh(false)] }, "and");
      assert.equal(classifyEvaluation(andOperator, false, now, 300_000), "clear");

      const orOperator = payload([stale(false)], { allOf: [fresh(true)] }, "or");
      assert.equal(classifyEvaluation(orOperator, true, now, 300_000), "triggered");

      const undecided = payload([stale(false)], { allOf: [fresh(false)] }, "or");
      assert.equal(classifyEvaluation(undecided, false, now, 300_000), "unknown");
    });

    it("ignores conditions that have no observed value, such as weekdays", () => {
      assert.equal(
        classifyEvaluation(payload([weekdayEvaluation(true)]), true, now, 300_000),
        "triggered",
      );
      assert.equal(
        classifyEvaluation(payload([weekdayEvaluation(false)]), false, now, 300_000),
        "clear",
      );
    });
  });

  describe("stepNotification", () => {
    it("opens an episode and notifies as soon as the trigger delay has passed", () => {
      const { steps, state } = run(
        [
          [0, "triggered"],
          [299, "triggered"],
          [300, "triggered"],
        ],
        {
          triggerDelayMs: 300_000,
        },
      );
      assert.deepEqual(steps.map(kinds), [[], [], ["open_episode", "send:triggered"]]);
      const open = steps[2]![0]!;
      assert.equal(open.type, "open_episode");
      if (open.type === "open_episode") {
        assert.deepEqual(open.triggeredAt, at(0));
        assert.deepEqual(open.conditions, conditions(0));
        assert.deepEqual(open.notifiedAt, at(300));
      }
      assert.deepEqual(state.lastTriggerNotifiedAt, at(300));
    });

    it("records when the conditions stopped holding, and resolves after the resolve delay", () => {
      const { steps, state } = run(
        [
          [0, "triggered"],
          [100, "clear"],
          [159, "clear"],
          [160, "clear"],
        ],
        { resolveDelayMs: 60_000 },
      );
      assert.deepEqual(steps.map(kinds), [
        ["open_episode", "send:triggered"],
        [],
        [],
        ["close_episode", "send:resolved"],
      ]);
      const close = steps[3]![0]!;
      if (close.type === "close_episode") {
        assert.deepEqual(close.resolvedAt, at(100));
        assert.deepEqual(close.conditions, conditions(100));
        assert.equal(close.endReason, "resolved");
      }
      assert.isNull(state.episode);
    });

    it("ignores flapping shorter than the delays", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [30, "clear"],
          [40, "triggered"],
          [100, "triggered"],
          [130, "clear"],
        ],
        { triggerDelayMs: 60_000, resolveDelayMs: 60_000 },
      );
      assert.deepEqual(steps.map(kinds), [[], [], [], ["open_episode", "send:triggered"], []]);
      const open = steps[3]![0]!;
      if (open.type === "open_episode") {
        assert.deepEqual(open.triggeredAt, at(40));
      }
    });

    it("keeps counting the trigger delay through a gap in the data", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [100, "unknown"],
          [200, "triggered"],
          [300, "triggered"],
        ],
        { triggerDelayMs: 300_000 },
      );
      assert.deepEqual(steps.map(kinds), [
        [],
        ["set_data_unavailable_notified_at", "send:data_unavailable"],
        ["set_data_unavailable_notified_at", "send:data_restored"],
        ["open_episode", "send:triggered"],
      ]);
      const open = steps[3]![0]!;
      assert.equal(open.type, "open_episode");
      if (open.type === "open_episode") {
        assert.deepEqual(open.triggeredAt, at(0));
        assert.deepEqual(open.conditions, conditions(0));
      }
    });

    it("restarts the trigger delay when the data returns with a different result", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [100, "unknown"],
          [150, "clear"],
          [200, "triggered"],
          [499, "triggered"],
          [500, "triggered"],
        ],
        { triggerDelayMs: 300_000 },
      );
      assert.deepEqual(kinds(steps[4]!), []);
      const open = steps[5]![0]!;
      assert.equal(open.type, "open_episode");
      if (open.type === "open_episode") {
        assert.deepEqual(open.triggeredAt, at(200));
      }
    });

    it("keeps counting the resolve delay through a gap in the data", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [100, "clear"],
          [130, "unknown"],
          [150, "clear"],
          [160, "clear"],
        ],
        { resolveDelayMs: 60_000 },
      );
      assert.deepEqual(kinds(steps[3]!), [
        "set_data_unavailable_notified_at",
        "send:data_restored",
        "update_episode",
      ]);
      const close = steps[4]![0]!;
      assert.equal(close.type, "close_episode");
      if (close.type === "close_episode") {
        assert.deepEqual(close.resolvedAt, at(100));
      }
    });

    it("marks an episode unknown from when the gap began, even if that was during startup", () => {
      const first = run(
        [
          [0, "triggered"],
          [100, "unknown"],
        ],
        {},
        INITIAL_TRACKER_STATE,
        true,
      );
      const { steps } = run([[200, "unknown"]], {}, first.state);
      const markUnknown = steps[0]!.find((effect) => effect.type === "update_episode");
      assert.deepEqual(markUnknown, { type: "update_episode", changes: { unknownSince: at(100) } });
    });

    it("records a resolve without a message when notifyOnResolve is off", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [10, "clear"],
        ],
        { notifyOnResolve: false },
      );
      assert.deepEqual(kinds(steps[1]!), ["close_episode"]);
    });

    it("holds the trigger message until the cooldown ends, and sends it if still triggered", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [10, "clear"],
          [20, "triggered"],
          [299, "triggered"],
          [300, "triggered"],
        ],
        { cooldownMs: 300_000 },
      );
      assert.deepEqual(steps.map(kinds), [
        ["open_episode", "send:triggered"],
        ["close_episode", "send:resolved"],
        ["open_episode"],
        [],
        ["send:triggered", "update_episode"],
      ]);
    });

    it("sends no resolve for an episode whose trigger the cooldown held back", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [10, "clear"],
          [20, "triggered"],
          [30, "clear"],
        ],
        {
          cooldownMs: 300_000,
        },
      );
      assert.deepEqual(kinds(steps[3]!), ["close_episode"]);
    });

    it("sends reminders at the re-notify interval while triggered", () => {
      const { steps } = run(
        [
          [0, "triggered"],
          [3599, "triggered"],
          [3600, "triggered"],
          [7200, "triggered"],
        ],
        { renotifyMs: 3_600_000 },
      );
      assert.deepEqual(steps.map(kinds), [
        ["open_episode", "send:triggered"],
        [],
        ["send:renotify", "update_episode"],
        ["send:renotify", "update_episode"],
      ]);
    });

    it("keeps the episode open while its data is unknown, and continues it when data returns", () => {
      const { steps, state } = run([
        [0, "triggered"],
        [600, "unknown"],
        [900, "triggered"],
      ]);
      assert.deepEqual(steps.map(kinds), [
        ["open_episode", "send:triggered"],
        ["set_data_unavailable_notified_at", "send:data_unavailable", "update_episode"],
        ["set_data_unavailable_notified_at", "send:data_restored", "update_episode"],
      ]);
      const markUnknown = steps[1]![2]!;
      if (markUnknown.type === "update_episode") {
        assert.deepEqual(markUnknown.changes, { unknownSince: at(600) });
      }
      const clearUnknown = steps[2]![2]!;
      if (clearUnknown.type === "update_episode") {
        assert.deepEqual(clearUnknown.changes, { unknownSince: null });
      }
      assert.isNotNull(state.episode);
      assert.isNull(state.episode!.unknownSince);
    });

    it("resolves an episode whose data comes back clear", () => {
      const { steps } = run([
        [0, "triggered"],
        [600, "unknown"],
        [900, "clear"],
      ]);
      assert.deepEqual(kinds(steps[2]!), [
        "set_data_unavailable_notified_at",
        "send:data_restored",
        "update_episode",
        "close_episode",
        "send:resolved",
      ]);
    });

    it("reports unavailable data while clear, once, and opens no episode", () => {
      const { steps, state } = run([
        [0, "clear"],
        [60, "unknown"],
        [120, "unknown"],
        [180, "clear"],
      ]);
      assert.deepEqual(steps.map(kinds), [
        [],
        ["set_data_unavailable_notified_at", "send:data_unavailable"],
        [],
        ["set_data_unavailable_notified_at", "send:data_restored"],
      ]);
      assert.isNull(state.episode);
    });

    it("changes nothing for unknown data while unknown is ignored", () => {
      const { steps } = run(
        [
          [0, "unknown"],
          [60, "unknown"],
        ],
        {},
        INITIAL_TRACKER_STATE,
        true,
      );
      assert.deepEqual(steps.map(kinds), [[], []]);
    });

    it("continues an episode left open across a restart", () => {
      const restored: NotificationTrackerState = {
        current: null,
        unknownSince: null,
        episode: {
          id: 4,
          triggeredAt: at(-3600),
          triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
          notifiedAt: at(-3600),
          lastNotifiedAt: at(-3600),
          unknownSince: null,
        },
        lastTriggerNotifiedAt: at(-3600),
        dataUnavailableNotifiedAt: null,
      };
      const stillTriggered = run(
        [
          [0, "triggered"],
          [60, "triggered"],
        ],
        {},
        restored,
        true,
      );
      assert.deepEqual(stillTriggered.steps.map(kinds), [[], []]);
      assert.equal(stillTriggered.state.episode!.id, 4);

      const nowClear = run(
        [
          [0, "clear"],
          [60, "clear"],
        ],
        { resolveDelayMs: 60_000 },
        restored,
        true,
      );
      assert.deepEqual(nowClear.steps.map(kinds), [[], ["close_episode", "send:resolved"]]);
    });

    it("opens an episode immediately for a new action on an automation that is already triggered", () => {
      const { steps } = run([[0, "triggered"]]);
      assert.deepEqual(kinds(steps[0]!), ["open_episode", "send:triggered"]);
    });
  });

  describe("stopNotification", () => {
    it("closes an open episode silently and clears unavailable data", () => {
      const { state } = run([
        [0, "triggered"],
        [60, "unknown"],
      ]);
      const step = stopNotification(state, at(120));
      assert.deepEqual(
        step.effects.map((effect) => effect.type),
        ["close_episode", "set_data_unavailable_notified_at"],
      );
      const close = step.effects[0]!;
      if (close.type === "close_episode") {
        assert.deepEqual(close.resolvedAt, at(120));
        assert.isNull(close.conditions);
        assert.equal(close.endReason, "automation_disabled");
      }
      assert.isNull(step.state.episode);
      assert.isNull(step.state.current);
      assert.deepEqual(step.state.lastTriggerNotifiedAt, at(0));
    });

    it("does nothing for an action with nothing open", () => {
      assert.deepEqual(stopNotification(INITIAL_TRACKER_STATE, at(0)).effects, []);
    });
  });
});
