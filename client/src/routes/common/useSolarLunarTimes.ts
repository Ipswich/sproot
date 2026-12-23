import * as SunCalc from "suncalc";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type {
  DynamicTimePoint,
  EventTimes,
} from "@sproot/common/automation/TimeConditionTimePoints";
import {
  DYNAMIC_TIME_POINT_VALUES,
  toAstronomicalReferenceDate,
  toSecondsOfDay,
} from "@sproot/common/automation/TimeConditionTimePoints";
import { applicationSettingsQuery } from "../../requests/system";

export type SolarLunarTimesMap = Record<DynamicTimePoint, Date | null>;

/** When each solar and lunar event is today, or null when the location is not set. */
export function useSolarLunarTimes(): SolarLunarTimesMap | null {
  const { data: settings } = useQuery(applicationSettingsQuery);
  const latitude = settings?.["system.latitude"];
  const longitude = settings?.["system.longitude"];

  return useMemo(() => {
    if (
      typeof latitude !== "string" ||
      typeof longitude !== "string" ||
      latitude.trim() === "" ||
      longitude.trim() === ""
    ) {
      return null;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }

    const today = toAstronomicalReferenceDate(new Date());

    const result: SolarLunarTimesMap = {} as SolarLunarTimesMap;

    for (const point of DYNAMIC_TIME_POINT_VALUES) {
      if (point === "moonrise" || point === "moonset") {
        const moonTimes = SunCalc.getMoonTimes(today, lat, lng);

        if (moonTimes.alwaysUp || moonTimes.alwaysDown) {
          result[point] = null;
          continue;
        }

        result[point] =
          point === "moonrise"
            ? (moonTimes.rise ?? null)
            : (moonTimes.set ?? null);
      } else {
        const solarTimes = SunCalc.getTimes(today, lat, lng);
        result[point] =
          (solarTimes as Record<string, Date | null>)[point] ?? null;
      }
    }

    return result;
  }, [latitude, longitude]);
}

/** When each solar and lunar event is today, as curves take it, or null when the location is not set. */
export function useEventTimes(): EventTimes | null {
  const times = useSolarLunarTimes();
  return useMemo(
    () =>
      times &&
      Object.fromEntries(
        Object.entries(times).map(([event, date]) => [
          event,
          date && toSecondsOfDay(date),
        ]),
      ),
    [times],
  );
}
