export interface ChartLine {
  id: number;
  name: string;
}

/** What a line can be stored as when it is hidden: its id, or its name unless that could be the id of another. */
function storedForms({ id, name }: ChartLine): string[] {
  return /^\d+$/.test(name) ? [String(id)] : [String(id), name];
}

export function isLineShown(line: ChartLine, hidden: string[]) {
  return !storedForms(line).some((form) => hidden.includes(form));
}

/** The hidden lines after showing or hiding some of them. */
export function setLinesShown(
  hidden: string[],
  lines: ChartLine[],
  shown: boolean,
): string[] {
  const changed = new Set(lines.flatMap(storedForms));
  const others = hidden.filter((entry) => !changed.has(entry));
  return shown ? others : [...others, ...lines.map(({ id }) => String(id))];
}

/** Hides every line but one, or shows them all when it is already the only one. */
export function toggleOnlyLine(
  hidden: string[],
  lines: ChartLine[],
  line: ChartLine,
): string[] {
  const shown = lines.filter((other) => isLineShown(other, hidden));
  const allShown = setLinesShown(hidden, lines, true);
  return shown.length === 1 && shown[0]!.id === line.id
    ? allShown
    : setLinesShown(
        allShown,
        lines.filter(({ id }) => id !== line.id),
        false,
      );
}
