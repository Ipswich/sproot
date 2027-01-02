import { assert } from "chai";
import { toSystemStatusResponse } from "../toSystemStatusResponse";

const STATUS = {
  system: { totalDiskSize: 1, freeDiskSize: 2 },
  process: { uptime: 3, memoryUsage: 4, heapUsage: 5, cpuUsage: 6 },
  database: {
    size: 7,
    connectionsUsed: 8,
    connectionsFree: 9,
    pendingAcquires: 10,
    pendingCreates: 11,
  },
  timelapse: { imageCount: 12, directorySize: 13 },
};

describe("toSystemStatusResponse", () => {
  it("has every field of the status", () => {
    assert.deepEqual(toSystemStatusResponse(STATUS), STATUS);
  });

  it("leaves out fields that the API does not have", () => {
    const status = {
      ...STATUS,
      secret: true,
      database: { ...STATUS.database, password: "secret" },
    };

    assert.deepEqual(toSystemStatusResponse(status), STATUS);
  });
});
