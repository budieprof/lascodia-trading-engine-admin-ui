import { describe, expect, it } from 'vitest';
import type {
  ScriptParityTimeline,
  ParityTimelineFill,
} from '@features/scripting/api/scripting-api.types';
import type { InspectorRecord } from '../../display/inspector/inspector-model';
import type { ChartScriptResult } from '../../scripts/chart-script.model';
import type { PaperTrade } from '../paper-broker';
import { timelineMarkers, timelineSummary } from '../../trading/trade-timeline';
import { groupCard } from '../../overlays/chart-events';
import { cutAt, cutEvents, cutPreamble, EVENT_NOTES, LIVE_CUT } from './information-cut';
import {
  inspectorRecordsAt,
  lastPineClose,
  replayTradesAt,
  runKnownAt,
  timelineAt,
} from './chart-projections';

const until = Date.UTC(2026, 5, 1, 10, 0, 0, 123);
const cut = cutAt(until, 'tick');
const iso = (delta: number) => new Date(until + delta).toISOString();
const trade: PaperTrade = {
  id: 3,
  openedAt: until - 1000,
  entry: 1.17,
  entrySpread: 0.0001,
  side: 'buy',
  lots: 0.1,
  stop: 1.16,
  target: 1.18,
};
const fill = (id: string, delta: number): ParityTimelineFill => ({
  id,
  timeUtc: iso(delta),
  timeBasis: 'observed',
  kind: 'entry',
  source: 'broker',
  direction: 'long',
  side: 'Buy',
  price: 12,
  lots: 1,
  barTimeUtc: null,
  tradeRef: 'trade',
  entryId: 'entry',
  orderKind: null,
  sessionId: null,
  accountId: 7,
  orderId: 4,
  positionId: 13,
  signalId: null,
  paperExecutionId: null,
  outcome: null,
});
const timeline = (future: number): ScriptParityTimeline => ({
  symbol: 'EURUSD',
  timeframe: '60',
  pipSize: 0.0001,
  strategyId: 8,
  backtestRunId: null,
  truncated: true,
  fromUtc: iso(-2000),
  toUtc: iso(future),
  notes: [String(future)],
  fills: [
    { ...fill('acct:1', -1), outcome: String(future) },
    { ...fill('acct:2', 0), kind: 'exit', price: future },
    { ...fill('b', -800), timeBasis: 'bar', barEndUtc: iso(1) },
    { ...fill('a', -900), timeBasis: 'bar', barEndUtc: iso(0) },
    { ...fill('x', -1), timeUtc: 'unknown' },
  ],
  pairs: [
    {
      kind: 'entry',
      fromFillId: 'a',
      toFillId: 'acct:1',
      slippage: 0.0001,
      slippagePips: 1,
      latencyMs: null,
    },
    {
      kind: 'entry',
      fromFillId: 'acct:2',
      toFillId: 'acct:1',
      slippage: future,
      slippagePips: future,
      latencyMs: null,
    },
  ],
});
function records(future: number) {
  const rows = new Map<string, InspectorRecord>();
  for (const kind of ['entry', 'exit'] as const) {
    const entry = { timeMs: trade.openedAt, price: trade.entry };
    const exit = { timeMs: until, price: future };
    const leg = kind === 'entry' ? entry : exit;
    rows.set(kind, {
      entry,
      exit,
      pnl: future,
      pips: future,
      reason: String(future),
      mark: {
        id: kind,
        kind,
        recordId: 3,
        symbol: 'EURUSD',
        source: 'replay',
        sourceClass: 'replay',
        open: false,
        side: 'buy',
        ...leg,
        color: 'blue',
        label: kind,
        compact: kind,
        barSide: 'above',
      },
    });
  }
  return rows;
}

describe('C24 chart projections at the same sub-second replay head', () => {
  it('removes future broker exits and all derived fields without changing the known entry', () => {
    const source = records(900);
    const first = inspectorRecordsAt(cut, source);
    expect(first).toEqual(inspectorRecordsAt(cut, records(1200)));
    expect([...first.keys()]).toEqual(['entry']);
    expect(first.get('entry')?.mark).toEqual({ ...source.get('entry')!.mark, open: true });
    expect(first.get('entry')?.entry).toBe(source.get('entry')!.entry);
    for (const key of ['exit', 'pnl', 'reason', 'pips'])
      expect(first.get('entry')).not.toHaveProperty(key);
    expect(source.get('entry')?.pnl).toBe(900);
  });

  it('does not reopen a different ledger with the same numeric id', () => {
    const source = records(12);
    const row = source.get('entry')!;
    source.set('other', {
      mark: { ...row.mark, id: 'other', source: 'closed', sourceClass: 'broker' },
    });
    expect(inspectorRecordsAt(cut, source).get('other')?.mark.open).toBe(false);
  });

  it('reopens the simulation in the dock, preserving its bracket and dropping later trades', () => {
    const row = { ...trade, exit: 1.16, closedAt: until, reason: 'stop' as const };
    expect(replayTradesAt(cut, [row, { ...trade, openedAt: until }])).toEqual([trade]);
    expect(replayTradesAt(cutAt(until + 1, 'tick'), [row])[0]).toBe(row);
    expect(replayTradesAt(cut, [{ ...trade, exit: 1.15 }])).toEqual([trade]);
  });

  it('uses both fill timestamps for slippage and the close for bar-only fills', () => {
    const first = timelineAt(cut, timeline(40), 3600000)!;
    expect(first).toEqual(timelineAt(cut, timeline(91), 3600000));
    expect(first.fills.map((f) => f.id)).toEqual(['acct:1', 'a']);
    expect(first.fills[0].outcome).toBeNull();
    expect(first.notes).toEqual([]);
    expect(timelineSummary(first)).toBe('2 fills · 1 compared · mean account slippage +1.0p');
    expect(timelineMarkers(first, first.symbol).at(-1)?.text).toBe('Acct buy +1.0p');
    expect(timelineAt(cutAt(until - 2000, 'bar'), timeline(91), null)).toBeNull();
  });

  it('checks original report milliseconds even for an exit in the same plotted second', () => {
    const result = (exitTime: number) =>
      ({
        run: { bars: [{ t: until - 5000 }] },
        strategy: {
          report: {
            equityCurve: [{ time: until - 5000 }],
            trades: [{ entryTime: until - 800, exitTime, isOpen: false }],
          },
        },
      }) as unknown as ChartScriptResult;
    expect(runKnownAt(cut, result(until - 1), until - 5000, until - 1)).toBe(true);
    expect(runKnownAt(cut, result(until), until - 5000, until - 1)).toBe(false);
    expect(runKnownAt(cut, result(NaN), until - 5000, until - 1)).toBe(false);
    expect(runKnownAt(cut, result(until - 1), until - 6000, until - 1)).toBe(false);
    expect(runKnownAt(cut, result(until - 1), null, until - 1)).toBe(false);
  });

  it('requires the last Pine candle to have closed at the tick clock, including session ends', () => {
    const opening = Date.UTC(2026, 8, 18, 10);
    const clock = opening + 20 * 60_000;
    const result = { run: { bars: [{ t: opening }] } } as unknown as ChartScriptResult;
    const known = (end: number) => runKnownAt(cutAt(clock + 1, 'tick'), result, opening, end);
    expect.soft(known(opening + 60 * 60_000)).toBe(false);
    expect.soft(known(clock + 1)).toBe(false);
    expect.soft(known(NaN)).toBe(false);
    expect(known(clock)).toBe(true);
    expect(known(opening + 15 * 60_000)).toBe(true);
    const candle = {
      time: opening,
      closeTime: clock,
      open: 1,
      high: 2,
      low: 1,
      close: 1,
      volume: 1,
    };
    expect(known(lastPineClose(result, [candle], '120'))).toBe(true);
    expect(known(lastPineClose(result, [], '120'))).toBe(false);
    expect(known(lastPineClose(result, [], '60'))).toBe(false);
    expect(known(lastPineClose(result, [], '15'))).toBe(true);
  });

  it('keeps grouped hover caveats and omits a forecast entered after release', () => {
    const mark = { id: 9, time: until - 1, currency: 'USD', title: 'CPI', impact: 'High' as const };
    const projected = cutEvents(cut, [
      {
        ...mark,
        event: {
          ...mark,
          scheduledAt: iso(-1),
          previous: '3',
          forecast: '7',
          actual: '4',
          forecastProvenance: 'PostRelease',
          result: 'Miss',
        },
      },
    ]);
    const marks = projected.map(({ mark, notes }) => ({ ...mark, replayNotes: notes }));
    const card = groupCard([...marks, ...marks], iso(-1), until - 1, () => iso(-1));
    expect(card.replayNotes).toEqual([EVENT_NOTES.revisable, EVENT_NOTES.forecastAfter]);
    expect(card.surprise).toBeNull();
    expect(card.rows).toContainEqual({ label: 'Forecast', value: '—' });
  });

  it('does not throw when entering replay without loaded bars', () => {
    expect(cutPreamble(cutAt(Number.MIN_SAFE_INTEGER, 'bar'))).toContain('No observations');
  });

  it('preserves identities on the legacy and live paths', () => {
    const rows = records(90);
    const trades = [trade];
    const data = timeline(90);
    expect(inspectorRecordsAt(LIVE_CUT, rows)).toBe(rows);
    expect(replayTradesAt(LIVE_CUT, trades)).toBe(trades);
    expect(timelineAt(LIVE_CUT, data, null)).toBe(data);
    expect(runKnownAt(LIVE_CUT, {} as ChartScriptResult, null, NaN)).toBe(true);
  });
});
