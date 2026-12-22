import { Accordion } from "@mantine/core";
import type { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";
import { IconGripVertical } from "@tabler/icons-react";
import { Fragment, type ReactNode, startTransition } from "react";
import { type DeviceZoneGroup, groupByDeviceZone } from "./groupByDeviceZone";
import SortableList from "./SortableList";
import { useSortableItem } from "./useSortableItem";
import { useSavedOrder } from "./useSavedOrder";

interface DeviceZoneAccordionProps<T> {
  items: T[];
  zones: SDBDeviceZone[];
  /** The local storage key of the order of the zones. */
  orderKey: string;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  keepMounted?: boolean;
  children: (group: DeviceZoneGroup<T>) => ReactNode;
}

/** Shows items by zone, in an order the user can change. A single zone is shown without its header. */
export default function DeviceZoneAccordion<
  T extends { deviceZoneId: number | null },
>({
  items,
  zones,
  orderKey,
  closedZoneIds,
  onClosedZoneIdsChange,
  keepMounted = true,
  children,
}: DeviceZoneAccordionProps<T>) {
  const [groups, moveGroup] = useSavedOrder(
    orderKey,
    groupByDeviceZone(items, zones),
  );
  const shownGroups = groups.filter((group) => group.items.length > 0);

  if (shownGroups.length === 1) {
    return <Fragment>{children(shownGroups[0]!)}</Fragment>;
  }

  const groupIds = groups.map(({ id }) => String(id));
  return (
    <SortableList ids={shownGroups.map(({ id }) => id)} onMove={moveGroup}>
      <Accordion
        multiple
        radius="md"
        keepMounted={keepMounted}
        value={groupIds.filter((id) => !closedZoneIds.includes(id))}
        onChange={(openIds) =>
          startTransition(() =>
            onClosedZoneIdsChange(
              groupIds.filter((id) => !openIds.includes(id)),
            ),
          )
        }
      >
        {shownGroups.map((group) => (
          <DeviceZoneItem key={group.id} id={group.id} name={group.name}>
            {children(group)}
          </DeviceZoneItem>
        ))}
      </Accordion>
    </SortableList>
  );
}

function DeviceZoneItem({
  id,
  name,
  children,
}: {
  id: number;
  name: string;
  children: ReactNode;
}) {
  const { itemProps, handleProps } = useSortableItem(id);
  return (
    <Accordion.Item {...itemProps} value={String(id)}>
      <Accordion.Control
        icon={
          <span {...handleProps}>
            <IconGripVertical color="lightgray" />
          </span>
        }
      >
        {name}
      </Accordion.Control>
      <Accordion.Panel>{children}</Accordion.Panel>
    </Accordion.Item>
  );
}
