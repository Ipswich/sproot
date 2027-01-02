import type { Aggregate, OutputDataQuery } from "@sproot/common/api/v2/Schemas";
import { isPrecomputedInterval } from "@sproot/common/history/PrecomputedInterval";
import { hashKey, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  getBucketEnd,
  getBucketStart,
  getLastCompleteBucket,
} from "../../requests/chartBuckets";
import {
  type ChartDataFetchFn,
  type ChartDataPaginationResult,
  fetchFanOutPaginatedChartData,
  type MergedChartData,
} from "../../requests/chartDataPagination";
import {
  getChartIntervalMs,
  scalePercentile,
} from "../../requests/chartDataTypes";
import { useServerTimeZone } from "../../session/useServerTimeZone";
import {
  getQueryPointLimit,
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
  timeZone: string,
): boolean {
  const bucketEnd = getBucketEnd(queryEnd, downsample, timeZone).getTime();
  if (
    !isPrecomputedInterval(downsample) ||
    Date.now() > bucketEnd + NEWEST_BUCKET_WAIT_MS
  ) {
    return false;
  }
  return !data?.xAxis.values.some(
    (time) => new Date(time).getTime() === queryEnd.getTime(),
  );
}

/** The query parameters that the charts of sensors and outputs share. */
type ChartQuery = Omit<OutputDataQuery, "metric">;

interface ChartDataOptions<TRequest, TData> {
  /** Tells apart the cached data of different kinds of chart. */
  kind: string;
  chartInterval: string;
  customTimeRange?: { start: Date; end: Date } | null | undefined;
  downsampleSelection: string;
  /** Looks for new data once in each bucket of this length, when that is less often than the data has buckets. */
  refreshEvery?: string;
  /** Ends a preset interval at the last full bucket instead of now, so that it holds only whole buckets. */
  wholeBuckets?: boolean;
  aggregate: Aggregate;
  percentile?: number | undefined;
  /** What is requested besides the time range and the statistic. */
  extraRequest: Omit<TRequest, keyof ChartQuery>;
  /** Every sensor or output that the chart could show. */
  allIds: number[];
  /** The ones it shows. */
  ids: number[];
  enabled: boolean;
  fetchFn: ChartDataFetchFn<TRequest & ChartQuery, TData>;
}

/** The length of a chart's time range. */
export function getRangeMs({
  chartInterval,
  customTimeRange,
}: Pick<
  ChartDataOptions<unknown, unknown>,
  "chartInterval" | "customTimeRange"
>): number {
  return customTimeRange
    ? customTimeRange.end.getTime() - customTimeRange.start.getTime()
    : getChartIntervalMs(chartInterval);
}

/**
 * Loads a chart's data, and loads it again as new data becomes available. The previous data stays while that happens,
 * but not after a change of settings. What was shown before keeps being loaded, so it can be shown again at once.
 */
export function useChartData<TRequest extends ChartQuery, TData>({
  kind,
  chartInterval,
  customTimeRange,
  downsampleSelection,
  refreshEvery,
  wholeBuckets = false,
  aggregate,
  percentile,
  extraRequest,
  allIds,
  ids,
  enabled,
  fetchFn,
}: ChartDataOptions<TRequest, TData>) {
  const timeZone = useServerTimeZone();
  const rangeMs = getRangeMs({ chartInterval, customTimeRange });
  const downsample = resolveSelectedDownsample(downsampleSelection, rangeMs);
  const now = useChartClock(refreshEvery ?? downsample, timeZone);

  const presetEndMs = wholeBuckets
    ? getBucketStart(now, downsample, timeZone).getTime()
    : now.getTime();
  const endMs = customTimeRange ? customTimeRange.end.getTime() : presetEndMs;
  const startMs = endMs - rangeMs;
  const start = useMemo(() => new Date(startMs), [startMs]);
  const end = useMemo(() => new Date(endMs), [endMs]);
  const lastCompleteBucket = getLastCompleteBucket(now, downsample, timeZone);
  const endsInPast = end < lastCompleteBucket;
  const queryEnd = endsInPast ? end : lastCompleteBucket;

  const [everShownIds, setEverShownIds] = useState(ids);
  const newIds = ids.filter((id) => !everShownIds.includes(id));
  if (newIds.length > 0) {
    setEverShownIds([...everShownIds, ...newIds]);
  }
  const loadedIds = allIds.filter(
    (id) => everShownIds.includes(id) || newIds.includes(id),
  );

  const settings = {
    chartInterval,
    customTimeRange,
    downsample,
    aggregate,
    percentile,
    extraRequest,
  };
  // The rule does not look inside `settings`, and `kind` stands for `fetchFn`.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const query = useQuery<ChartDataPaginationResult<TData>>({
    queryKey: [
      kind,
      settings,
      loadedIds,
      start.toISOString(),
      queryEnd.toISOString(),
    ],
    queryFn: () =>
      fetchFanOutPaginatedChartData(
        fetchFn,
        {
          ...extraRequest,
          "timeRange.start": start.toISOString(),
          "timeRange.end": queryEnd.toISOString(),
          downsample,
          limit: getQueryPointLimit(
            queryEnd.getTime() - start.getTime(),
            downsample,
          ),
          aggregates: [aggregate],
          ...(percentile !== undefined && {
            percentile: scalePercentile(percentile),
          }),
        } as TRequest & ChartQuery,
        loadedIds,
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
        isAwaitingNewestBucket(state.data.data, queryEnd, downsample, timeZone)
        ? NEWEST_BUCKET_RETRY_MS
        : false;
    },
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  const loaded = query.data?.data;
  const data = useMemo(
    () =>
      loaded
        ? {
            ...loaded,
            data: loaded.data.filter((entry) =>
              ids.includes(Number((entry as { id: number | string }).id)),
            ),
          }
        : null,
    [ids, loaded],
  );
  const failure = query.error?.message ?? query.data?.error;
  const hasData = data !== null && data.data.length > 0;

  return {
    start,
    end,
    downsample,
    timeZone,
    data: hasData ? data : null,
    isLoading:
      query.isFetching &&
      (!query.data || (query.isPlaceholderData && !hasData)),
    /** Why nothing could be loaded. */
    error: hasData || ids.length === 0 ? undefined : failure,
    /** Whether some of the data could not be loaded. */
    isPartial: hasData && failure !== undefined,
  };
}
