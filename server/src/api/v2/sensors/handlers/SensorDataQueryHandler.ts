import { SensorDataQueryRequest, SensorDataQueryResponse } from "@sproot/common/api/v2/QueryTypes";
import { createDataQueryHandler } from "../../shared/DataQueryHandler";

export const sensorDataQueryHandlerAsync = createDataQueryHandler<
  SensorDataQueryRequest,
  SensorDataQueryResponse
>({
  label: "Sensor",
  existsAsync: async (db, id) => (await db.sensors.getByIdAsync(id)).length > 0,
  getDataAsync: (db, query) => db.sensors.getDataAsync(query),
});
