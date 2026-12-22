import { Box, Flex, Paper } from "@mantine/core";
import ChartQueryControls from "../common/ChartQueryControls";
import { useChartQuerySettings } from "../common/useChartQuerySettings";
import { useStoredNames } from "../common/useStoredValue";
import { outputStateToggledZonesKey } from "../utility/LocalStorageKeys";
import OutputZones from "./components/OutputZones";
import StatesChartContainer from "./components/StatesChartContainer";

export default function OutputStates() {
  const [closedZoneIds, setClosedZoneIds] = useStoredNames(
    outputStateToggledZonesKey(),
  );
  const { controlProps, ...chartSettings } =
    useChartQuerySettings("outputChart");
  const valueSuffix = chartSettings.aggregate === "count" ? "" : "%";

  return (
    <Box pos="relative">
      <Paper shadow="sm" px="md" py="xs" radius="md" withBorder>
        <Flex my={-12}>
          <h2>History</h2>
          <h5>{valueSuffix}</h5>
        </Flex>
        <StatesChartContainer
          {...chartSettings}
          toggledDeviceZones={closedZoneIds}
          valueSuffix={valueSuffix}
        />
        <ChartQueryControls {...controlProps} />
        <OutputZones
          closedZoneIds={closedZoneIds}
          onClosedZoneIdsChange={setClosedZoneIds}
        />
      </Paper>
    </Box>
  );
}
