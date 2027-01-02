/** Whether the parents of a group, starting with the group itself, lead to the output. */
export function isInsideOutput(
  groupId: number | null,
  outputId: number,
  getParentId: (id: number) => number | null | undefined,
): boolean {
  const visited = new Set<number>();
  let id: number | null | undefined = groupId;
  while (id != null && !visited.has(id)) {
    if (id === outputId) {
      return true;
    }
    visited.add(id);
    id = getParentId(id);
  }
  return false;
}
