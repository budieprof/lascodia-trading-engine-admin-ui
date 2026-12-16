import { describe, expect, it } from 'vitest';

import {
  blankRow,
  describeWatch,
  parseWatches,
  programmeState,
  rowOf,
  watchProblems,
  watchesChanged,
  watchesOf,
} from './ri-programme-watch';

const JSON_TEXT =
  '[{"kind":"Periodic","symbols":["EURUSD"],"studyIds":[],"strategyIds":[],"sources":[],"everyHours":24},' +
  '{"Kind":"NewEvidence","Symbols":[],"StudyIds":[7],"StrategyIds":[],"Sources":["studyRun","backtest"],"EveryHours":0,"Note":"new runs"}]';

describe('programme watches', () => {
  it('parses camelCase and PascalCase; bad JSON is no watches', () => {
    const w = parseWatches(JSON_TEXT);
    expect(w).toHaveLength(2);
    expect(w[0]).toMatchObject({
      kind: 'Periodic',
      symbols: ['EURUSD'],
      everyHours: 24,
      timeframe: null,
    });
    expect(w[1]).toMatchObject({
      kind: 'NewEvidence',
      studyIds: [7],
      sources: ['studyRun', 'backtest'],
      note: 'new runs',
    });
    expect(parseWatches('{bad')).toEqual([]);
    expect(parseWatches('{}')).toEqual([]);
    expect(parseWatches(null)).toEqual([]);
    expect(parseWatches('[{"kind":2}]')[0].kind).toBe('StrategyFailure');
  });

  it('rows round-trip; serialisation trims, upper-cases and drops hours off Periodic', () => {
    const stored = parseWatches(JSON_TEXT);
    const rows = stored.map(rowOf);
    expect(watchesOf(rows)).toEqual(stored);
    expect(watchesChanged(stored, rows)).toBe(false);
    rows[0].symbols = 'eurusd, gbpusd';
    rows[1].everyHours = 99;
    rows[1].sources = ['backtest', 'studyRun', 'bogus'];
    const out = watchesOf(rows);
    expect(out[0].symbols).toEqual(['EURUSD', 'GBPUSD']);
    expect(out[1].everyHours).toBe(0);
    expect(out[1].sources).toEqual(['studyRun', 'backtest']);
    expect(watchesChanged(stored, rows)).toBe(true);
  });

  it('validates kind, periodic hours, evidence sources and note length', () => {
    expect(watchProblems([blankRow()])).toEqual([]);
    const r = blankRow();
    r.everyHours = 0;
    const e = { ...blankRow(), kind: 'NewEvidence', sources: [] };
    const k = { ...blankRow(), kind: 'Nope' };
    const n = { ...blankRow(), note: 'x'.repeat(501) };
    const text = watchProblems([r, e, k, n]).join('\n');
    expect(text).toContain('Watch 1: a periodic watch fires every 1–8760 hours');
    expect(text).toContain('Watch 2: choose at least one evidence source');
    expect(text).toContain('Watch 3: choose a trigger kind');
    expect(text).toContain('Watch 4: the note is longer than 500');
  });

  it('describes a watch in one line', () => {
    const [a, b] = parseWatches(JSON_TEXT);
    expect(describeWatch(a)).toBe('EURUSD · every 24 h');
    expect(describeWatch(b)).toBe('studies #7 · from Studio runs, Backtests');
    expect(describeWatch({ ...a, symbols: [], everyHours: 0 })).toBe('everything in scope');
  });

  it("programme state: a person's pause is distinct from idle dormancy", () => {
    const base = {
      status: 'Dormant',
      pausedAtUtc: null,
      pausedBy: null,
      dormantSinceUtc: null,
      lastTriggeredAtUtc: null,
      recoveredAtUtc: null,
    };
    expect(programmeState(base)).toEqual(['Never triggered']);
    expect(
      programmeState({
        ...base,
        pausedAtUtc: '2026-12-16T08:00:00Z',
        pausedBy: 'owner',
        dormantSinceUtc: '2026-12-16T08:00:00Z',
      }),
    ).toEqual([
      'Paused by owner at 2026-12-16 08:00 UTC — triggers do not wake it',
      'Never triggered',
    ]);
    expect(
      programmeState({
        ...base,
        dormantSinceUtc: '2026-12-15T00:00:00Z',
        lastTriggeredAtUtc: '2026-12-14T06:00:00Z',
        recoveredAtUtc: '2026-12-16T01:00:00Z',
      }),
    ).toEqual([
      'Dormant (idle) since 2026-12-15 00:00 UTC — a trigger wakes it',
      'Last triggered 2026-12-14 06:00 UTC',
      'Recovered after a restart at 2026-12-16 01:00 UTC',
    ]);
  });
});
