import { BatchObservableResult, metrics, ObservableResult } from "@opentelemetry/api";
import { SPROOT_SCOPE_NAME } from "./Spans";
import { CurrentValueSeries } from "./SystemMetrics";

export const SENSOR_INFO_METRIC = "sproot.sensor.info";
export const OUTPUT_INFO_METRIC = "sproot.output.info";
export const SUBCONTROLLER_INFO_METRIC = "sproot.subcontroller.info";
export const AUTOMATION_INFO_METRIC = "sproot.automation.info";
export const AUTOMATION_MET_METRIC = "sproot.automation.met";

type Named = { id: number; name: string };

/** Where the current names of the things other metrics identify by id come from. */
export type EntityNameSource = {
  getSensorsAsync(): Promise<Named[]>;
  getOutputsAsync(): Promise<Named[]>;
  getSubcontrollersAsync(): Promise<Named[]>;
  getAutomationsAsync(): Promise<Named[]>;
};

/**
 * Observes the name of each sensor, output, subcontroller and automation each time metrics are
 * collected, as 1 for its current name. Dashboards join these to other metrics by id, so renaming
 * something does not split the series of its other metrics. A name that is no longer in use is
 * reported as 0. Returns a function that stops observing.
 */
export function observeEntityNames(source: EntityNameSource): () => void {
  const meter = metrics.getMeter(SPROOT_SCOPE_NAME);
  const createEntity = (entity: string, metric: string, getAsync: () => Promise<Named[]>) => ({
    entity,
    getAsync,
    series: new CurrentValueSeries(),
    gauge: meter.createObservableGauge(metric, {
      description: `The name of each ${entity}: 1 for its current name.`,
      unit: `{${entity}}`,
    }),
  });
  const entities = [
    createEntity("sensor", SENSOR_INFO_METRIC, () => source.getSensorsAsync()),
    createEntity("output", OUTPUT_INFO_METRIC, () => source.getOutputsAsync()),
    createEntity("subcontroller", SUBCONTROLLER_INFO_METRIC, () => source.getSubcontrollersAsync()),
    createEntity("automation", AUTOMATION_INFO_METRIC, () => source.getAutomationsAsync()),
  ];
  const gauges = entities.map(({ gauge }) => gauge);
  const callback = async (result: BatchObservableResult) => {
    await Promise.allSettled(
      entities.map(async ({ entity, getAsync, series, gauge }) => {
        const named = await getAsync();
        for (const { id, value, isCurrent } of series.update(named.map((e) => [e.id, e.name]))) {
          result.observe(gauge, isCurrent ? 1 : 0, {
            [`sproot.${entity}.id`]: id,
            [`sproot.${entity}.name`]: value,
          });
        }
      }),
    );
  };
  meter.addBatchObservableCallback(callback, gauges);
  return () => meter.removeBatchObservableCallback(callback, gauges);
}

/**
 * Observes whether each automation's conditions are met each time metrics are collected. An
 * automation that is disabled or gone is reported as not met. Returns a function that stops
 * observing.
 */
export function observeAutomationsMet(
  getAutomations: () => Iterable<{ id: number; enabled: boolean; isTriggered: boolean }>,
): () => void {
  const met = metrics.getMeter(SPROOT_SCOPE_NAME).createObservableGauge(AUTOMATION_MET_METRIC, {
    description: "Whether an automation is enabled and its conditions are met.",
    unit: "{automation}",
  });
  const reported = new Set<number>();
  const callback = (result: ObservableResult) => {
    const metIds = new Set<number>();
    for (const { id, enabled, isTriggered } of getAutomations()) {
      reported.add(id);
      if (enabled && isTriggered) {
        metIds.add(id);
      }
    }
    for (const id of reported) {
      result.observe(metIds.has(id) ? 1 : 0, { "sproot.automation.id": id });
    }
  };
  met.addCallback(callback);
  return () => met.removeCallback(callback);
}
