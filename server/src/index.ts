import mainAsync, { gracefulHaltAsync } from "./program";
import { DI_KEYS } from "./utils/DependencyInjectionConstants";
import { ISprootDB } from "./database/ISprootDB";
import { StartupTrace } from "./telemetry/Startup";
import { epochMilliseconds } from "./telemetry/Spans";
import { listenForRequests } from "./system/ServerListen";
import { logServerListening } from "./system/ServerReady";

const startup = new StartupTrace();
mainAsync(startup).then((app) => {
  const listenStartedAt = epochMilliseconds();
  const server = listenForRequests(app, 3000, async (error) => {
    if (error) {
      throw error;
    }
    startup.recordStep("listen", listenStartedAt);
    startup.end();
    app.set("gracefulHaltAsync", async (after: () => Promise<void>) => {
      await gracefulHaltAsync(server, app, after);
    });
    const logger = app.get(DI_KEYS.Logger);
    logServerListening(logger, 3000);

    const sprootDB = app.get(DI_KEYS.SprootDB) as ISprootDB;

    // Graceful shutdown on signals
    process.on("SIGINT", async () => {
      await gracefulHaltAsync(server, app);
    });
    process.on("SIGTERM", async () => {
      await gracefulHaltAsync(server, app);
    });

    await sprootDB.system.deleteOldDatabaseAsync(logger);
    await sprootDB.system.refreshAllAggregateTablesAsync(logger);
  });
});
