import { describe, expect, it } from 'vitest';

import { entryDraft, entryQueryParams, parseEntry } from './research-studio.entry';

const TEMPLATE =
  '{\n  "name": "x",\n  "dataset": {\n    "symbol": "EURUSD",\n    "timeframe": "H1"\n  }\n}';

describe('studio entry points', () => {
  it('round-trips through query parameters', () => {
    const q = entryQueryParams({
      source: 'symbolic-features',
      symbol: 'GBPUSD',
      timeframe: 'H4',
      featureId: 12,
      formula: 'SMA(10) − Close',
    });
    expect(q).toEqual({
      new: '1',
      from: 'symbolic-features',
      symbol: 'GBPUSD',
      timeframe: 'H4',
      feature: '12',
      formula: 'SMA(10) − Close',
    });
    expect(parseEntry((k) => q[k] ?? null)).toMatchObject({
      source: 'symbolic-features',
      symbol: 'GBPUSD',
      timeframe: 'H4',
      featureId: 12,
    });
  });

  it('drops anything malformed', () => {
    const bad: Record<string, string> = {
      new: '1',
      from: 'training-queue',
      symbol: 'EUR USD; drop',
      timeframe: 'H7',
      run: '-3',
    };
    expect(parseEntry((k) => bad[k] ?? null)).toMatchObject({
      symbol: null,
      timeframe: null,
      trainingRunId: null,
    });
    expect(parseEntry((k) => ({ new: '1', from: 'elsewhere' })[k] ?? null)).toBeNull();
    expect(parseEntry(() => null)).toBeNull();
  });

  it('writes the market into the template, byte-preserving the rest', () => {
    const d = entryDraft(
      {
        source: 'symbolic-features',
        symbol: 'GBPUSD',
        timeframe: 'H4',
        featureId: 12,
        formula: 'SMA(10) − Close',
      },
      TEMPLATE,
      'plot(close, "c")',
    );
    expect(d.studyJson).toBe(TEMPLATE.replace('EURUSD', 'GBPUSD').replace('"H1"', '"H4"'));
    expect(d.name).toBe('Mined feature #12 — GBPUSD H4');
    expect(d.description).toContain('SMA(10) − Close');
    expect(d.featureSource!.split('\n')[0]).toBe(
      '// Mined feature #12 (GBPUSD H4): SMA(10) − Close',
    );
    const t = entryDraft(
      {
        source: 'training-queue',
        symbol: 'USDJPY',
        timeframe: 'M15',
        trainingRunId: 5,
        architecture: 'TCN',
      },
      TEMPLATE,
      'p',
    );
    expect(t.name).toBe('USDJPY M15 — private study');
    expect(t.description).toContain('#5 (TCN)');
    expect(t.featureSource).toBe('p');
    expect(entryDraft({ source: 'ml-models' }, null, null)).toMatchObject({
      studyJson: null,
      featureSource: null,
    });
  });
});

describe('mined-feature entry (W4 copy-as-draft)', () => {
  it('copies a mined feature with an id, else (or once refused) prefills', async () => {
    const { entryCreatePlan, copyRefusedNote } = await import('./research-studio.entry');
    expect(entryCreatePlan({ source: 'symbolic-features', featureId: 12 })).toEqual({
      kind: 'copyMinedFeature',
      featureId: 12,
    });
    expect(entryCreatePlan({ source: 'symbolic-features', featureId: 12 }, true)).toEqual({
      kind: 'prefill',
    });
    expect(entryCreatePlan({ source: 'symbolic-features', featureId: null })).toEqual({
      kind: 'prefill',
    });
    expect(entryCreatePlan({ source: 'ml-models' })).toEqual({ kind: 'prefill' });
    expect(entryCreatePlan(null)).toEqual({ kind: 'prefill' });
    expect(copyRefusedNote(12, 'Mined feature not found')).toContain(
      '#12: Mined feature not found',
    );
  });
});

describe('entries from Pine strategies and trial reports (plan §9 console delivery)', () => {
  const TEMPLATE =
    '{\n  // kept\n  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" }\n}';

  it('round-trips a strategy entry and prefills its market without touching the strategy', () => {
    const q = entryQueryParams({
      source: 'pine-strategy',
      strategyId: 44,
      symbol: 'GBPUSD',
      timeframe: 'H4',
    });
    const e = parseEntry((k) => q[k] ?? null)!;
    expect(e).toMatchObject({
      source: 'pine-strategy',
      strategyId: 44,
      symbol: 'GBPUSD',
      timeframe: 'H4',
    });
    const d = entryDraft(e, TEMPLATE, 'src');
    expect(d.name).toContain('strategy #44');
    expect(d.description).toContain('binding:<alias>');
    expect(d.studyJson).toContain('"symbol": "GBPUSD"');
    expect(d.studyJson).toContain('// kept');
  });

  it('writes a trial report window into the data range and drops malformed dates', () => {
    const q = entryQueryParams({
      source: 'trial-report',
      backtestId: 812,
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2024-01-01T00:00:00Z',
      toUtc: '2025-01-01T00:00:00Z',
    });
    const e = parseEntry((k) => q[k] ?? null)!;
    const d = entryDraft(e, TEMPLATE, 'src');
    expect(d.studyJson).toContain('"fromUtc": "2024-01-01T00:00:00Z"');
    expect(d.studyJson).toContain('"toExclusiveUtc": "2025-01-01T00:00:00Z"');
    expect(d.description).toContain('backtest #812');
    const bad = parseEntry(
      (k) => ({ new: '1', from: 'trial-report', fromUtc: 'yesterday' })[k] ?? null,
    )!;
    expect(bad.fromUtc).toBeNull();
  });
});
