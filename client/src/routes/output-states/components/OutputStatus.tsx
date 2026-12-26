import { Badge, type BadgeProps, Tooltip } from "@mantine/core";
import {
  ControlMode,
  type IOutputBase,
} from "@sproot/common/outputs/IOutputBase";
import { IconAlertTriangle, IconHandStop } from "@tabler/icons-react";
import classes from "./OutputStatus.module.css";

const badgeProps: BadgeProps = {
  classNames: {
    root: classes["badge"] ?? "",
    section: classes["icon"] ?? "",
    label: classes["label"] ?? "",
  },
  mr: 4,
  variant: "light",
  radius: "sm",
};

/** Marks an output that is in manual, or that automations disagree about. */
export default function OutputStatus({ output }: { output: IOutputBase }) {
  if (output.state.controlMode === ControlMode.manual) {
    return (
      <Badge
        {...badgeProps}
        color="blue"
        leftSection={<IconHandStop size={14} />}
      >
        Manual
      </Badge>
    );
  }
  if (output.activeConflict) {
    const label = "Automation conflict detected";
    return (
      <Tooltip label={label}>
        <Badge
          {...badgeProps}
          color="yellow"
          role="img"
          aria-label={label}
          leftSection={<IconAlertTriangle size={14} />}
        >
          Conflict
        </Badge>
      </Tooltip>
    );
  }
  return null;
}
