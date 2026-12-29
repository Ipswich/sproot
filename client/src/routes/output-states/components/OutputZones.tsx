import { useQuery } from "@tanstack/react-query";
import { memo } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { deviceZonesQuery } from "../../../requests/deviceZones";
import { outputsQuery } from "../../../requests/outputs";
import ChartLineList, {
  type LineHighlighter,
} from "../../common/ChartLineList";
import {
  outputStateOrderKey,
  outputZoneOrderKey,
} from "../../utility/LocalStorageKeys";
import { POWER_REFRESH_MS } from "../../output-power/powerMetrics";
import { listOutputs } from "./listOutputs";
import OutputStatus from "./OutputStatus";
import classes from "./OutputZones.module.css";
import StateCard from "./StateCard";

interface OutputZonesProps {
  hiddenOutputs: string[];
  onHiddenOutputsChange: (hiddenOutputs: string[]) => void;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  onHighlight: LineHighlighter;
}

function OutputZones({
  hiddenOutputs,
  onHiddenOutputsChange,
  closedZoneIds,
  onClosedZoneIdsChange,
  onHighlight,
}: OutputZonesProps) {
  const outputs = useQuery({
    ...outputsQuery,
    refetchInterval: POWER_REFRESH_MS,
  });
  const zones = useQuery({ ...deviceZonesQuery, refetchInterval: 60000 });

  if (outputs.isLoading || zones.isLoading) {
    return <PageLoadingOverlay />;
  }

  return (
    <>
      <RequestErrorAlert title="Unable to load outputs" error={outputs.error} />
      <ChartLineList
        lines={listOutputs(outputs.data ?? {})}
        zones={zones.data ?? []}
        zoneOrderKey={outputZoneOrderKey()}
        lineOrderKey={outputStateOrderKey}
        hidden={hiddenOutputs}
        onHiddenChange={onHiddenOutputsChange}
        closedZoneIds={closedZoneIds}
        onClosedZoneIdsChange={onClosedZoneIdsChange}
        onHighlight={onHighlight}
        renderValue={({ state }) => (
          <span className={classes["percentage"]}>
            {`${state[state.controlMode].value}%`}
          </span>
        )}
        renderStatus={(output) => <OutputStatus output={output} />}
        renderControls={(output) => <StateCard output={output} />}
      />
    </>
  );
}

export default memo(OutputZones);
