import { arrayMove } from "@dnd-kit/sortable";
import { parseStoredArray, useStoredValue } from "./useStoredValue";

interface Identified {
  id: number;
}

/** Puts items in the saved order, followed by those that were not saved. */
export function applyOrder<T extends Identified>(
  items: T[],
  savedIds: number[],
): T[] {
  const positions = new Map(savedIds.map((id, index) => [id, index]));
  const positionOf = ({ id }: T) => positions.get(id) ?? savedIds.length;
  return [...items].sort((a, b) => positionOf(a) - positionOf(b));
}

function parseIds(stored: string | null): number[] {
  return parseStoredArray(stored)
    .map((item) => Number((item as Partial<Identified> | null)?.id))
    .filter(Number.isInteger);
}

/** Orders items as the user last arranged them, and saves the order when one is moved to another's place. */
export function useSavedOrder<T extends Identified>(
  key: string,
  items: T[],
): [T[], (movedId: number, targetId: number) => void] {
  const [savedIds, setSavedIds] = useStoredValue(key, parseIds, (ids) =>
    JSON.stringify(ids.map((id) => ({ id }))),
  );
  const ordered = applyOrder(items, savedIds);

  const move = (movedId: number, targetId: number) => {
    const ids = ordered.map(({ id }) => id);
    setSavedIds(arrayMove(ids, ids.indexOf(movedId), ids.indexOf(targetId)));
  };
  return [ordered, move];
}
