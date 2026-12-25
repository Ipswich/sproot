import { SENSOR_AGGREGATE_TABLES } from "@sproot/common/api/v2/QueryTypes";
import { hashKey, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  type ChartDataFetchFn,
  type ChartDataPaginationResult,
  fetchFanOutPaginatedChartData,
  type MergedChartData,
} from "../../requests/chartDataPagination";
import {
  getChartIntervalMs,
  getLastCompleteBucketEnd,
  scalePercentile,
} from "../../requests/chartDataTypes";
import {
  type Aggregate,
  getDownsampleMinutes,
  getQueryPointLimit,
  type OutputDataQueryRequest,
  resolveSelectedDownsample,
} from "../../requests/queryTypes";
import { useChartClock } from "./useChartClock";

const FAILURE_RETRY_MS = 30_000;
const NEWEST_BUCKET_RETRY_MS = 15_000;
/** How long after a bucket ends to stop waiting for it, as nothing may have been recorded. */
const NEWEST_BUCKET_WAIT_MS = 5 * 60_000;

/**
 * Whether the server may still be averaging the last bucket of the range. Resolutions it has no table of averages for
 * are read from the recorded data, so they never wait.
 */
function isAwaitingNewestBucket(
  data: MergedChartData | null | undefined,
  queryEnd: Date,
  downsample: string,
): boolean {
  const bucketEnd =
    queryEnd.getTime() + getDownsampleMinutes(downsample) * 60_000;
  if (
    !(downsample in SENSOR_AGGREGATE_TABLES) ||
    Date.now() > bucketEnd + NEWEST_BUCKET_WAIT_MS
  ) {
    return false;
  }
  return !data?.xAxis.values.some(
    (time) => new Date(time).getTime() === queryEnd.getTime(),
  );
}

interface ChartDataOptions<TRequest, TData> {
  /** Tells apart the cached data of different kinds of chart. */
  kind: string;
  chartInterval: string;
  customTimeRange?: { start: Date; end: Date } | null | undefined;
  downsampleSelection: string;
  aggregate: Aggregate;
  percentile?: number | undefined;
  /** What is requested besides the time range and the statistic. */
  extraRequest: Omit<TRequest, keyof OutputDataQueryRequest>;
  /** The sensors or outputs to load. */
  ids: number[];
  enabled: boolean;
  fetchFn: ChartDataFetchFn<TRequest & OutputDataQueryRequest, TData>;
}

/**
 * Loads a chart's data, and loads it again as new data becomes available. The previous data stays while that happens,
 * but not after a change of settings.
 */
export function useChartData<TRequest extends OutputDataQueryRequest, TData>({
  kind,
  chartInterval,
  customTimeRange,
  downsampleSelection,
  aggregate,
  percentile,
  extraRequest,
  ids,
  enabled,
  fetchFn,
}: ChartDataOptions<TRequest, TData>) {
  const rangeMs = customTimeRange
    ? customTimeRange.end.getTime() - customTimeRange.start.getTime()
    : getChartIntervalMs(chartInterval);
  const downsample = resolveSelectedDownsample(downsampleSelection, rangeMs);
  const now = useChartClock(getDownsampleMinutes(downsample) * 60_000);

  const { start, end } = useMemo(
    () =>
      customTimeRange ?? {
        start: new Date(now.getTime() - rangeMs),
        end: now,
      },
    [customTimeRange, now, rangeMs],
  );
  const lastCompleteBucket = getLastCompleteBucketEnd(now, downsample);
  const endsInPast = end < lastCompleteBucket;
  const queryEnd = endsInPast ? end : lastCompleteBucket;

  const settings = {
    chartInterval,
    customTimeRange,
    downsample,
    aggregate,
    percentile,
    extraRequest,
    ids,
  };
  const query = useQuery<ChartDataPaginationResult<TData>>({
    queryKey: [kind, settings, start.toISOString(), queryEnd.toISOString()],
    queryFn: () =>
      fetchFanOutPaginatedChartData(
        fetchFn,
        {
          ...extraRequest,
          timeRange: {
            start: start.toISOString(),
            end: queryEnd.toISOString(),
          },
          downsample,
          limit: getQueryPointLimit(
            queryEnd.getTime() - start.getTime(),
            downsample,
          ),
          aggregates: [aggregate],
          ...(percentile !== undefined && {
            percentile: scalePercentile(percentile),
          }),
        } as TRequest & OutputDataQueryRequest,
        ids,
      ),
    enabled: enabled && ids.length > 0,
    placeholderData: (previous, previousQuery) =>
      previousQuery &&
      hashKey([previousQuery.queryKey[1]]) === hashKey([settings])
        ? previous
        : undefined,
    refetchInterval: ({ state }) => {
      if (state.data?.error) {
        return FAILURE_RETRY_MS;
      }
      return state.data &&
        !endsInPast &&
        isAwaitingNewestBucket(state.data.data, queryEnd, downsample)
        ? NEWEST_BUCKET_RETRY_MS
        : false;
    },
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const data = query.data?.data ?? null;
  const failure = query.error?.message ?? query.data?.error;
  const hasData = data !== null && data.data.length > 0;

  return {
    start,
    end,
    downsample,
    data: hasData ? data : null,
    isLoading: query.isFetching && !query.data,
    /** Why nothing could be loaded. */
    error: hasData ? undefined : failure,
    /** Whether some of the data could not be loaded. */
    isPartial: hasData && failure !== undefined,
  };
}
