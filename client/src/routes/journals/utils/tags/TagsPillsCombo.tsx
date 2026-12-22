import { useState } from "react";
import {
  PillsInput,
  Pill,
  Combobox,
  Group,
  useCombobox,
  CheckIcon,
  Badge,
  ActionIcon,
} from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import type { JournalTag } from "../../../../requests/journals";
import { readableTextColor } from "../readableTextColor";

type Props = {
  allTags: JournalTag[];
  /** The IDs of the selected tags. */
  value: number[];
  onChange: (ids: number[]) => void;
  placeholder?: string;
};

export default function TagsPillsCombo({
  allTags,
  value,
  onChange,
  placeholder = "Filter",
}: Props) {
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
    onDropdownOpen: () => combobox.updateSelectedOptionIndex("active"),
  });

  const [search, setSearch] = useState("");

  const optionsRaw = allTags.map((t) => ({
    value: t.id,
    label: t.name,
    color: t.color ?? "gray",
  }));

  const handleValueSelect = (val: number) =>
    onChange(
      value.includes(val) ? value.filter((v) => v !== val) : [...value, val],
    );

  const handleValueRemove = (val: number) =>
    onChange(value.filter((v) => v !== val));

  const values = value.map((item) => {
    const opt = optionsRaw.find((o) => o.value === item);
    const label = opt?.label ?? "Unknown";
    const color = opt?.color ?? "gray";
    const fg = readableTextColor(color);
    return (
      <Badge
        key={item}
        variant="filled"
        color={color}
        radius="sm"
        rightSection={
          <ActionIcon
            aria-label={`Remove ${label}`}
            onClick={() => handleValueRemove(item)}
            size="xs"
            variant="transparent"
          >
            <IconX size={10} color={fg} />
          </ActionIcon>
        }
        styles={{ root: { paddingRight: 6 } }}
      >
        {label}
      </Badge>
    );
  });

  const options = optionsRaw
    .filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()))
    .map((o) => (
      <Combobox.Option
        value={String(o.value)}
        key={o.value}
        active={value.includes(o.value)}
      >
        <Group gap="sm">
          {value.includes(o.value) ? <CheckIcon size={12} /> : null}
          <Badge variant="filled" color={o.color} radius="sm">
            {o.label}
          </Badge>
        </Group>
      </Combobox.Option>
    ));

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(id) => handleValueSelect(Number(id))}
      withinPortal={false}
      position="bottom-start"
      middlewares={{ flip: true, shift: true }}
    >
      <Combobox.DropdownTarget>
        <PillsInput onClick={() => combobox.openDropdown()} w="100%">
          <Pill.Group>
            {values}

            <Combobox.EventsTarget>
              <PillsInput.Field
                autoComplete="off"
                onFocus={() => combobox.openDropdown()}
                onBlur={() => combobox.closeDropdown()}
                value={search}
                placeholder={placeholder}
                onChange={(event) => {
                  combobox.updateSelectedOptionIndex();
                  setSearch(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Backspace" &&
                    search.length === 0 &&
                    value.length > 0
                  ) {
                    event.preventDefault();
                    const last = value[value.length - 1];
                    if (last !== undefined) handleValueRemove(last);
                  }
                }}
              />
            </Combobox.EventsTarget>
          </Pill.Group>
        </PillsInput>
      </Combobox.DropdownTarget>

      <Combobox.Dropdown>
        <Combobox.Options>
          {options.length > 0 ? (
            options
          ) : (
            <Combobox.Empty>Nothing found...</Combobox.Empty>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
