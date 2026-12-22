import { useQuery } from "@tanstack/react-query";
import { memo } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { deviceZonesQuery } from "../../../requests/deviceZones";
import { outputsQuery } from "../../../requests/outputs";
import DeviceZoneAccordion from "../../common/DeviceZoneAccordion";
import { outputZoneOrderKey } from "../../utility/LocalStorageKeys";
import StatesAccordion from "./StatesAccordion";

interface OutputZonesProps {
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
}

function OutputZones({
  closedZoneIds,
  onClosedZoneIdsChange,
}: OutputZonesProps) {
  const outputs = useQuery({ ...outputsQuery, refetchInterval: 60000 });
  const zones = useQuery({ ...deviceZonesQuery, refetchInterval: 60000 });

  if (outputs.isLoading || zones.isLoading) {
    return <PageLoadingOverlay />;
  }

  return (
    <>
      <RequestErrorAlert title="Unable to load outputs" error={outputs.error} />
      <DeviceZoneAccordion
        items={Object.values(outputs.data ?? {})}
        zones={zones.data ?? []}
        orderKey={outputZoneOrderKey()}
        closedZoneIds={closedZoneIds}
        onClosedZoneIdsChange={onClosedZoneIdsChange}
        keepMounted={false}
      >
        {(zone) => (
          <StatesAccordion outputs={zone.items} deviceZoneId={zone.id} />
        )}
      </DeviceZoneAccordion>
    </>
  );
}

export default memo(OutputZones);
