import { outputDataQueryHandlerAsync } from "../handlers/OutputDataQueryHandler";
import { testDataQueryHandlerTests } from "../../shared/test/sharedDataQueryHandlerTests";

testDataQueryHandlerTests({
  handlerName: "OutputDataQueryHandler.ts",
  url: "/api/v2/outputs/1/data",
  handler: outputDataQueryHandlerAsync,
  repository: "outputs",
  label: "Output",
  responseData: {
    data: {
      id: 1,
      name: "output_1",
      units: "V",
      statistics: { avg: [100], min: [50], max: [150], count: [60] },
    },
    xAxis: { field: "time", values: ["2024-01-01T00:00:00.000Z"] },
  },
  deviceOptions: { metric: "watts" },
  invalidDeviceOptions: [
    {
      query: { metric: "energy", aggregates: ["sum", "avg"] },
      details: ["aggregates for energy must be among: sum"],
    },
    {
      query: { metric: "watts", aggregates: ["percentile"] },
      details: ["aggregates for watts must be among: min, max, avg, count"],
    },
  ],
});
