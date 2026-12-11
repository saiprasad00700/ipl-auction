/** Cricsheet stat calculation helpers. */
export function isCompletedMaidenOver(chargedRuns, legalBalls) {
  return Number(chargedRuns) === 0 && Number(legalBalls) === 6;
}
