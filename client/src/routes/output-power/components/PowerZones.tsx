import { Badge, Tooltip } from "@mantine/core";
import type { OutputPowerMetric } from "@sproot/common/api/v2/QueryTypes";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { useQuery } from "@tanstack/react-query";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { deviceZonesQuery } from "../../../requests/deviceZones";
import { outputsQuery } from "../../../requests/outputs";
import ChartLineList, {
  type LineHighlighter,
} from "../../common/ChartLineList";
import {
  outputPowerOrderKey,
  outputPowerZoneOrderKey,
} from "../../utility/LocalStorageKeys";
import { listPowerLines } from "../powerLines";
import { formatPowerValue, POWER_REFRESH_MS } from "../powerMetrics";

interface PowerZonesProps {
  metric: OutputPowerMetric;
  energyTotals: Map<number, number> | undefined;
  hiddenOutputs: string[];
  onHiddenOutputsChange: (hiddenOutputs: string[]) => void;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  onHighlight: LineHighlighter;
}

export default function PowerZones({
  metric,
  energyTotals,
  hiddenOutputs,
  onHiddenOutputsChange,
  closedZoneIds,
  onClosedZoneIdsChange,
  onHighlight,
}: PowerZonesProps) {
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
        lines={listPowerLines(outputs.data ?? {}, metric)}
        zones={zones.data ?? []}
        zoneOrderKey={outputPowerZoneOrderKey()}
        lineOrderKey={outputPowerOrderKey}
        hidden={hiddenOutputs}
        onHiddenChange={onHiddenOutputsChange}
        closedZoneIds={closedZoneIds}
        onClosedZoneIdsChange={onClosedZoneIdsChange}
        onHighlight={onHighlight}
        renderValue={({ id, power }) =>
          formatPowerValue(
            metric === "energy" ? energyTotals?.get(id) : power?.[metric],
            metric,
          )
        }
        renderStatus={(output) => <PartialBadge power={output.power} />}
      />
    </>
  );
}

function PartialBadge({ power }: Pick<IOutputBase, "power">) {
  return power?.isPartial ? (
    <Tooltip label="Excludes outputs without a meter">
      <Badge variant="light" color="yellow" radius="sm" mr={4}>
        Partial
      </Badge>
    </Tooltip>
  ) : null;
}
