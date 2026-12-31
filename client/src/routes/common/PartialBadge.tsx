import { Badge, Tooltip } from "@mantine/core";
import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";

export default function PartialBadge({ power }: Pick<IOutputBase, "power">) {
  return power?.isPartial ? (
    <Tooltip label="Excludes outputs without a meter">
      <Badge variant="light" color="yellow" radius="sm" mr={4}>
        Partial
      </Badge>
    </Tooltip>
  ) : null;
}
