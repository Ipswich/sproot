import { useQuery } from "@tanstack/react-query";
import { Box, Text } from "@mantine/core";
import { useMemo } from "react";
import {
  fetchSensorDataAsync,
  getSensorsAsync,
} from "../../../requests/sensors";
import type { Aggregate } from "../../../requests/queryTypes";
import {
  buildChartTimeline,
  convertTemperatureSeries,
  mergeDataIntoTimeline,
} from "../../../requests/chartDataTypes";
import { itemsInOpenZones } from "../../common/groupByDeviceZone";
import { useChartData } from "../../common/useChartData";
import { ReadingsChartTransformer } from "./ReadingsChartTransformer";
import ReadingsChart from "./ReadingsChart";
import { isUnitlessAggregate } from "../../../requests/queryTypes";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType } from "@sproot/common/sensors/ReadingType";

interface ReadingsChartContainerProps {
  readingType: string;
  chartInterval: string;
  toggledSensors: string[];
  toggledDeviceZones: string[];
  useAlternateUnits: boolean;
  customTimeRange?: { start: Date; end: Date } | null;
  aggregate: Aggregate;
  downsampleSelection: string;
  percentile?: number;
  showReferenceLines: boolean;
  onToggleReferenceLines?: (value: boolean) => void;
}

export default function ReadingsChartContainer({
  readingType,
  chartInterval,
  toggledSensors,
  toggledDeviceZones,
  useAlternateUnits,
  customTimeRange,
  aggregate,
  downsampleSelection,
  percentile,
  showReferenceLines,
  onToggleReferenceLines,
}: ReadingsChartContainerProps) {
  const hiddenSensorKeys = useMemo(
    () => new Set(toggledSensors),
    [toggledSensors],
  );

  const sensorsQuery = useQuery({
    queryKey: ["sensors", readingType],
    queryFn: async () => {
      const allSensors = await getSensorsAsync();
      return Object.values(allSensors).filter((sensor: ISensorBase) =>
        Object.keys(sensor.units ?? {}).includes(readingType),
      );
    },
    staleTime: 60000,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const sensors = useMemo(() => sensorsQuery.data ?? [], [sensorsQuery.data]);
  const visibleSensors = useMemo(
    () =>
      itemsInOpenZones(sensors, toggledDeviceZones).filter(
        (sensor) =>
          !hiddenSensorKeys.has(String(sensor.id)) &&
          !hiddenSensorKeys.has(sensor.name),
      ),
    [hiddenSensorKeys, sensors, toggledDeviceZones],
  );
  const ids = useMemo(
    () => visibleSensors.map((sensor) => sensor.id),
    [visibleSensors],
  );

  const { start, end, downsample, data, isLoading, error, isPartial } =
    useChartData({
      kind: "sensorData",
      chartInterval,
      customTimeRange,
      downsampleSelection,
      aggregate,
      percentile,
      extraRequest: { readingTypes: [readingType] },
      ids,
      enabled: sensorsQuery.isSuccess,
      fetchFn: fetchSensorDataAsync,
    });

  const transformed = useMemo(
    () =>
      data
        ? ReadingsChartTransformer.transform(data, visibleSensors, aggregate)
        : null,
    [aggregate, data, visibleSensors],
  );

  const displayDataSeries = useMemo(() => {
    if (!transformed) {
      return [];
    }

    const mergedDataSeries = mergeDataIntoTimeline(
      buildChartTimeline(start, end, downsample),
      transformed.dataSeries,
    );

    if (
      readingType !== ReadingType.temperature ||
      isUnitlessAggregate(aggregate)
    ) {
      return mergedDataSeries;
    }

    return convertTemperatureSeries(mergedDataSeries, useAlternateUnits);
  }, [
    aggregate,
    downsample,
    end,
    readingType,
    start,
    transformed,
    useAlternateUnits,
  ]);

  const hasVisibleValues = displayDataSeries.some((dataPoint) =>
    Object.keys(dataPoint).some(
      (key) =>
        key !== "name" && key !== "units" && dataPoint[key] !== undefined,
    ),
  );

  const isInitialLoading = sensorsQuery.isLoading || isLoading;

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
      <ReadingsChart
        dataSeries={displayDataSeries}
        chartSeries={transformed?.chartSeries ?? []}
        readingType={readingType}
        chartRendering={isInitialLoading}
        showEmptyState={!isInitialLoading && !hasVisibleValues}
        allSensorsHidden={
          !isInitialLoading &&
          !hasVisibleValues &&
          sensors.length > 0 &&
          visibleSensors.length === 0
        }
        showReferenceLines={showReferenceLines}
        {...(onToggleReferenceLines ? { onToggleReferenceLines } : {})}
        downsample={downsample}
        aggregate={aggregate}
        {...(displayDataSeries[0]?.units
          ? { units: displayDataSeries[0].units as string }
          : {})}
      />
    </Box>
  );
}
