import { startTransition } from "react";
import { Box, Button, Flex, Group, Paper, Switch } from "@mantine/core";
import { ReadingType, Units } from "@sproot/common/sensors/ReadingType";
import { useLoaderData } from "react-router-dom";
import SensorZones from "./components/SensorZones";
import ChartQueryControls from "../common/ChartQueryControls";
import { useChartQuerySettings } from "../common/useChartQuerySettings";
import { useStoredNames, useStoredValue } from "../common/useStoredValue";
import ReadingsChartContainer from "./components/ReadingsChartContainer";
import {
  sensorsToggledKey,
  sensorToggledDeviceZonesKey,
} from "../utility/LocalStorageKeys";

export default function SensorData() {
  const readingTypeString = useLoaderData() as string;

  const { controlProps, ...chartSettings } =
    useChartQuerySettings("sensorChart");
  const [useAlternateUnits, setUseAlternateUnits] = useStoredValue(
    `${readingTypeString}-useAlternateUnits`,
    (stored) => stored === "true",
  );
  const [showReferenceLines, setShowReferenceLines] = useStoredValue(
    `${readingTypeString}-showReferenceLines`,
    (stored) => stored !== "false",
  );
  const [hiddenSensors, setHiddenSensors] = useStoredNames(
    sensorsToggledKey(readingTypeString),
  );
  const [closedZoneIds, setClosedZoneIds] = useStoredNames(
    sensorToggledDeviceZonesKey(readingTypeString),
  );

  return (
    <Box pos="relative">
      <Paper shadow="sm" px="md" py="xs" radius="md" withBorder>
        <Group justify="space-between" align="center">
          <Flex my={-12}>
            <h2>
              {readingTypeString.charAt(0).toUpperCase() +
                readingTypeString.slice(1)}
            </h2>
            <h5>
              {useAlternateUnits && readingTypeString == "temperature"
                ? "°F"
                : Units[readingTypeString as ReadingType]}
            </h5>
          </Flex>

          <Flex justify="right" gap="xs" align="center">
            {readingTypeString == ReadingType.temperature ? (
              <Switch
                size="md"
                offLabel={Units[readingTypeString as ReadingType]}
                onLabel="°F"
                withThumbIndicator={false}
                checked={useAlternateUnits}
                aria-label="Use Fahrenheit"
                onChange={(event) =>
                  setUseAlternateUnits(event.currentTarget.checked)
                }
              />
            ) : null}
            <Button
              size="compact-xs"
              variant={"light"}
              w="110px"
              onClick={() =>
                startTransition(() =>
                  setShowReferenceLines(!showReferenceLines),
                )
              }
            >
              {showReferenceLines ? "Hide Stat Lines" : "Show Stat Lines"}
            </Button>
          </Flex>
        </Group>
        <ReadingsChartContainer
          {...chartSettings}
          readingType={readingTypeString}
          toggledSensors={hiddenSensors}
          toggledDeviceZones={closedZoneIds}
          useAlternateUnits={useAlternateUnits}
          showReferenceLines={showReferenceLines}
          onToggleReferenceLines={(value) =>
            startTransition(() => setShowReferenceLines(value))
          }
        />
        <ChartQueryControls {...controlProps} />
        <SensorZones
          readingType={readingTypeString as ReadingType}
          hiddenSensors={hiddenSensors}
          onHiddenSensorsChange={setHiddenSensors}
          closedZoneIds={closedZoneIds}
          onClosedZoneIdsChange={setClosedZoneIds}
          useAlternateUnits={useAlternateUnits}
        />
      </Paper>
    </Box>
  );
}
