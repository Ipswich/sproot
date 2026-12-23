import { assert } from "chai";
import sinon from "sinon";
import type { ISettingsRepository } from "../../../database/settings/ISettingsRepository";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import type winston from "winston";
import { toSecondsOfDay } from "@sproot/common/automation/TimeConditionTimePoints";
import { TimeExpressionResolver } from "../TimeExpressionResolver";

function createResolverAsync(latitude: string | null, longitude: string | null) {
  const settingsRepository = {
    getManyAsync: async () => ({ "system.latitude": latitude, "system.longitude": longitude }),
  } as unknown as ISettingsRepository;
  const logger = { error: sinon.stub(), debug: sinon.stub() } as unknown as winston.Logger;
  return TimeExpressionResolver.createInstanceAsync(settingsRepository, new MemoryEventBus(logger));
}

describe("TimeExpressionResolver getEventTimes", () => {
  it("matches the resolved time of each event, at any hour of the day", async () => {
    using resolver = await createResolverAsync("45.5", "-122.6");
    for (const hours of [0, 12, 23]) {
      const now = new Date(2026, 11, 22, hours, 30);
      const times = resolver.getEventTimes(now);
      for (const event of ["sunrise", "solarNoon", "sunset", "moonrise"] as const) {
        assert.equal(times[event], toSecondsOfDay(resolver.resolveToDate(event, now)!), event);
      }
    }
  });

  it("works the times out once a day", async () => {
    using resolver = await createResolverAsync("45.5", "-122.6");
    const morning = resolver.getEventTimes(new Date(2026, 11, 22, 1));
    assert.strictEqual(resolver.getEventTimes(new Date(2026, 11, 22, 23)), morning);
    assert.notEqual(resolver.getEventTimes(new Date(2026, 11, 23, 1)).sunrise, morning.sunrise);
  });

  it("has null for an event that does not happen", async () => {
    using resolver = await createResolverAsync("70", "20");
    const times = resolver.getEventTimes(new Date(2026, 5, 21, 12));
    assert.isNull(times.sunset);
    assert.isNumber(times.solarNoon);
  });

  it("is empty without a location", async () => {
    using resolver = await createResolverAsync(null, null);
    assert.deepEqual(resolver.getEventTimes(new Date()), {});
  });
});
