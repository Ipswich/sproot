import {
  SensorDataQueryRequest,
  validateSensorDataQueryRequest,
} from "@sproot/common/api/v2/QueryTypes";
import { createDataQueryHandler } from "../../shared/DataQueryHandler";

export const sensorDataQueryHandlerAsync = createDataQueryHandler<
  SensorDataQueryRequest,
  { data: unknown; nextCursor?: string }
>(
  validateSensorDataQueryRequest,
  {
    label: "Sensor",
    existsAsync: async (db, id) => (await db.sensors.getByIdAsync(id)).length > 0,
  },
  async (db, params) => db.sensors.getDataAsync(params),
);
