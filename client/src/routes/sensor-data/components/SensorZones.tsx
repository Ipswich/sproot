import { Center } from "@mantine/core";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";
import { useQuery } from "@tanstack/react-query";
import { memo } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { deviceZonesQuery } from "../../../requests/deviceZones";
import { sensorsQuery } from "../../../requests/sensors";
import DeviceZoneAccordion from "../../common/DeviceZoneAccordion";
import { sensorAccordionOrderKey } from "../../utility/LocalStorageKeys";
import SensorTable from "./SensorTable";

interface SensorZonesProps {
  readingType: ReadingType;
  hiddenSensors: string[];
  onHiddenSensorsChange: (hiddenSensors: string[]) => void;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  useAlternateUnits: boolean;
}

function SensorZones({
  readingType,
  hiddenSensors,
  onHiddenSensorsChange,
  closedZoneIds,
  onClosedZoneIdsChange,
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
        <DeviceZoneAccordion
          items={Object.values(sensors.data ?? {}).filter(
            ({ units }) => readingType in (units ?? {}),
          )}
          zones={zones.data ?? []}
          orderKey={sensorAccordionOrderKey(readingType)}
          closedZoneIds={closedZoneIds}
          onClosedZoneIdsChange={onClosedZoneIdsChange}
        >
          {(zone) => (
            <SensorTable
              readingType={readingType}
              deviceZoneId={zone.id}
              sensors={zone.items}
              hiddenSensors={hiddenSensors}
              onHiddenSensorsChange={onHiddenSensorsChange}
              useAlternateUnits={useAlternateUnits}
            />
          )}
        </DeviceZoneAccordion>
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

export default memo(SensorZones);
