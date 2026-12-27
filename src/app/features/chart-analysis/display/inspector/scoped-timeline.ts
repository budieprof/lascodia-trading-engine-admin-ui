import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';

/** Pair endpoints use the timeline's fill IDs, independently of order,
 * position, price and timestamp. Scope first so an out-of-scope repeat
 * cannot replace a visible fill. Keep the final reported row intact. */
export function scopedTimeline(
  timeline: ScriptParityTimeline,
  accounts: ReadonlySet<number>,
): ScriptParityTimeline {
  const fills = new Map<string, ScriptParityTimeline['fills'][number]>();
  let excluded = false;
  for (const fill of timeline.fills) {
    if (
      (fill.source === 'broker' && (fill.accountId == null || !accounts.has(fill.accountId))) ||
      !['broker', 'backtest', 'paper', 'emulator'].includes(fill.source) ||
      !Number.isFinite(Date.parse(fill.timeUtc))
    ) {
      excluded = true;
      continue;
    }
    fills.set(fill.id, fill);
  }
  const pairs = new Map<string, ScriptParityTimeline['pairs'][number]>();
  for (const pair of timeline.pairs) {
    if (fills.has(pair.fromFillId) && fills.has(pair.toFillId))
      pairs.set(JSON.stringify([pair.fromFillId, pair.toFillId, pair.kind]), pair);
  }
  return {
    ...timeline,
    fills: [...fills.values()],
    pairs: [...pairs.values()],
    // Free-text notes describe the whole response, including excluded rows.
    notes: excluded ? ['Only fills in the current scope are shown.'] : timeline.notes,
  };
}
