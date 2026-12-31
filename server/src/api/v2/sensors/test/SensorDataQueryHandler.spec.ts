import { sensorDataQueryHandlerAsync } from "../handlers/SensorDataQueryHandler";
import { testDataQueryHandlerTests } from "../../shared/test/sharedDataQueryHandlerTests";

testDataQueryHandlerTests({
  handlerName: "SensorDataQueryHandler.ts",
  url: "/api/v2/sensors/1/data",
  handler: sensorDataQueryHandlerAsync,
  repository: "sensors",
  label: "Sensor",
  responseData: {
    data: {
      id: 1,
      name: "temperature",
      units: "°C",
      statistics: { avg: [25], min: [20], max: [30], count: [60] },
    },
    xAxis: { field: "time", values: ["2024-01-01T00:00:00.000Z"] },
  },
  deviceOptions: { readingTypes: ["temperature"] },
});
