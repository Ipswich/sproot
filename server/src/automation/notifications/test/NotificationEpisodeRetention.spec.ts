import { assert } from "chai";
import sinon from "sinon";
import winston from "winston";
import type { INotificationEpisodesRepository } from "../../../database/repositories/notifications/INotificationEpisodesRepository";
import type { ISettingsRepository } from "../../../database/settings/ISettingsRepository";
import { purgeNotificationEpisodesAsync } from "../NotificationEpisodeRetention";

describe("NotificationEpisodeRetention.ts tests", () => {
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
});
