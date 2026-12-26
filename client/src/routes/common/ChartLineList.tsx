import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import type { SDBDeviceZone } from "@sproot/common/database/SDBDeviceZone";
import {
  IconChevronRight,
  IconEye,
  IconEyeOff,
  IconGripVertical,
} from "@tabler/icons-react";
import {
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useState,
} from "react";
import classes from "./ChartLineList.module.css";
import { type DeviceZoneGroup, groupByDeviceZone } from "./groupByDeviceZone";
import {
  type ChartLine,
  isLineShown,
  setLinesShown,
  toggleOnlyLine,
} from "./lineVisibility";
import SortableList from "./SortableList";
import { useLongPress } from "./useLongPress";
import { useSavedOrder } from "./useSavedOrder";
import { useSortableItem } from "./useSortableItem";

/** Called with the lines to highlight, or none to stop. */
export type LineHighlighter = (lines: ChartLine[]) => void;

interface ListedLine extends ChartLine {
  color: string;
  deviceZoneId: number | null;
}

interface ChartLineListProps<T extends ListedLine> {
  lines: T[];
  zones: SDBDeviceZone[];
  /** The local storage keys of the order of the zones, and of the lines in a zone. */
  zoneOrderKey: string;
  lineOrderKey: (zoneId: number) => string;
  hidden: string[];
  onHiddenChange: (hidden: string[]) => void;
  closedZoneIds: string[];
  onClosedZoneIdsChange: (closedZoneIds: string[]) => void;
  onHighlight: LineHighlighter;
  renderValue: (line: T) => ReactNode;
  /** Marks shown next to the value, also while the controls are closed. */
  renderStatus?: (line: T) => ReactNode;
  /** Controls that open below a line when its name is pressed. */
  renderControls?: (line: T) => ReactNode;
}

/**
 * The lines of a chart by zone, to show and hide them and to change their order. Closing a zone does not hide its
 * lines. A single zone is shown without its header.
 */
export default function ChartLineList<T extends ListedLine>(
  props: ChartLineListProps<T>,
) {
  const { lines, zones, zoneOrderKey, hidden, closedZoneIds } = props;
  /** Ends the highlight too, or the other lines would fade in and out each time the lines under the mouse change. */
  const onHiddenChange = (newHidden: string[]) => {
    props.onHighlight([]);
    props.onHiddenChange(newHidden);
  };
  const [groups, moveGroup] = useSavedOrder(
    zoneOrderKey,
    groupByDeviceZone(lines, zones),
  );
  const shownGroups = groups.filter((group) => group.items.length > 0);
  const shownCount = lines.filter((line) => isLineShown(line, hidden)).length;

  if (lines.length === 0) {
    return null;
  }

  return (
    <div className={classes["list"]}>
      <Group justify="space-between" h={40} px={4}>
        <Text size="sm" c="dimmed" aria-live="polite">
          {shownCount} of {lines.length} shown
        </Text>
        {shownCount < lines.length ? (
          <Button
            size="compact-sm"
            variant="subtle"
            onClick={() => onHiddenChange(setLinesShown(hidden, lines, true))}
          >
            Show all
          </Button>
        ) : null}
      </Group>
      <SortableList ids={shownGroups.map(({ id }) => id)} onMove={moveGroup}>
        <div className={classes["zones"]}>
          {shownGroups.map((group) => {
            const zoneId = String(group.id);
            const isOnly = shownGroups.length === 1;
            const isOpen = isOnly || !closedZoneIds.includes(zoneId);
            return (
              <Zone
                key={group.id}
                group={group}
                hidden={hidden}
                isOpen={isOpen}
                withHeader={!isOnly}
                onToggleOpen={() =>
                  props.onClosedZoneIdsChange(
                    isOpen
                      ? [...closedZoneIds, zoneId]
                      : closedZoneIds.filter((id) => id !== zoneId),
                  )
                }
                onHiddenChange={onHiddenChange}
                onHighlight={props.onHighlight}
              >
                <ZoneLines
                  {...props}
                  zoneId={group.id}
                  zoneLines={group.items}
                  onHiddenChange={onHiddenChange}
                />
              </Zone>
            );
          })}
        </div>
      </SortableList>
    </div>
  );
}

function Zone<T extends ListedLine>({
  group: { id, name, items },
  hidden,
  isOpen,
  withHeader,
  onToggleOpen,
  onHiddenChange,
  onHighlight,
  children,
}: {
  group: DeviceZoneGroup<T>;
  hidden: string[];
  isOpen: boolean;
  withHeader: boolean;
  onToggleOpen: () => void;
  onHiddenChange: (hidden: string[]) => void;
  onHighlight: LineHighlighter;
  children: ReactNode;
}) {
  const { itemProps, handleProps } = useSortableItem(id);
  const shownCount = items.filter((line) => isLineShown(line, hidden)).length;
  const isShown = shownCount > 0;

  return (
    <div {...itemProps} className={withHeader ? classes["zone"] : undefined}>
      {withHeader ? (
        <div
          className={classes["header"]}
          {...highlightProps(items, onHighlight)}
        >
          <DragHandle name={name} handleProps={handleProps} />
          <UnstyledButton
            className={classes["name"]}
            aria-expanded={isOpen}
            onClick={onToggleOpen}
          >
            <IconChevronRight size={16} className={classes["chevron"]} />
            <Text fw={600} size="sm">
              {name}
            </Text>
          </UnstyledButton>
          <Text size="sm" className={classes["value"]}>
            {shownCount}/{items.length}
          </Text>
          <ShowButton
            name={name}
            isShown={isShown}
            onClick={() =>
              onHiddenChange(setLinesShown(hidden, items, !isShown))
            }
          />
        </div>
      ) : null}
      <Fold isOpen={isOpen}>{children}</Fold>
    </div>
  );
}

function ZoneLines<T extends ListedLine>({
  zoneId,
  zoneLines,
  lines,
  lineOrderKey,
  hidden,
  onHiddenChange,
  onHighlight,
  renderValue,
  renderStatus,
  renderControls,
}: ChartLineListProps<T> & { zoneId: number; zoneLines: T[] }) {
  const [orderedLines, moveLine] = useSavedOrder(
    lineOrderKey(zoneId),
    zoneLines,
  );
  const [controlledId, setControlledId] = useState<number | null>(null);

  return (
    <SortableList ids={orderedLines.map(({ id }) => id)} onMove={moveLine}>
      {orderedLines.map((line) => {
        const isShown = isLineShown(line, hidden);
        return (
          <LineRow
            key={line.id}
            line={line}
            isShown={isShown}
            value={renderValue(line)}
            status={renderStatus?.(line)}
            controls={renderControls?.(line)}
            isControlled={controlledId === line.id}
            onToggleControls={
              renderControls &&
              (() => setControlledId(controlledId === line.id ? null : line.id))
            }
            onToggle={() =>
              onHiddenChange(setLinesShown(hidden, [line], !isShown))
            }
            onToggleOnly={() =>
              onHiddenChange(toggleOnlyLine(hidden, lines, line))
            }
            onHighlight={onHighlight}
          />
        );
      })}
    </SortableList>
  );
}

function LineRow({
  line,
  isShown,
  value,
  status,
  controls,
  isControlled,
  onToggleControls,
  onToggle,
  onToggleOnly,
  onHighlight,
}: {
  line: ListedLine;
  isShown: boolean;
  value: ReactNode;
  status: ReactNode;
  controls: ReactNode;
  isControlled: boolean;
  onToggleControls: (() => void) | undefined;
  onToggle: () => void;
  onToggleOnly: () => void;
  onHighlight: LineHighlighter;
}) {
  const { id, name, color } = line;
  const { itemProps, handleProps } = useSortableItem(id);
  const pressProps = useLongPress(onToggleControls, onToggleOnly);
  const label = (
    <Badge
      classNames={{
        root: classes["badge"] ?? "",
        label: classes["badgeLabel"] ?? "",
      }}
      size="lg"
      radius="sm"
      color={isShown ? color : "gray"}
      variant={isShown ? "filled" : "outline"}
      opacity={isShown ? 1 : 0.6}
    >
      {name}
    </Badge>
  );

  return (
    <div {...itemProps}>
      <div className={classes["row"]} {...highlightProps([line], onHighlight)}>
        <DragHandle name={name} handleProps={handleProps} />
        {onToggleControls ? (
          <UnstyledButton
            className={classes["name"]}
            aria-label={`Control ${name}`}
            aria-expanded={isControlled}
            {...pressProps}
          >
            {label}
            <IconChevronRight
              size={14}
              color="var(--mantine-color-dimmed)"
              className={classes["chevron"]}
            />
          </UnstyledButton>
        ) : (
          <div className={classes["name"]} {...pressProps}>
            {label}
          </div>
        )}
        <Button
          className={classes["only"]}
          size="compact-xs"
          variant="subtle"
          aria-label={`Show only ${name}`}
          onClick={onToggleOnly}
        >
          Only
        </Button>
        {status}
        <Text size="sm" className={classes["value"]}>
          {value}
        </Text>
        <ShowButton name={name} isShown={isShown} onClick={onToggle} />
      </div>
      {controls ? (
        <Fold isOpen={isControlled} keepMounted={false}>
          <Box px="xs" pt={4} pb="sm">
            {controls}
          </Box>
        </Fold>
      ) : null}
    </div>
  );
}

/** Slides its content open and closed. */
function Fold({
  isOpen,
  keepMounted = true,
  children,
}: {
  isOpen: boolean;
  keepMounted?: boolean;
  children: ReactNode;
}) {
  const reducesMotion = useReducedMotion(false, {
    getInitialValueInEffect: false,
  });
  return (
    <Collapse
      expanded={isOpen}
      keepMounted={keepMounted}
      transitionDuration={reducesMotion ? 0 : 200}
    >
      {children}
    </Collapse>
  );
}

function ShowButton({
  name,
  isShown,
  onClick,
}: {
  name: string;
  isShown: boolean;
  onClick: () => void;
}) {
  const Icon = isShown ? IconEye : IconEyeOff;
  return (
    <ActionIcon
      size={44}
      variant="subtle"
      color="gray"
      aria-label={`Show ${name}`}
      aria-pressed={isShown}
      onClick={onClick}
    >
      {/* Replacing an icon that is under the mouse would count as the mouse entering the row again. */}
      <Icon size={18} style={{ pointerEvents: "none" }} />
    </ActionIcon>
  );
}

function DragHandle({
  name,
  handleProps,
}: {
  name: string;
  handleProps: ReturnType<typeof useSortableItem>["handleProps"];
}) {
  return (
    <span
      className={classes["handle"]}
      aria-label={`Move ${name}`}
      {...handleProps}
    >
      <IconGripVertical size={18} />
    </span>
  );
}

/** Highlights lines under a mouse or the keyboard focus. A tap does not, since nothing would end it. */
function highlightProps(lines: ChartLine[], onHighlight: LineHighlighter) {
  return {
    onPointerEnter: ({ pointerType }: PointerEvent) => {
      if (pointerType === "mouse") {
        onHighlight(lines);
      }
    },
    onPointerLeave: () => onHighlight([]),
    onFocus: ({ target }: FocusEvent) => {
      if (target.matches(":focus-visible")) {
        onHighlight(lines);
      }
    },
    onBlur: () => onHighlight([]),
  };
}
