import { Badge, Group } from "@mantine/core";
import type { JournalTag } from "../../../../requests/journals";

/** The tags of a journal or an entry. Nothing when there are none. */
export default function TagList({ tags }: { tags: JournalTag[] }) {
  return tags.length > 0 ? (
    <Group gap="xs">
      {tags.map(({ id, name, color }) => (
        <Badge key={id} color={color ?? "gray"} radius="sm">
          {name}
        </Badge>
      ))}
    </Group>
  ) : null;
}
