import type { OutputPowerMetric } from "@sproot/common/api/v2/QueryTypes";
import type { Output } from "@sproot/common/api/v2/Schemas";

export type PowerLine = Pick<Output, "id" | "color"> & { name: string };

/** The outputs to list for a metric. Groups have no volts or amps, so their children take their place. */
export function listPowerLines(outputs: Output[], metric: OutputPowerMetric) {
  const metered = outputs
    .filter(({ power }) => power)
    .map((output) => ({ ...output, name: output.name ?? "" }));
  const listsChildren = metric === "volts" || metric === "amps";
  return metered
    .filter(({ parentOutputId }) => parentOutputId == null)
    .flatMap((output) => {
      const children = listsChildren
        ? metered.filter(({ parentOutputId }) => parentOutputId === output.id)
        : [];
      return children.length > 0
        ? children.map((child) => ({
            ...child,
            deviceZoneId: output.deviceZoneId,
          }))
        : [output];
    });
}

/** The listed outputs without what changes with each reading, so that the chart is not drawn again for it. */
export function listChartedLines(
  outputs: Output[],
  metric: OutputPowerMetric,
): PowerLine[] {
  return listPowerLines(outputs, metric).map(({ id, name, color }) => ({
    id,
    name,
    color,
  }));
}
