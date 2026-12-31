import { assert } from "chai";
import { SDBNotificationEpisode } from "@sproot/common/database/SDBNotificationEpisode";
import { toNotificationEpisodeResponse } from "../toNotificationEpisodeResponse";

describe("toNotificationEpisodeResponse", () => {
  const open: SDBNotificationEpisode = {
    id: 3,
    notificationActionId: 2,
    triggeredAt: new Date("2026-12-19T23:32:00Z"),
    triggerConditions: { allOf: [], anyOf: [], oneOf: [] },
    notifiedAt: null,
    lastNotifiedAt: null,
    resolvedAt: null,
    resolveConditions: null,
    endReason: null,
    unknownSince: null,
  };

  it("sends null for what an open episode does not have yet", () => {
    assert.deepEqual<object>(toNotificationEpisodeResponse(open), {
      ...open,
      triggeredAt: "2026-12-19T23:32:00.000Z",
    });
  });

  it("completes conditions that were stored without every property", () => {
    const { triggerConditions } = toNotificationEpisodeResponse({
      ...open,
      triggerConditions: {
        allOf: [
          {
            condition: {
              kind: "output",
              id: 1,
              outputId: 2,
              operator: "greater",
              comparisonValue: 0,
              comparisonLookback: null,
            },
            result: true,
            observedValue: 100,
            observedAt: "2026-12-19T23:32:00.000Z",
          },
        ],
        anyOf: [],
        oneOf: [],
      },
    });
    assert.propertyVal(triggerConditions.allOf[0]!.condition, "metric", "value");
  });

  it("leaves out properties that are not part of the API", () => {
    assert.notProperty(
      toNotificationEpisodeResponse({ ...open, ...{ internal: true } }),
      "internal",
    );
  });
});
