import { describe, expect, it } from 'vitest';

import type {
  FreshnessBucket,
  ResearchExposure,
} from '../../../research-studio/intelligence/types/ri.types';
import {
  exposureBands,
  freshnessStrip,
  freshnessWord,
  logicalAt,
  nextMonthStartMs,
  readWindow,
  utcMs,
  zoneShiftMs,
} from './overlay-geometry';

const bucket = (over: Partial<FreshnessBucket> = {}): FreshnessBucket => ({
  periodStart: '2026-10-01T00:00:00Z',
  timeframe: 'H1',
  family: 'direction:intraday',
  state: 'DevelopmentUsed',
  trialCount: 3,
  inheritedTrialCount: 2,
  effectiveTrialCount: 5,
  exposureCount: 4,
  confirmationSpent: false,
  spentBy: null,
  spentAtUtc: null,
  lowerBound: false,
  stored: true,
  ...over,
});

const row = (over: Partial<ResearchExposure> = {}): ResearchExposure => ({
  id: 1,
  producerKind: 'Backtest',
  producerKey: 'bt:1',
  actorKind: 'Person',
  actorId: 'u1',
  mandateId: null,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2026-10-01T00:00:00Z',
  toUtc: '2026-10-15T00:00:00Z',
  outcomeFamily: 'direction:intraday',
  familyCatalogVersion: 1,
  trialCount: 12,
  outcomesVisible: true,
  purpose: 'Development',
  occurredAtUtc: '2026-11-01T00:00:00Z',
  recordedAtUtc: '2026-11-01T00:00:00Z',
  registered: false,
  registrationId: null,
  backfilled: false,
  sourceRef: null,
  details: null,
  ...over,
});

const T = (iso: string) => Date.parse(iso);

describe('chart-lab overlays geometry (P2-D)', () => {
  it('reads engine times as UTC, with or without a zone', () => {
    expect(utcMs('2026-10-01T00:00:00Z')).toBe(T('2026-10-01T00:00:00Z'));
    expect(utcMs('2026-10-01T00:00:00')).toBe(T('2026-10-01T00:00:00Z'));
    expect(utcMs('2026-10-01T02:00:00+02:00')).toBe(T('2026-10-01T00:00:00Z'));
    expect(utcMs(null)).toBeNull();
    expect(utcMs('nonsense')).toBeNull();
    expect(nextMonthStartMs(T('2026-12-15T00:00:00Z'))).toBe(T('2027-01-01T00:00:00Z'));
  });

  it('reads up to the replay head, never past it', () => {
    const range = { fromMs: 100, toMs: 500 };
    expect(readWindow(range, null)).toEqual(range);
    expect(readWindow(range, 300)).toEqual({ fromMs: 100, toMs: 300 });
    expect(readWindow(range, 50)).toBeNull();
    expect(readWindow(null, null)).toBeNull();
  });

  it('D-3: freshness cells are the engine buckets as sent, one lane per timeframe and family, cut at the head', () => {
    const buckets = [
      bucket(),
      bucket({ periodStart: '2026-11-01T00:00:00Z', state: 'Spent', confirmationSpent: true }),
      bucket({
        periodStart: '2026-10-01T00:00:00Z',
        family: 'volatility:swing',
        state: 'Untouched',
        effectiveTrialCount: 0,
        lowerBound: true,
      }),
      bucket({ periodStart: '2026-12-01T00:00:00Z' }),
    ];
    const all = freshnessStrip(buckets, null);
    expect(all.lanes).toEqual(['H1 · direction:intraday', 'H1 · volatility:swing']);
    expect(all.cells.map((c) => [c.state, c.trials])).toEqual([
      ['DevelopmentUsed', 5],
      ['Spent', 5],
      ['Untouched', 0],
      ['DevelopmentUsed', 5],
    ]);
    expect(all.cells[0]).toMatchObject({
      fromMs: T('2026-10-01T00:00:00Z'),
      toMs: T('2026-11-01T00:00:00Z'),
      clipped: false,
    });
    expect(all.cells[1].confirmationSpent).toBe(true);
    expect(all.cells[2].lowerBound).toBe(true);

    const head = T('2026-11-10T00:00:00Z');
    const cut = freshnessStrip(buckets, head);
    expect(cut.cells).toHaveLength(3);
    expect(cut.cells[1]).toMatchObject({ toMs: head, clipped: true });
    expect(cut.cells.every((c) => c.toMs <= head)).toBe(true);
  });

  it('words freshness in the engine’s terms', () => {
    expect(freshnessWord('Untouched', 0)).toBe('Untouched');
    expect(freshnessWord('DevelopmentUsed', 1)).toBe('Development used (1 trial)');
    expect(freshnessWord('DevelopmentUsed', 7)).toBe('Development used (7 trials)');
    expect(freshnessWord('Spent', 30)).toBe('Spent');
  });

  it('D-3: bands are the engine windows with its trial counts; recorded-after-head rows dropped, windows clipped', () => {
    const rows = [
      row({ id: 1 }),
      row({
        id: 2,
        fromUtc: '2026-10-10T00:00:00Z',
        toUtc: '2026-12-01T00:00:00Z',
        trialCount: 3,
        producerKind: 'LaboratoryTrial',
      }),
      row({ id: 3, recordedAtUtc: '2026-12-20T00:00:00Z' }),
      row({
        id: 4,
        fromUtc: '2026-11-20T00:00:00Z',
        toUtc: '2026-11-25T00:00:00Z',
        recordedAtUtc: '2026-11-01T00:00:00Z',
      }),
    ];
    const free = exposureBands(rows, null);
    expect(free.bands.map((b) => [b.id, b.fromMs, b.toMs, b.trialCount, b.producerKind])).toEqual([
      [1, T('2026-10-01T00:00:00Z'), T('2026-10-15T00:00:00Z'), 12, 'Backtest'],
      [3, T('2026-10-01T00:00:00Z'), T('2026-10-15T00:00:00Z'), 12, 'Backtest'],
      [2, T('2026-10-10T00:00:00Z'), T('2026-12-01T00:00:00Z'), 3, 'LaboratoryTrial'],
      [4, T('2026-11-20T00:00:00Z'), T('2026-11-25T00:00:00Z'), 12, 'Backtest'],
    ]);

    const head = T('2026-11-15T00:00:00Z');
    const cut = exposureBands(rows, head);
    expect(cut.droppedAfterCut).toBe(2); // #3 recorded after the head, #4 starts after it
    expect(cut.bands.map((b) => b.id).sort()).toEqual([1, 2]);
    const b2 = cut.bands.find((b) => b.id === 2)!;
    expect(b2).toMatchObject({ toMs: head, clipped: true });
    expect(cut.bands.every((b) => b.toMs <= head)).toBe(true);
  });

  it('stacks overlapping windows and counts the ones that do not fit', () => {
    const rows = [1, 2, 3].map((id) => row({ id }));
    const l = exposureBands(rows, null, 2);
    expect(l.bands.map((b) => b.lane)).toEqual([0, 1]);
    expect(l.overflow).toBe(1);
    const seq = exposureBands(
      [
        row({ id: 1 }),
        row({ id: 2, fromUtc: '2026-10-15T00:00:00Z', toUtc: '2026-10-20T00:00:00Z' }),
      ],
      null,
    );
    expect(seq.bands.map((b) => b.lane)).toEqual([0, 0]);
  });

  it('places a UTC instant between plotted bars through the display-zone shift', () => {
    const shift = 3_600_000; // display zone UTC+1
    const utcBars = [0, 3600, 7200, 10800].map((s) => s * 1000 + 1_000_000_000_000);
    const seconds = utcBars.map((ms) => (ms + shift) / 1000);
    expect(zoneShiftMs(seconds, 1.3, utcBars[1])).toBe(shift);
    expect(logicalAt(seconds, shift, utcBars[2])).toBe(2);
    expect(logicalAt(seconds, shift, utcBars[1] + 1_800_000)).toBeCloseTo(1.5);
    expect(logicalAt(seconds, shift, utcBars[3] + 3_600_000)).toBeCloseTo(4);
    expect(logicalAt(seconds, shift, utcBars[0] - 3_600_000)).toBeCloseTo(-1);
    expect(logicalAt([1], 0, 0)).toBeNull();
    expect(zoneShiftMs(seconds, 0, null)).toBe(0);
  });
});
