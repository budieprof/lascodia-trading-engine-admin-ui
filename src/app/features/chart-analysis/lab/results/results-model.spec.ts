import { describe, expect, it } from 'vitest';

import type { LabInvestigation } from '@features/research-studio/laboratory/types/lab.types';

import { CHART_SELECTION_SCHEMA, type ChartSelection } from '../chart-lab.contracts';
import {
  attributionTarget,
  cutOf,
  hiddenSectionsOf,
  investigationLinks,
  labAttributionLink,
  resultMarks,
  resultsAttributionOf,
  resultsTrialOf,
  selectionTarget,
  snapshotCaption,
  snapshotFileName,
  trialTarget,
  utcMs,
} from './results-model';
import { logicalOf } from './time-projection';

import { ATTRIBUTION_DTO, TRACE, TRIAL_DTOS } from './results-fixtures';

const ms = (iso: string) => Date.parse(iso);

describe('chart-lab results model', () => {
  const a = resultsAttributionOf(ATTRIBUTION_DTO);
  const trials = TRIAL_DTOS.map(resultsTrialOf);

  it('reads the attribution as sent (no value computed)', () => {
    expect(a).toMatchObject({
      id: 41,
      investigationId: 21,
      symbol: 'EURUSD',
      timeframe: 'H1',
      lossStage: 'CostSurvival',
      idealisedValue: 4.2,
      realisticValue: -1.3,
      interactionResidual: 0.01,
      efficiencyError: 0.0001,
      trialCount: 16,
      total: -5.5,
      method: 'exact-shapley',
    });
    expect(a.shares.map((s) => [s.player, s.value])).toEqual([
      ['spread', -3.1],
      ['delay', -2.4],
    ]);
    expect(a.firstLoss?.trace).toBe(TRACE);
    expect(a.firstLoss?.rule).toBe('it loses after costs in the replay');
    expect(a.firstLoss?.chain.map((c) => c.atMs)).toEqual([
      ms('2026-11-05T14:00:00Z'),
      ms('2026-11-12T09:00:00Z'),
    ]);
  });

  it('C-4: hidden sections read "hidden: needs <permission>" per section', () => {
    expect(a.hidden).toEqual([
      { name: 'Execution chains', text: 'hidden: needs smx.read' },
      { name: 'Portfolio divergences', text: 'hidden: needs portfolio.read' },
      { name: 'Discovery trade comparison', text: 'hidden: needs sd.read' },
    ]);
    expect(hiddenSectionsOf(['crossInvestigation'], null)).toEqual([
      { name: 'Cross-investigation', text: 'hidden: needs smx.read' },
    ]);
  });

  it('reads engine instants without a zone as UTC', () => {
    expect(utcMs('2026-11-05T14:00:00')).toBe(ms('2026-11-05T14:00:00Z'));
    expect(utcMs(null)).toBeNull();
    expect(utcMs('nonsense')).toBeNull();
  });

  it('C-1: the first-loss mark sits at the engine time, with the responsible step and label', () => {
    const m = resultMarks({ attribution: a, trials, chartSymbol: 'eurusd', cutMs: null });
    expect(m.firstLoss).toEqual({
      atMs: ms('2026-11-05T14:00:00Z'),
      label: 'spread · entry filled 1.2 pips worse',
    });
    expect(m.attributionBand).toMatchObject({
      fromMs: ms('2026-11-02T00:00:00Z'),
      toMs: ms('2026-11-20T00:00:00Z'),
      clipped: false,
    });
    expect(m.ticks).toHaveLength(2);
    expect(m.trialBands.map((b) => [b.trialId, b.label])).toEqual([
      [501, 'Trial #501 · 12 trades'],
      [503, 'Trial #503 · 3 trades'],
    ]);
    expect(m.elsewhere.map((t) => t.id)).toEqual([502]);
    expect(m.hiddenByCut).toEqual([]);
  });

  it('C-2: nothing after the replay head is drawn; crossing windows are clipped to it', () => {
    const cut = ms('2026-11-08T00:00:00Z');
    const m = resultMarks({ attribution: a, trials, chartSymbol: 'EURUSD', cutMs: cut });
    expect(m.attributionBand).toMatchObject({ toMs: cut, clipped: true });
    expect(m.firstLoss?.atMs).toBe(ms('2026-11-05T14:00:00Z'));
    expect(m.ticks.map((t) => t.atMs)).toEqual([ms('2026-11-05T14:00:00Z')]);
    expect(m.trialBands.map((b) => b.trialId)).toEqual([501]);
    expect(m.trialBands[0].toMs).toBe(cut);
    expect(m.hiddenByCut).toEqual(['1 chain step', '1 trial window']);

    const early = resultMarks({
      attribution: a,
      trials,
      chartSymbol: 'EURUSD',
      cutMs: ms('2026-11-01T00:00:00Z'),
    });
    expect(early.attributionBand).toBeNull();
    expect(early.firstLoss).toBeNull();
    expect(early.ticks).toEqual([]);
    expect(early.trialBands).toEqual([]);
    expect(early.hiddenByCut).toContain('the first-loss mark');
    // Every drawn instant is at or before the cut.
    for (const cutMs of [ms('2026-11-03T00:00:00Z'), ms('2026-11-15T00:00:00Z')]) {
      const r = resultMarks({ attribution: a, trials, chartSymbol: 'EURUSD', cutMs });
      const instants = [
        r.attributionBand?.toMs,
        r.firstLoss?.atMs,
        ...r.ticks.map((t) => t.atMs),
        ...r.trialBands.map((b) => b.toMs),
      ].filter((x): x is number => x !== undefined);
      for (const x of instants) expect(x).toBeLessThanOrEqual(cutMs);
    }
  });

  it('draws nothing of an attribution on another symbol', () => {
    const m = resultMarks({ attribution: a, trials: [], chartSymbol: 'USDJPY', cutMs: null });
    expect(m.attributionBand).toBeNull();
    expect(m.firstLoss).toBeNull();
  });

  it('the cut is the replay head and a read-only selection clock, the earlier one', () => {
    const sel = { clockCutoffMs: 100 } as ChartSelection;
    expect(cutOf(null, null, false)).toBeNull();
    expect(cutOf(200, sel, false)).toBe(200);
    expect(cutOf(200, sel, true)).toBe(100);
    expect(cutOf(null, sel, true)).toBe(100);
    expect(cutOf(50, sel, true)).toBe(50);
  });

  it('C-3: goTo targets are exactly the records own fields', () => {
    expect(attributionTarget(a)).toEqual({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromMs: ms('2026-11-02T00:00:00Z'),
      toMs: ms('2026-11-20T00:00:00Z'),
      focusMs: ms('2026-11-05T14:00:00Z'),
      label: 'Attribution #41 (development data)',
    });
    expect(trialTarget(trials[1])).toEqual({
      symbol: 'GBPUSD',
      timeframe: 'H4',
      fromMs: ms('2026-10-01T00:00:00Z'),
      toMs: ms('2026-10-15T00:00:00Z'),
      focusMs: null,
      label: 'Trial #502 (development data)',
    });
    const sel: ChartSelection = {
      schema: CHART_SELECTION_SCHEMA,
      symbol: 'EURUSD',
      timeframe: 'M15',
      fromMs: 1000,
      toMs: 2000,
      priceLow: null,
      priceHigh: null,
      clockCutoffMs: 3000,
      strategyIds: [],
      note: null,
      capturedAtMs: 3000,
      digest: '0123456789abcdef',
    };
    expect(selectionTarget(sel)).toEqual({
      symbol: 'EURUSD',
      timeframe: 'M15',
      fromMs: 1000,
      toMs: 2000,
      focusMs: null,
      label: 'Selection 0123456789abcdef (development data)',
    });
    expect(trialTarget({ ...trials[0], fromMs: null })).toBeNull();
  });

  it('links the finding, stop record and closest prior, and words their absence', () => {
    const inv = {
      investigationId: 21,
      finding: { id: 150, state: 'linked' },
      stop: { id: null, state: 'withheld' },
      closestPrior: { findingId: null, summary: null, state: 'Fresh' },
    } as unknown as LabInvestigation;
    expect(investigationLinks(inv)).toEqual([
      {
        label: 'Finding',
        link: ['/research-studio/intelligence/findings', 150],
        text: 'Finding #150',
      },
      { label: 'Stop record', link: null, text: 'Stop record: withheld from you' },
      {
        label: 'Closest prior',
        link: null,
        text: 'Closest prior: none found (fresh question)',
      },
    ]);
    const other = {
      ...inv,
      finding: { id: null, state: 'none' },
      stop: { id: 7, state: 'linked' },
      closestPrior: { findingId: 88, summary: 'spread kills it', state: 'Duplicate' },
    } as unknown as LabInvestigation;
    expect(investigationLinks(other).map((l) => [l.link, l.text])).toEqual([
      [null, 'Finding: none yet'],
      [['/research-studio/intelligence/stops', 7], 'Stop record #7'],
      [
        ['/research-studio/intelligence/findings', 88],
        'Closest prior: finding #88 · spread kills it',
      ],
    ]);
    expect(labAttributionLink(a)).toEqual([
      '/research-studio/lab/investigations',
      21,
      'attribution',
    ]);
    expect(labAttributionLink({ ...a, investigationId: null })).toEqual(['/research-studio/lab']);
  });

  it('C-5: the snapshot caption carries only symbol, timeframe, window, ids, UTC time and the label', () => {
    const fields = snapshotCaption({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromMs: ms('2026-11-02T00:00:00Z'),
      toMs: ms('2026-11-20T00:00:00Z'),
      investigationId: 21,
      attributionId: 41,
      nowMs: ms('2026-12-26T09:30:00Z'),
    });
    expect(fields).toEqual([
      ['Symbol', 'EURUSD'],
      ['Timeframe', 'H1'],
      ['Window', '2026-11-02 00:00 UTC → 2026-11-20 00:00 UTC'],
      ['Investigation', '#21'],
      ['Attribution', '#41'],
      ['Taken', '2026-12-26 09:30 UTC'],
      ['Data', 'development data'],
    ]);
    const text = JSON.stringify(fields).toLowerCase();
    for (const word of [
      'account',
      'login',
      'balance',
      'equity',
      'p&l',
      'pnl',
      'profit',
      'lot',
      'position',
      'size',
    ])
      expect(text).not.toContain(word);
    expect(
      snapshotFileName({
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromMs: null,
        toMs: null,
        investigationId: 21,
        attributionId: 41,
        nowMs: ms('2026-12-26T09:30:00Z'),
      }),
    ).toBe('lab-eurusd-inv21-attr41-202612260930Z.png');
  });
});

describe('chart-lab results time projection', () => {
  it('places an instant on, between and beyond the bars', () => {
    const bars = [0, 3600_000, 7200_000, 14_400_000];
    expect(logicalOf(bars, 3600_000)).toBe(1);
    expect(logicalOf(bars, 5400_000)).toBe(1.5);
    expect(logicalOf(bars, 10_800_000)).toBe(2.5);
    expect(logicalOf(bars, -3600_000)).toBe(-1);
    expect(logicalOf(bars, 21_600_000)).toBe(3 + 7200_000 / 7200_000);
    expect(logicalOf([], 5)).toBeNull();
  });
});
