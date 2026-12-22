import { Accordion } from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import SortableList from "../../common/SortableList";
import { useSavedOrder } from "../../common/useSavedOrder";
import { outputStateOrderKey } from "../../utility/LocalStorageKeys";
import StateAccordionItem from "./StateAccordionItem";

interface StatesAccordionProps {
  outputs: IOutputBase[];
  deviceZoneId: number;
}

export default function StatesAccordion({
  outputs,
  deviceZoneId,
}: StatesAccordionProps) {
  const [orderedOutputs, moveOutput] = useSavedOrder(
    outputStateOrderKey(deviceZoneId),
    outputs.filter((output) => output.parentOutputId == null),
  );

  return (
    <SortableList ids={orderedOutputs.map(({ id }) => id)} onMove={moveOutput}>
      <Accordion keepMounted={false}>
        {orderedOutputs.map((output) => (
          <StateAccordionItem key={output.id} output={output} />
        ))}
      </Accordion>
    </SortableList>
  );
}
