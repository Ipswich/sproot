import type { JournalTag } from "@sproot/common/api/v2/Schemas";
import type { Sort, SortOption } from "../common/sort";
import { parseStoredArray, useStoredValue } from "../common/useStoredValue";

/** A sort that is kept in local storage. */
export function useStoredSort<By extends string>(
  key: string,
  options: readonly SortOption<By>[],
  initial: Sort<By>,
) {
  return useStoredValue<Sort<By>>(
    key,
    (stored) => {
      try {
        const { sortBy, sortDir } = JSON.parse(stored ?? "{}");
        const option = options.find(({ value }) => value === sortBy);
        return option
          ? { by: option.value, direction: sortDir === "asc" ? "asc" : "desc" }
          : initial;
      } catch {
        return initial;
      }
    },
    ({ by, direction }) => JSON.stringify({ sortBy: by, sortDir: direction }),
  );
}

/**
 * The tags to filter a list by, kept in local storage. Also returns the tags to choose from, which are the given extra
 * one and those in use. A selected tag that is no longer in use is left out.
 */
export function useStoredTagFilter(
  key: string,
  items: { tags: JournalTag[] }[],
  extraTags: JournalTag[] = [],
) {
  const [storedIds, setSelectedIds] = useStoredValue<number[]>(
    key,
    (stored) =>
      parseStoredArray(stored).map((tag) =>
        Number(String(tag).replace("tag:", "")),
      ),
    (ids) => JSON.stringify(ids.map((id) => `tag:${id}`)),
  );
  const usedTags = new Map(
    items.flatMap(({ tags }) => tags).map((tag) => [tag.id, tag]),
  );
  const tags = [
    ...extraTags,
    ...[...usedTags.values()].sort((a, b) => a.name.localeCompare(b.name)),
  ];

  return {
    tags,
    selectedIds: storedIds.filter((id) => tags.some((tag) => tag.id === id)),
    setSelectedIds,
  };
}
