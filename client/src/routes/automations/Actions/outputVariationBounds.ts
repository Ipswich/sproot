import {
  type OutputVariation,
  toVariedLevel,
} from "@sproot/common/automation/OutputVariation";

/** The lowest and highest level that a variation can turn a level into. */
export function outputVariationBounds(
  level: number,
  variation: OutputVariation | null | undefined,
): [lowest: number, highest: number] {
  if (variation == null || level === 0) {
    return [level, level];
  }
  const drift = Math.min(variation.drift?.amount ?? 0, level);
  const change = (variation.events?.change ?? 0) / 100;
  return [
    toVariedLevel((level - drift) * (1 + Math.min(change, 0))),
    toVariedLevel((level + drift) * (1 + Math.max(change, 0))),
  ];
}
