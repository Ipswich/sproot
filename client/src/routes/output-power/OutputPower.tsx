import { Box, Flex, Paper, SegmentedControl, Text } from "@mantine/core";
import {
  OUTPUT_METRIC_UNITS,
  type OutputPowerMetric,
} from "@sproot/common/api/v2/QueryTypes";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { fetchOutputDataAsync, outputsQuery } from "../../requests/outputs";
import {
  CHART_AGGREGATE_OPTIONS,
  getDownsampleMinutes,
  type OutputDataQueryResponse,
  type OutputMetricQueryRequest,
} from "../../requests/queryTypes";
import ChartQueryControls from "../common/ChartQueryControls";
import ChartWithLineList from "../common/ChartWithLineList";
import { useChartData } from "../common/useChartData";
import { useChartQuerySettings } from "../common/useChartQuerySettings";
import { useStoredNames, useStoredValue } from "../common/useStoredValue";
import {
  outputEnergyDownsampleKey,
  outputPowerMetricKey,
  outputPowerToggledKey,
  outputPowerToggledZonesKey,
} from "../utility/LocalStorageKeys";
import PowerChart from "./components/PowerChart";
import PowerZones from "./components/PowerZones";
import {
  buildEnergyPoints,
  buildPowerPoints,
  ENERGY_DOWNSAMPLE_OPTIONS,
  isEnergyDaily,
  sumEnergy,
} from "./powerData";
import { listChartedLines, type PowerLine } from "./powerLines";
import { parsePowerMetric, POWER_METRIC_LABELS } from "./powerMetrics";

const NO_LINES: PowerLine[] = [];
const POWER_AGGREGATE_OPTIONS = CHART_AGGREGATE_OPTIONS.filter(({ value }) =>
  ["avg", "min", "max"].includes(value),
);
const ENERGY_AGGREGATE_OPTIONS = CHART_AGGREGATE_OPTIONS.filter(
  ({ value }) => value === "sum",
);
const METRIC_OPTIONS = Object.entries(POWER_METRIC_LABELS).map(
  ([value, label]) => ({ value, label }),
);

export default function OutputPower() {
  const [metric, setMetric] = useStoredValue(
    outputPowerMetricKey(),
    parsePowerMetric,
  );
  const [energyDownsample, setEnergyDownsample] = useStoredValue(
    outputEnergyDownsampleKey(),
    (stored) => stored ?? "auto",
  );
  const [closedZoneIds, setClosedZoneIds] = useStoredNames(
    outputPowerToggledZonesKey(),
  );
  const { controlProps, chartInterval, customTimeRange, ...settings } =
    useChartQuerySettings("outputPowerChart");
  const isEnergy = metric === "energy";
  const aggregate = isEnergy ? "sum" : settings.aggregate;

  const loadedLines = useQuery({
    ...outputsQuery,
    select: useCallback(
      (outputs: Record<string, IOutputBase>) =>
        listChartedLines(outputs, metric),
      [metric],
    ),
  });
  const lines = loadedLines.data ?? NO_LINES;
  const ids = useMemo(() => lines.map(({ id }) => id), [lines]);

  const { start, end, downsample, data, isLoading, error, isPartial } =
    useChartData<
      OutputMetricQueryRequest,
      NonNullable<OutputDataQueryResponse["data"]>
    >({
      kind: "outputPower",
      chartInterval,
      customTimeRange,
      downsampleSelection: isEnergy ? "1h" : settings.downsampleSelection,
      wholeBuckets: isEnergy,
      aggregate,
      extraRequest: { metric },
      allIds: ids,
      ids,
      enabled: loadedLines.isSuccess,
      fetchFn: fetchOutputDataAsync,
    });

  const isDaily = isEnergyDaily(
    energyDownsample,
    end.getTime() - start.getTime(),
  );
  const points = useMemo(
    () =>
      isEnergy
        ? buildEnergyPoints(data, lines, { start, end }, isDaily)
        : buildPowerPoints(data, lines, aggregate, {
            start,
            end,
            downsample,
            bucketMs: getDownsampleMinutes(downsample) * 60_000,
          }),
    [aggregate, data, downsample, end, isDaily, isEnergy, lines, start],
  );
  const energyTotals = useMemo(
    () => (isEnergy ? sumEnergy(points, lines) : undefined),
    [isEnergy, points, lines],
  );

  return (
    <Box pos="relative">
      <Paper shadow="sm" px="md" py="xs" radius="md" withBorder>
        <Flex my={-12}>
          <h2>{POWER_METRIC_LABELS[metric]}</h2>
          <h5>{OUTPUT_METRIC_UNITS[metric]}</h5>
        </Flex>
        <SegmentedControl
          fullWidth
          size="xs"
          radius="md"
          value={metric}
          onChange={(value) => setMetric(value as OutputPowerMetric)}
          data={METRIC_OPTIONS}
        />
        <ChartWithLineList
          hiddenKey={outputPowerToggledKey()}
          renderChart={(hidden) =>
            error !== undefined ? (
              <Text c="red">Error loading chart data: {error}</Text>
            ) : (
              <>
                {isPartial ? (
                  <Text c="yellow.7">
                    Unable to fetch all data. Showing partial results.
                  </Text>
                ) : null}
                <PowerChart
                  metric={metric}
                  points={points}
                  lines={lines}
                  hiddenOutputs={hidden}
                  isLoading={loadedLines.isLoading || isLoading}
                />
              </>
            )
          }
          controls={
            <ChartQueryControls
              key={isEnergy ? "energy" : "power"}
              {...controlProps}
              aggregate={aggregate}
              aggregateOptions={
                isEnergy ? ENERGY_AGGREGATE_OPTIONS : POWER_AGGREGATE_OPTIONS
              }
              {...(isEnergy && {
                downsample: energyDownsample,
                onDownsampleChange: setEnergyDownsample,
                downsampleOptions: ENERGY_DOWNSAMPLE_OPTIONS,
              })}
            />
          }
          renderList={({ hidden, onHiddenChange, onHighlight }) => (
            <PowerZones
              metric={metric}
              energyTotals={energyTotals}
              hiddenOutputs={hidden}
              onHiddenOutputsChange={onHiddenChange}
              closedZoneIds={closedZoneIds}
              onClosedZoneIdsChange={setClosedZoneIds}
              onHighlight={onHighlight}
            />
          )}
        />
      </Paper>
    </Box>
  );
}
