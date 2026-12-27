import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';

/** Pair endpoints use the timeline's fill IDs, independently of order,
 * position, price and timestamp. Scope first so an out-of-scope repeat
 * cannot replace a visible fill. Keep the final reported row intact. */
export function scopedTimeline(
  timeline: ScriptParityTimeline,
  accounts: ReadonlySet<number>,
): { timeline: ScriptParityTimeline; ambiguous: boolean } {
  const fills = new Map<string, ScriptParityTimeline['fills'][number]>();
  const ids = new Set<string>();
  const ambiguous = new Set<string>();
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
    const key = JSON.stringify([
      fill.source,
      fill.kind,
      fill.source === 'broker' ? fill.accountId : null,
      fill.id,
    ]);
    if (!fills.has(key) && ids.has(fill.id)) ambiguous.add(fill.id);
    ids.add(fill.id);
    fills.set(key, fill);
  }
  const pairs = new Map<string, ScriptParityTimeline['pairs'][number]>();
  for (const pair of timeline.pairs) {
    if (
      ids.has(pair.fromFillId) &&
      ids.has(pair.toFillId) &&
      !ambiguous.has(pair.fromFillId) &&
      !ambiguous.has(pair.toFillId)
    )
      pairs.set(JSON.stringify([pair.fromFillId, pair.toFillId, pair.kind]), pair);
  }
  // Free-text notes describe the whole response, including excluded rows.
  const notes = excluded ? ['Only fills in the current scope are shown.'] : [...timeline.notes];
  if (ambiguous.size) notes.push('Comparisons with ambiguous fill IDs are unavailable.');
  return {
    timeline: { ...timeline, fills: [...fills.values()], pairs: [...pairs.values()], notes },
    ambiguous: ambiguous.size > 0,
  };
}
