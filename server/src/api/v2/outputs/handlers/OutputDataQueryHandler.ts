import { OutputDataQuery } from "@sproot/common/api/v2/Schemas";
import { OutputMetric } from "@sproot/common/outputs/OutputMetric";
import { Aggregate, VALID_AGGREGATES } from "../../../../history/QueryTypes";
import { createDataQueryHandler } from "../../shared/DataQueryHandler";

const METRIC_AGGREGATES: Record<OutputMetric, readonly Aggregate[]> = {
  value: VALID_AGGREGATES,
  watts: ["min", "max", "avg", "count"],
  volts: ["min", "max", "avg", "count"],
  amps: ["min", "max", "avg", "count"],
  energy: ["sum"],
};

export const outputDataQueryHandlerAsync = createDataQueryHandler<OutputDataQuery>({
  label: "Output",
  existsAsync: async (db, id) => (await db.outputs.getByIdAsync(id)).length > 0,
  getDataAsync: (db, query) => db.outputs.getDataAsync(query),
  findErrors: ({ metric = "value", aggregates = [] }) => {
    const allowed = METRIC_AGGREGATES[metric];
    return aggregates.every((aggregate) => allowed.includes(aggregate))
      ? []
      : [`aggregates for ${metric} must be among: ${allowed.join(", ")}`];
  },
});
