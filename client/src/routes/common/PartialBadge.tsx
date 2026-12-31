import { Badge, Tooltip } from "@mantine/core";
import type { Output } from "@sproot/common/api/v2/Schemas";

export default function PartialBadge({ power }: Pick<Output, "power">) {
  return power?.isPartial ? (
    <Tooltip label="Excludes outputs without a meter">
      <Badge variant="light" color="yellow" radius="sm" mr={4}>
        Partial
      </Badge>
    </Tooltip>
  ) : null;
}
