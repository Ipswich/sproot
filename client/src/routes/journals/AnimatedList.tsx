import { ScrollArea } from "@mantine/core";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import classes from "./AnimatedList.module.css";

const LEAVE_MS = 300;
const STAGGER_MS = 40;

interface AnimatedListProps<T> {
  items: T[];
  getId: (item: T) => number;
  /** All items appear anew when this changes, for example with the sort. */
  order: string;
  children: (item: T) => ReactNode;
}

/** A scrolling list in which items appear one after the other, and fade out when they are removed. */
export default function AnimatedList<T>({
  items,
  getId,
  order,
  children,
}: AnimatedListProps<T>) {
  const [previous, setPrevious] = useState(items);
  const [leaving, setLeaving] = useState<T[]>([]);

  const isIn = (list: T[], item: T) =>
    list.some((other) => getId(other) === getId(item));
  if (
    previous.length !== items.length ||
    !previous.every((item) => isIn(items, item))
  ) {
    setPrevious(items);
    setLeaving(previous.filter((item) => !isIn(items, item)));
  }

  useEffect(() => {
    if (leaving.length === 0) {
      return undefined;
    }
    const timeout = setTimeout(() => setLeaving([]), LEAVE_MS);
    return () => clearTimeout(timeout);
  }, [leaving]);

  return (
    <ScrollArea.Autosize
      mah="calc(80vh - 176px)"
      w="100%"
      scrollbarSize={8}
      offsetScrollbars
    >
      <div style={{ padding: "0 12px" }}>
        <Fragment key={order}>
          {items.map((item, index) => (
            <div
              key={getId(item)}
              className={classes["item"]}
              style={{ animationDelay: `${index * STAGGER_MS}ms` }}
            >
              {children(item)}
            </div>
          ))}
        </Fragment>
        {leaving.map((item) => (
          <div
            key={getId(item)}
            aria-hidden
            className={`${classes["item"]} ${classes["leaving"]}`}
          >
            {children(item)}
          </div>
        ))}
      </div>
    </ScrollArea.Autosize>
  );
}
