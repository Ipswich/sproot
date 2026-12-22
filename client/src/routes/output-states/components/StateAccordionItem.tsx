import { Accordion, Badge, Group } from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { IconGripVertical } from "@tabler/icons-react";
import { useSortableItem } from "../../common/useSortableItem";
import StateCard from "./StateCard";

export default function StateAccordionItem({
  output,
}: {
  output: IOutputBase;
}) {
  const { itemProps, handleProps } = useSortableItem(output.id);

  return (
    <div {...itemProps}>
      <Accordion.Item id={String(output.id)} value={`item-${output.id}`}>
        <Accordion.Control>
          <Group>
            <div {...handleProps}>
              <IconGripVertical color="lightgray" />
            </div>
            <Badge size="xl" radius="sm" color={output.color}>
              {output.name}
            </Badge>
          </Group>
        </Accordion.Control>
        <Accordion.Panel>
          <StateCard output={output} />
        </Accordion.Panel>
      </Accordion.Item>
    </div>
  );
}
