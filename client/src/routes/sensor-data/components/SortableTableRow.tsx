import { Table, Flex, Switch } from "@mantine/core";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { convertCelsiusToFahrenheit } from "@sproot/common/utility/DisplayFormats";
import { IconGripVertical } from "@tabler/icons-react";
import { useSortableItem } from "../../common/useSortableItem";

interface SortableTableRowProps {
  sensor: ISensorBase;
  readingType: ReadingType;
  useAlternateUnits: boolean;
  isHidden: boolean;
  onToggle: () => void;
}

export default function SortableTableRow({
  sensor,
  readingType,
  useAlternateUnits,
  isHidden,
  onToggle,
}: SortableTableRowProps) {
  const { itemProps, handleProps } = useSortableItem(sensor.id);
  const reading = sensor.lastReading[readingType];
  const hasReading = reading != null;

  return (
    <Table.Tr {...itemProps}>
      <Table.Td
        {...handleProps}
        style={{ textAlign: "center", verticalAlign: "middle" }}
      >
        <IconGripVertical color={"lightgray"} />
      </Table.Td>
      <Table.Td style={{ verticalAlign: "middle", textAlign: "center" }}>
        <Flex justify="center" align="center">
          <Switch
            aria-label={`Show ${sensor.name}`}
            checked={!isHidden}
            color={sensor.color}
            withThumbIndicator={false}
            onChange={onToggle}
          />
        </Flex>
      </Table.Td>
      <Table.Td
        style={{
          whiteSpace: "normal",
          overflowWrap: "break-word",
          wordBreak: "normal",
          paddingRight: 8,
          textAlign: "center",
          verticalAlign: "middle",
        }}
      >
        {sensor.name}
      </Table.Td>
      <Table.Td
        style={{
          whiteSpace: "nowrap",
          textAlign: "center",
          verticalAlign: "middle",
        }}
      >
        {hasReading
          ? useAlternateUnits && readingType == ReadingType.temperature
            ? `${convertCelsiusToFahrenheit(reading)} °F`
            : `${reading} ${sensor.units[readingType]}`
          : "—"}
      </Table.Td>
    </Table.Tr>
  );
}
