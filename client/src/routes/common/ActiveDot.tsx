import { usePlotArea } from "recharts";

interface ActiveDotProps {
  cx?: number;
  cy?: number | null;
  fill?: string;
}

/** The dot on a line at the hovered time, left out where the line is outside the chart. */
export default function ActiveDot({ cx, cy, fill }: ActiveDotProps) {
  const plotArea = usePlotArea();
  if (
    cy == null ||
    !plotArea ||
    cy < plotArea.y ||
    cy > plotArea.y + plotArea.height
  ) {
    return null;
  }
  return <circle cx={cx} cy={cy} r={5} fill={fill} />;
}
