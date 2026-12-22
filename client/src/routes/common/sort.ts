export interface Sort<By extends string = string> {
  by: By;
  direction: "asc" | "desc";
}

export interface SortOption<By extends string = string> {
  value: By;
  label: string;
  /** The direction to start with when this option is picked. */
  startWith: Sort["direction"];
}

export const NAME_SORT = {
  value: "name",
  label: "Name",
  startWith: "asc",
} as const satisfies SortOption;

/** Sorts by ID, which follows the order things were created in. */
export const CREATED_SORT = {
  value: "id",
  label: "Create Date",
  startWith: "desc",
} as const satisfies SortOption;

export interface NamedItem {
  id: number;
  name: string | null;
}

export type NamedItemSort = Sort<"name" | "id">;

/** Returns a sorted copy, ignoring case when sorting by name. */
export function sortNamedItems<T extends NamedItem>(
  items: T[],
  { by, direction }: NamedItemSort,
): T[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...items].sort(
    (left, right) =>
      sign *
      (by === "id"
        ? left.id - right.id
        : (left.name ?? "").localeCompare(right.name ?? "", undefined, {
            sensitivity: "base",
          })),
  );
}
