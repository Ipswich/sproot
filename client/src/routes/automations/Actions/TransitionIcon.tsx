import type { CurveTransition } from "@sproot/common/automation/OutputCurve";

const PATHS: Record<CurveTransition, string> = {
  step: "M2 13H14V3",
  linear: "M2 13L14 3",
  smooth: "M2 13C6.4 13 9.6 3 14 3",
  easeOut: "M2 13C5.9 7.9 9.7 3 14 3",
  easeIn: "M2 13C6.3 13 10.1 8.1 14 3",
};

/** Draws how a transition gets from a lower level to a higher one. */
export default function TransitionIcon({
  transition,
}: {
  transition: CurveTransition;
}) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: "none" }}
      aria-hidden
    >
      <path d={PATHS[transition]} />
    </svg>
  );
}
