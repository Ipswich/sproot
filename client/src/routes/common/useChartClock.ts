import { useEffect, useState } from "react";

const CHECK_INTERVAL_MS = 15_000;
/** The server waits this long after a bucket ends before it averages it. */
const BUCKET_READY_DELAY_MS = 60_000;

/** The time a chart is drawn for, which moves on once a new bucket of this length can be ready. */
export function useChartClock(bucketMs: number): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const lastReadyBucket = (time: Date) =>
      Math.floor((time.getTime() - BUCKET_READY_DELAY_MS) / bucketMs);
    const update = () =>
      setNow((shown) => {
        const current = new Date();
        return lastReadyBucket(current) === lastReadyBucket(shown)
          ? shown
          : current;
      });

    update();
    const timer = setInterval(update, CHECK_INTERVAL_MS);
    // Browsers pause timers while a page is in the background or the device sleeps.
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [bucketMs]);

  return now;
}
