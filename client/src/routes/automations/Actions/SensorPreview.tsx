import { Stack, Text } from "@mantine/core";
import type { SensorCurve } from "@sproot/common/automation/OutputCurve";
import type { OutputRange } from "@sproot/common/automation/OutputRange";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { useMemo } from "react";
import LevelChart from "./LevelChart";
import { describeValue } from "./outputLevelForm";
import {
  describeReading,
  previewSensorCurve,
  recentReading,
  sensorLevel,
  toShownReading,
} from "./sensorLevelForm";

interface SensorPreviewProps {
  curve: SensorCurve;
  sensor: ISensorBase | undefined;
  range: OutputRange | null;
  isVaried: boolean;
  isPwm: boolean;
}

/** The level of a sensor curve at each reading, with the current reading and level. */
export default function SensorPreview({
  curve,
  sensor,
  range,
  isVaried,
  isPwm,
}: SensorPreviewProps) {
  const { readingType, fallbackLevel } = curve;
  const data = useMemo(
    () => previewSensorCurve(curve, { isPwm, range }),
    [curve, isPwm, range],
  );
  const start = data[0]!.reading;
  const end = data.at(-1)!.reading;
  const first = toShownReading(curve.points[0]!.reading, readingType);
  const last = toShownReading(curve.points.at(-1)!.reading, readingType);
  const reading = recentReading(sensor, readingType);
  const shownReading =
    reading == null ? null : toShownReading(reading, readingType);

  return (
    <Stack gap={4}>
      <LevelChart
        data={data}
        axis={{
          dataKey: "reading",
          domain: [start, end],
          ticks: [0, 0.25, 0.5, 0.75, 1].map(
            (part) => first + (last - first) * part,
          ),
          describe: (place) => describeReading(place, readingType),
          describeTick: (place) => String(Number(place.toFixed(1))),
          now:
            shownReading == null
              ? null
              : Math.min(end, Math.max(start, shownReading)),
        }}
        isPwm={isPwm}
        curveLabel="Curve"
        nowLabel={
          reading == null || shownReading == null
            ? `No recent reading: ${describeValue(fallbackLevel, isPwm)}`
            : `Now, at ${describeReading(shownReading, readingType)}: ${describeValue(sensorLevel(curve, reading, range), isPwm)}`
        }
      />
      <Text size="xs" c="dimmed">
        Shows the level at each reading. Beyond the first and last point the
        level stays the same.
        {isVaried ? " The random changes are not shown." : null}
      </Text>
    </Stack>
  );
}
