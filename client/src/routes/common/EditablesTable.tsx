import { ActionIcon, Center, Table, Text } from "@mantine/core";
import { IconEdit } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { type NamedItem, type NamedItemSort, sortNamedItems } from "./sort";

interface EditablesTableProps<T extends NamedItem> {
  editables: T[];
  sort: NamedItemSort;
  /** Leave out to hide the edit column. */
  onEditClick?: ((item: T) => void) | undefined;
  /** Shown in a column of its own before the name. */
  renderLeft?: (item: T) => ReactNode;
}

export default function EditablesTable<T extends NamedItem>({
  editables,
  sort,
  onEditClick,
  renderLeft,
}: EditablesTableProps<T>) {
  return (
    <Table highlightOnHover style={{ tableLayout: "auto" }}>
      <Table.Thead>
        <Table.Tr>
          {renderLeft ? <Table.Th w="20%" miw={56} ta="center" /> : null}
          <Table.Th w="100%" ta="center">
            Name
          </Table.Th>
          {onEditClick ? (
            <Table.Th w="10%" miw={52} ta="center">
              Edit
            </Table.Th>
          ) : null}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {sortNamedItems(editables, sort).map((editable) => (
          <Table.Tr key={editable.id}>
            {renderLeft ? (
              <Table.Td ta="center">
                <Center>{renderLeft(editable)}</Center>
              </Table.Td>
            ) : null}
            <Table.Td ta="center">
              <Text fw={400} fz="sm" ta="center" style={{ cursor: "default" }}>
                {editable.name}
              </Text>
            </Table.Td>
            {onEditClick ? (
              <Table.Td ta="center">
                <Center>
                  <ActionIcon
                    variant="light"
                    aria-label={`Edit ${editable.name}`}
                    onClick={() => onEditClick(editable)}
                  >
                    <IconEdit size={18} />
                  </ActionIcon>
                </Center>
              </Table.Td>
            ) : null}
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}
