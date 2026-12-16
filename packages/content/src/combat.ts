// C1 melee tuning: data only. One simulation tick = 1/60 s.
// Keep the F portal pose's existing timing separate from physical attacks.
export const GROUND_KICK = {
  startupTicks: 4,
  activeTicks: 3,
  recoveryTicks: 8,
  bufferTicks: 5,
  reachBeyondBodyPx: 5,
  footAboveFloorPx: 5,
  horizontalTolerancePx: 7,
  verticalTolerancePx: 5,
} as const;
