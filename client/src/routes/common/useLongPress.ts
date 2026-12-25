import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";

const LONG_PRESS_MS = 500;
const MAX_MOVEMENT_PX = 10;

/** The props for an element that does something else when it is held down on a touch screen. */
export function useLongPress(
  onPress: (() => void) | undefined,
  onLongPress: () => void,
) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const isTouch = useRef(false);
  const wasHeld = useRef(false);

  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    onPointerDown: ({ pointerType, clientX, clientY }: PointerEvent) => {
      cancel();
      wasHeld.current = false;
      isTouch.current = pointerType !== "mouse";
      if (!isTouch.current) {
        return;
      }
      start.current = { x: clientX, y: clientY };
      timer.current = window.setTimeout(() => {
        wasHeld.current = true;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      const { x, y } = start.current;
      if (Math.hypot(clientX - x, clientY - y) > MAX_MOVEMENT_PX) {
        cancel();
      }
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    /** Keeps the browser's own menu from opening when a line is held. */
    onContextMenu: (event: MouseEvent) => {
      if (isTouch.current) {
        event.preventDefault();
      }
    },
    onClick: () => {
      if (wasHeld.current) {
        wasHeld.current = false;
        return;
      }
      onPress?.();
    },
  };
}
