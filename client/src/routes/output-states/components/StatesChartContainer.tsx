import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { useQuery } from "@tanstack/react-query";
import { Box, Text } from "@mantine/core";
import { fetchOutputDataAsync, outputsQuery } from "../../../requests/outputs";
import { memo, useMemo } from "react";
import type { Aggregate } from "../../../requests/queryTypes";
import {
  buildChartTimeline,
  mergeDataIntoTimeline,
} from "../../../requests/chartDataTypes";
import { isLineShown } from "../../common/lineVisibility";
import { useChartData } from "../../common/useChartData";
import { OutputDataTransformer } from "./OutputDataTransformer";
import { listOutputs } from "./listOutputs";
import StatesChart from "./StatesChart";

const NO_OUTPUTS: ReturnType<typeof listChartOutputs> = [];

/** Leaves out what changes with each reading, so that the chart is not drawn again for it. */
function listChartOutputs(outputs: Record<string, IOutputBase>) {
  return listOutputs(outputs).map(({ id, name, color }) => ({
    id,
    name,
    color,
  }));
}

interface StatesChartContainerProps {
  chartInterval: string;
  hiddenOutputs: string[];
  customTimeRange?: { start: Date; end: Date } | null;
  aggregate: Aggregate;
  downsampleSelection: string;
  percentile?: number;
  valueSuffix?: string;
}

function StatesChartContainer({
  chartInterval,
  hiddenOutputs,
  customTimeRange,
  aggregate,
  downsampleSelection,
  percentile,
  valueSuffix,
}: StatesChartContainerProps) {
  const loadedOutputs = useQuery({
    ...outputsQuery,
    select: listChartOutputs,
    staleTime: 60000,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const outputs = loadedOutputs.data ?? NO_OUTPUTS;
  const visibleOutputs = useMemo(
    () => outputs.filter((output) => isLineShown(output, hiddenOutputs)),
    [hiddenOutputs, outputs],
  );
  const allIds = useMemo(() => outputs.map(({ id }) => id), [outputs]);
  const ids = useMemo(
    () => visibleOutputs.map((output) => output.id),
    [visibleOutputs],
  );

  const { start, end, downsample, data, isLoading, error, isPartial } =
    useChartData({
      kind: "outputData",
      chartInterval,
      customTimeRange,
      downsampleSelection,
      aggregate,
      percentile,
      extraRequest: {},
      allIds,
      ids,
      enabled: loadedOutputs.isSuccess,
      fetchFn: fetchOutputDataAsync,
    });

  const transformed = useMemo(
    () =>
      data
        ? OutputDataTransformer.transform(data, visibleOutputs, aggregate)
        : null,
    [aggregate, data, visibleOutputs],
  );

  const displayDataSeries = useMemo(() => {
    if (!transformed) {
      return [];
    }

    return mergeDataIntoTimeline(
      buildChartTimeline(start, end, downsample),
      transformed.dataSeries,
    );
  }, [downsample, end, start, transformed]);

  const hasVisibleValues = displayDataSeries.some((dataPoint) =>
    Object.keys(dataPoint).some(
      (key) =>
        key !== "name" && key !== "units" && dataPoint[key] !== undefined,
    ),
  );

  const isInitialLoading = loadedOutputs.isLoading || isLoading;

  if (error !== undefined) {
    return (
      <Box>
        <Text c="red">Error loading chart data: {error}</Text>
      </Box>
    );
  }

  return (
    <Box>
      {isPartial ? (
        <Text c="yellow.7">
          Unable to fetch all data. Showing partial results.
        </Text>
      ) : null}
      <StatesChart
        dataSeries={displayDataSeries}
        chartSeries={transformed?.chartSeries ?? []}
        chartRendering={isInitialLoading}
        showEmptyState={!isInitialLoading && !hasVisibleValues}
        allOutputsHidden={outputs.length > 0 && visibleOutputs.length === 0}
        valueSuffix={valueSuffix ?? transformed?.units ?? "%"}
        aggregate={aggregate}
        downsample={downsample}
      />
    </Box>
  );
}

export default memo(StatesChartContainer);
