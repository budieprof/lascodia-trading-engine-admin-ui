/** Remove this restriction once the engine's U185 fix is live everywhere.
 * Until then, a step can see the final close of another series' unfinished
 * period, even without explicit lookahead. */
const RESTRICT_REPLAY_SOURCES = true;

export const REPLAY_SOURCE_REFUSAL =
  'Replay is off for scripts that load other data, because the steps could show later prices. Run the script in full instead.';

/** Scan raw source. A mention in a comment only costs a full run.
 * Neither imports nor the engine's source for an id can be inspected here. */
export function canStepSource({
  pineSource,
  strategyId,
}: {
  pineSource?: string | null;
  strategyId?: number;
}): boolean {
  if (!RESTRICT_REPLAY_SOURCES) return true;
  if (strategyId !== undefined || !pineSource?.trim()) return false;
  return !/\b(?:request|security|import)\b/.test(pineSource);
}
