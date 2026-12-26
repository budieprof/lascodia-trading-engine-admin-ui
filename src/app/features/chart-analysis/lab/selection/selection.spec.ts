import { describe, expect, it } from 'vitest';

import type { ChartSelection } from '../chart-lab.contracts';
import {
  buildSelection,
  canonicalJson,
  digestInput,
  parseSelectionLine,
  selectionDigest,
  selectionLine,
  sha256Hex16,
  withDigest,
} from './selection';
import { fromWire, questionBody, selectionOfQuestion, toWire } from './selection-wire';

const VECTOR = 'chart-selection/1|EURUSD|H1|1764000000000|1764086400000|||1764090000000|1208';
/** Pinned with node: sha256(VECTOR) first 16 hex. The engine's E7 test pins the same value. */
const VECTOR_DIGEST = '2908d8b66e47c255';

const port = (over: Partial<Record<string, unknown>> = {}) => ({
  symbol: () => 'eurusd',
  timeframe: () => 'H1',
  replayHeadMs: () => null as number | null,
  isolatedStrategyIds: () => [1208],
  ...over,
});

async function sample(): Promise<ChartSelection> {
  const b = buildSelection(port(), { fromMs: 1764000000000, toMs: 1764086400000 }, 1764090000000);
  if (!b.ok) throw new Error(b.problem);
  return withDigest(b.draft);
}

describe('chart-lab selection model (A-1)', () => {
  it('pins the digest vector shared with the engine', async () => {
    expect(await sha256Hex16(VECTOR)).toBe(VECTOR_DIGEST);
    const s = await sample();
    expect(digestInput(s)).toBe(VECTOR);
    expect(s.digest).toBe(VECTOR_DIGEST);
    expect(await selectionDigest(s)).toBe(VECTOR_DIGEST);
  });

  it('pins the second engine vector (prices, ids sorted numerically)', async () => {
    const b = buildSelection(
      port({
        symbol: () => 'XAUUSD',
        timeframe: () => 'M15',
        isolatedStrategyIds: () => [1208, 45, 9, 45],
      }),
      { fromMs: 1764000000000, toMs: 1764086400000, priceLow: 4025.12345, priceHigh: 4050 },
      1764090000000,
    );
    if (!b.ok) throw new Error(b.problem);
    expect(b.draft.strategyIds).toEqual([9, 45, 1208]);
    expect(digestInput(b.draft)).toBe(
      'chart-selection/1|XAUUSD|M15|1764000000000|1764086400000|402512345000|405000000000|1764090000000|9,45,1208',
    );
    expect((await withDigest(b.draft)).digest).toBe('58a03339589082c3');
  });

  it('hashes prices as round(p·1e8) and strategies sorted', async () => {
    const s = await sample();
    expect(
      digestInput({ ...s, priceLow: 1.08125, priceHigh: 1.0925, strategyIds: [9, 3, 9] }),
    ).toBe(
      'chart-selection/1|EURUSD|H1|1764000000000|1764086400000|108125000|109250000|1764090000000|3,9',
    );
  });

  it('builds with the cut = now, upper-cases the symbol and keeps the note out of the digest', async () => {
    const b = buildSelection(
      port(),
      { fromMs: 1764000000000, toMs: 1764086400000, note: '  spike  ' },
      1764090000000,
    );
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.draft.symbol).toBe('EURUSD');
    expect(b.draft.clockCutoffMs).toBe(1764090000000);
    expect(b.draft.note).toBe('spike');
    expect((await withDigest(b.draft)).digest).toBe(VECTOR_DIGEST);
  });

  it('takes the replay head as the cut and refuses a window past it', () => {
    const head = 1764050000000;
    const p = port({ replayHeadMs: () => head });
    const r = buildSelection(p, { fromMs: 1764000000000, toMs: 1764086400000 }, 1764090000000);
    expect(r).toEqual({
      ok: false,
      problem:
        'The window ends after the information cut (2025-11-25 05:53 UTC): nothing after it may be selected.',
    });
    const ok = buildSelection(p, { fromMs: 1764000000000, toMs: head }, 1764090000000);
    expect(ok.ok && ok.draft.clockCutoffMs).toBe(head);
  });

  it('words every refusal', () => {
    const now = 1764090000000;
    const w = { fromMs: 1764000000000, toMs: 1764086400000 };
    const problem = (r: ReturnType<typeof buildSelection>) => (r.ok ? null : r.problem);
    expect(problem(buildSelection(port(), { fromMs: w.toMs, toMs: w.toMs }, now))).toBe(
      'The start must be before the end.',
    );
    expect(problem(buildSelection(port({ timeframe: () => '' }), w, now))).toContain(
      'This resolution has no laboratory timeframe',
    );
    expect(problem(buildSelection(port(), { ...w, priceLow: 1.1 }, now))).toBe(
      'A price band needs both a low and a high price.',
    );
    expect(problem(buildSelection(port(), { ...w, priceLow: 1.2, priceHigh: 1.1 }, now))).toBe(
      'The price band needs a low below its high.',
    );
    expect(problem(buildSelection(port(), { fromMs: NaN, toMs: w.toMs }, now))).toBe(
      'Pick both the start and the end of the window.',
    );
    expect(problem(buildSelection(port({ timeframe: () => 'W1' }), w, now))).toContain(
      'This resolution has no laboratory timeframe',
    );
    expect(problem(buildSelection(port({ symbol: () => 'X'.repeat(21) }), w, now))).toContain(
      'a selection carries at most 20',
    );
    expect(problem(buildSelection(port(), { ...w, priceLow: 0, priceHigh: 1 }, now))).toBe(
      'Band prices must be above 0 and at most 10,000,000.',
    );
    expect(problem(buildSelection(port(), { ...w, priceLow: 1, priceHigh: 10_000_001 }, now))).toBe(
      'Band prices must be above 0 and at most 10,000,000.',
    );
    expect(
      problem(buildSelection(port(), { fromMs: w.toMs - 3701 * 86_400_000, toMs: w.toMs }, now)),
    ).toBe('The window is longer than 3700 days.');
    expect(problem(buildSelection(port({ replayHeadMs: () => now + 120_000 }), w, now))).toContain(
      'is in the future',
    );
    expect(
      problem(
        buildSelection(
          port({ isolatedStrategyIds: () => Array.from({ length: 21 }, (_, i) => i + 1) }),
          w,
          now,
        ),
      ),
    ).toBe('21 strategies are isolated; a selection carries at most 20.');
  });

  it('round-trips the line and refuses a tampered, duplicated or non-canonical one', async () => {
    const s = { ...(await sample()), note: 'line\nbreak "quoted"' };
    const line = selectionLine(s);
    expect(
      line.startsWith('chart-selection/1 {"schema":"chart-selection/1","symbol":"EURUSD"'),
    ).toBe(true);
    expect(line.includes('\n')).toBe(false);
    expect(await parseSelectionLine(`Decide X.\n\n${line}`)).toEqual(s);
    // Tampered window, same digest: refused.
    expect(await parseSelectionLine(line.replace('1764086400000', '1764086400001'))).toBeNull();
    // Tampered digest: refused.
    expect(await parseSelectionLine(line.replace(s.digest, '0000000000000000'))).toBeNull();
    // Two lines: refused.
    expect(await parseSelectionLine(`${line}\n${line}`)).toBeNull();
    // Re-ordered keys: not canonical.
    const reordered =
      'chart-selection/1 ' + JSON.stringify({ symbol: s.symbol, ...JSON.parse(canonicalJson(s)) });
    expect(await parseSelectionLine(reordered)).toBeNull();
    expect(await parseSelectionLine('chart-selection/1 {nope')).toBeNull();
    expect(await parseSelectionLine('no line here')).toBeNull();
    expect(await parseSelectionLine(null)).toBeNull();
  });
});

describe('chart-lab selection wire (E7 feature detection)', () => {
  it('reads a structured chartSelection when served, verified', async () => {
    const s = await sample();
    const got = await selectionOfQuestion({ decision: 'no line', chartSelection: toWire(s) });
    expect(got?.source).toBe('structured');
    expect(got?.selection).toEqual({ ...s, capturedAtMs: s.clockCutoffMs });
    expect(await fromWire({ ...toWire(s), toUtc: '2025-11-25T16:00:01Z' })).toBeNull();
  });

  it('falls back to the verified line when chartSelection is null or absent', async () => {
    const s = await sample();
    const got = await selectionOfQuestion({ decision: selectionLine(s), chartSelection: null });
    expect(got).toEqual({ selection: s, source: 'text' });
    expect(await selectionOfQuestion({ decision: 'nothing' })).toBeNull();
  });

  it('sends chartSelection on the structured path only', async () => {
    const s = await sample();
    const base = { title: 't', decision: 'd', priority: 0 };
    expect(questionBody(base, s, 'text')).toEqual(base);
    expect(questionBody(base, s, 'structured')).toEqual({
      ...base,
      chartSelection: {
        schema: 'chart-selection/1',
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromUtc: '2025-11-24T16:00:00.000Z',
        toUtc: '2025-11-25T16:00:00.000Z',
        priceLow: null,
        priceHigh: null,
        clockCutoffUtc: '2025-11-25T17:00:00.000Z',
        strategyIds: [1208],
        note: null,
        digest: '2908d8b66e47c255',
      },
    });
  });
});
