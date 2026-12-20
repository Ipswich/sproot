import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import type { INotificationEpisodesRepository } from "../../database/repositories/notifications/INotificationEpisodesRepository";
import type { ISettingsRepository } from "../../database/settings/ISettingsRepository";
import type { INotificationDeliveriesRepository } from "../../database/repositories/notifications/INotificationDeliveriesRepository";
import {
  purgeNotificationDeliveriesAsync,
  purgeNotificationEpisodesAsync,
} from "../NotificationHistoryRetention";

describe("NotificationHistoryRetention.ts tests", () => {
  const logger = winston.createLogger({ silent: true });

  function create(retention: string | null | undefined) {
    const episodes = { purgeClosedAsync: sinon.stub().resolves(3) };
    const settings = { getAsync: sinon.stub().resolves(retention) };
    return {
      episodes,
      run: () =>
        purgeNotificationEpisodesAsync(
          episodes as unknown as INotificationEpisodesRepository,
          settings as unknown as ISettingsRepository,
          logger,
        ),
    };
  }

  it("purges closed episodes older than the retention setting", async () => {
    const { episodes, run } = create("90 days");

    assert.equal(await run(), 3);
    assert.isTrue(episodes.purgeClosedAsync.calledOnceWith("90 days"));
  });

  for (const retention of [null, undefined]) {
    it(`keeps every episode when the setting is ${retention}`, async () => {
      const { episodes, run } = create(retention);

      assert.equal(await run(), 0);
      assert.isTrue(episodes.purgeClosedAsync.notCalled);
    });
  }

  it("purges deliveries older than 30 days", async () => {
    const deliveries = { purgeAsync: sinon.stub().resolves(4) };

    assert.equal(
      await purgeNotificationDeliveriesAsync(
        deliveries as unknown as INotificationDeliveriesRepository,
        logger,
      ),
      4,
    );
    assert.isTrue(deliveries.purgeAsync.calledOnceWith("30 days"));
  });
});
