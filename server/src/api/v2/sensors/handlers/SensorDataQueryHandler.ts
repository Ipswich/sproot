import { SensorDataQuery } from "@sproot/common/api/v2/Schemas";
import { createDataQueryHandler } from "../../shared/DataQueryHandler";

export const sensorDataQueryHandlerAsync = createDataQueryHandler<SensorDataQuery>({
  label: "Sensor",
  existsAsync: async (db, id) => (await db.sensors.getByIdAsync(id)).length > 0,
  getDataAsync: (db, query) => db.sensors.getDataAsync(query),
});
