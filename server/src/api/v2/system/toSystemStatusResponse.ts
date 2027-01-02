import { SystemStatus as SystemStatusResponse } from "@sproot/common/api/v2/Schemas";
import { SystemStatus } from "../../../system/StatusMonitor";

export function toSystemStatusResponse({
  system,
  process,
  database,
  timelapse,
}: SystemStatus): SystemStatusResponse {
  return {
    system: {
      totalDiskSize: system.totalDiskSize,
      freeDiskSize: system.freeDiskSize,
    },
    process: {
      uptime: process.uptime,
      memoryUsage: process.memoryUsage,
      heapUsage: process.heapUsage,
      cpuUsage: process.cpuUsage,
    },
    database: {
      size: database.size,
      connectionsUsed: database.connectionsUsed,
      connectionsFree: database.connectionsFree,
      pendingAcquires: database.pendingAcquires,
      pendingCreates: database.pendingCreates,
    },
    timelapse: {
      imageCount: timelapse.imageCount,
      directorySize: timelapse.directorySize,
    },
  };
}
