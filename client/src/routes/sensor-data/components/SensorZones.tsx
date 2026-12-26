import { Center } from "@mantine/core";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { convertCelsiusToFahrenheit } from "@sproot/common/utility/DisplayFormats";
import { useQuery } from "@tanstack/react-query";
import { memo } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { deviceZonesQuery } from "../../../requests/deviceZones";
import { sensorsQuery } from "../../../requests/sensors";
import ChartLineList, {
  type LineHighlighter,
} from "../../common/ChartLineList";
import {
  sensorAccordionOrderKey,
  sensorDataOrderKey,
} from "../../utility/LocalStorageKeys";

interface SensorZonesProps {
  readingType: ReadingType;
  hiddenSensors: string[];
  onHiddenSensorsChange: (hiddenSensors: string[]) => void;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  onHighlight: LineHighlighter;
  useAlternateUnits: boolean;
}

function SensorZones({
  readingType,
  hiddenSensors,
  onHiddenSensorsChange,
  closedZoneIds,
  onClosedZoneIdsChange,
  onHighlight,
  useAlternateUnits,
}: SensorZonesProps) {
  const sensors = useQuery({ ...sensorsQuery, refetchInterval: 60000 });
  const zones = useQuery({ ...deviceZonesQuery, refetchInterval: 60000 });
  const updatedAt = new Date(sensors.dataUpdatedAt);

  return (
    <>
      <RequestErrorAlert title="Unable to load sensors" error={sensors.error} />
      {sensors.isLoading || zones.isLoading ? (
        <PageLoadingOverlay />
      ) : (
        <ChartLineList
          lines={Object.values(sensors.data ?? {}).filter(
            ({ units }) => readingType in (units ?? {}),
          )}
          zones={zones.data ?? []}
          zoneOrderKey={sensorAccordionOrderKey(readingType)}
          lineOrderKey={(zoneId) => sensorDataOrderKey(readingType, zoneId)}
          hidden={hiddenSensors}
          onHiddenChange={onHiddenSensorsChange}
          closedZoneIds={closedZoneIds}
          onClosedZoneIdsChange={onClosedZoneIdsChange}
          onHighlight={onHighlight}
          renderValue={(sensor) =>
            describeReading(sensor, readingType, useAlternateUnits)
          }
        />
      )}
      {sensors.data ? (
        <Center>
          <h5>
            Last Updated:{" "}
            {`${updatedAt.toLocaleDateString([], { day: "2-digit", month: "numeric" })} ${updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
          </h5>
        </Center>
      ) : null}
    </>
  );
}

function describeReading(
  { lastReading, units }: ISensorBase,
  readingType: ReadingType,
  useAlternateUnits: boolean,
): string {
  const reading = lastReading[readingType];
  if (reading == null) {
    return "—";
  }
  return useAlternateUnits && readingType === ReadingType.temperature
    ? `${convertCelsiusToFahrenheit(reading)} °F`
    : `${reading} ${units[readingType]}`;
}

export default memo(SensorZones);
