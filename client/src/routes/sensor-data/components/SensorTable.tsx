import { Table } from "@mantine/core";
import type { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import type { ReadingType } from "@sproot/common/sensors/ReadingType";
import { IconEyeOff } from "@tabler/icons-react";
import { startTransition } from "react";
import SortableList from "../../common/SortableList";
import { useSavedOrder } from "../../common/useSavedOrder";
import { sensorDataOrderKey } from "../../utility/LocalStorageKeys";
import SortableTableRow from "./SortableTableRow";

interface SensorTableProps {
  readingType: ReadingType;
  deviceZoneId: number;
  sensors: ISensorBase[];
  hiddenSensors: string[];
  onHiddenSensorsChange: (hiddenSensors: string[]) => void;
  useAlternateUnits: boolean;
}

export default function SensorTable({
  readingType,
  deviceZoneId,
  sensors,
  hiddenSensors,
  onHiddenSensorsChange,
  useAlternateUnits,
}: SensorTableProps) {
  const [orderedSensors, moveSensor] = useSavedOrder(
    sensorDataOrderKey(readingType, deviceZoneId),
    sensors,
  );

  return (
    <SortableList ids={orderedSensors.map(({ id }) => id)} onMove={moveSensor}>
      <Table
        highlightOnHover
        style={{
          marginLeft: "auto",
          marginRight: "auto",
          tableLayout: "auto",
          width: "100%",
        }}
      >
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={36} style={{ textAlign: "center" }} />
            <Table.Th w={56} style={{ textAlign: "center" }}>
              <IconEyeOff />
            </Table.Th>
            <Table.Th style={{ whiteSpace: "normal", textAlign: "center" }}>
              Sensor
            </Table.Th>
            <Table.Th
              w={116}
              style={{ textAlign: "center", whiteSpace: "nowrap" }}
            >
              {readingType.charAt(0).toUpperCase() + readingType.slice(1)}
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {orderedSensors.map((sensor) => {
            const isHidden = hiddenSensors.includes(sensor.name);
            return (
              <SortableTableRow
                key={sensor.id}
                sensor={sensor}
                readingType={readingType}
                useAlternateUnits={useAlternateUnits}
                isHidden={isHidden}
                onToggle={() =>
                  startTransition(() =>
                    onHiddenSensorsChange(
                      isHidden
                        ? hiddenSensors.filter((name) => name !== sensor.name)
                        : [...hiddenSensors, sensor.name],
                    ),
                  )
                }
              />
            );
          })}
        </Table.Tbody>
      </Table>
    </SortableList>
  );
}
