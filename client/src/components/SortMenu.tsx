import { ActionIcon, Menu } from "@mantine/core";
import { IconSortAscending, IconSortDescending } from "@tabler/icons-react";
import type { Sort, SortOption } from "../routes/common/sort";

interface SortMenuProps<By extends string> {
  options: SortOption<By>[];
  sort: Sort<By>;
  onChange: (sort: Sort<By>) => void;
}

/** A menu of what to sort by. Picking the current option again reverses the direction. */
export default function SortMenu<By extends string>({
  options,
  sort,
  onChange,
}: SortMenuProps<By>) {
  const isAscending = sort.direction === "asc";

  return (
    <Menu withinPortal={false} position="bottom-end">
      <Menu.Target>
        <ActionIcon size="lg" variant="light" aria-label="Sort">
          {isAscending ? (
            <IconSortAscending size={16} />
          ) : (
            <IconSortDescending size={16} />
          )}
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {options.map(({ value, label, startWith }) => {
          const isCurrent = value === sort.by;
          const reversed = isAscending ? "desc" : "asc";
          return (
            <Menu.Item
              key={value}
              onClick={() =>
                onChange({
                  by: value,
                  direction: isCurrent ? reversed : startWith,
                })
              }
            >
              {label} {isCurrent ? (isAscending ? "↑" : "↓") : null}
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );
}
