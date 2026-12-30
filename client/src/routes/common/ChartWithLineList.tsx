import { type ReactNode, useDeferredValue, useState } from "react";
import type { LineHighlighter } from "./ChartLineList";
import { highlightLines } from "./lineHighlight";
import { type ChartLine, isLineShown } from "./lineVisibility";
import { useStoredNames } from "./useStoredValue";

interface LineListState {
  hidden: string[];
  onHiddenChange: (hidden: string[]) => void;
  onHighlight: LineHighlighter;
}

interface ChartWithLineListProps {
  /** The local storage key of the hidden lines. */
  hiddenKey: string;
  renderChart: (hidden: string[]) => ReactNode;
  /** What is between the chart and the list. */
  controls?: ReactNode;
  renderList: (state: LineListState) => ReactNode;
}

/**
 * Shows a chart above the list of its lines, and highlights the lines that the list points out. It keeps which lines are
 * hidden, so that changing them only renders the chart and the list again. The list updates first, since the chart is
 * slow to draw.
 */
export default function ChartWithLineList({
  hiddenKey,
  renderChart,
  controls,
  renderList,
}: ChartWithLineListProps) {
  const [hidden, setHidden] = useStoredNames(hiddenKey);
  const chartedHidden = useDeferredValue(hidden);
  const [highlighted, setHighlighted] = useState<ChartLine[]>([]);
  const shownIds = highlighted
    .filter((line) => isLineShown(line, hidden))
    .map(({ id }) => id);

  return (
    <div style={highlightLines(shownIds)}>
      {renderChart(chartedHidden)}
      {controls}
      {renderList({
        hidden,
        onHiddenChange: setHidden,
        onHighlight: setHighlighted,
      })}
    </div>
  );
}
