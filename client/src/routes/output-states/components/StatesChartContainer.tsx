import { useQuery } from "@tanstack/react-query";
import { Box, Text } from "@mantine/core";
import { fetchOutputDataAsync, outputsQuery } from "../../../requests/outputs";
import { useMemo } from "react";
import type { Aggregate } from "../../../requests/queryTypes";
import {
  buildChartTimeline,
  mergeDataIntoTimeline,
} from "../../../requests/chartDataTypes";
import { itemsInOpenZones } from "../../common/groupByDeviceZone";
import { useChartData } from "../../common/useChartData";
import { OutputDataTransformer } from "./OutputDataTransformer";
import StatesChart from "./StatesChart";

interface StatesChartContainerProps {
  chartInterval: string;
  toggledOutputs?: string[];
  toggledDeviceZones: string[];
  customTimeRange?: { start: Date; end: Date } | null;
  aggregate: Aggregate;
  downsampleSelection: string;
  percentile?: number;
  valueSuffix?: string;
}

export default function StatesChartContainer({
  chartInterval,
  toggledOutputs = [],
  toggledDeviceZones,
  customTimeRange,
  aggregate,
  downsampleSelection,
  percentile,
  valueSuffix,
}: StatesChartContainerProps) {
  const hiddenOutputIds = useMemo(
    () => new Set(toggledOutputs),
    [toggledOutputs],
  );

  const loadedOutputs = useQuery({
    ...outputsQuery,
    staleTime: 60000,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const outputs = useMemo(
    () => Object.values(loadedOutputs.data ?? {}),
    [loadedOutputs.data],
  );
  const visibleOutputs = useMemo(
    () =>
      itemsInOpenZones(outputs, toggledDeviceZones).filter(
        (output) =>
          output.parentOutputId == null &&
          !hiddenOutputIds.has(String(output.id)),
      ),
    [hiddenOutputIds, outputs, toggledDeviceZones],
  );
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
        valueSuffix={valueSuffix ?? transformed?.units ?? "%"}
        aggregate={aggregate}
        downsample={downsample}
      />
    </Box>
  );
}
