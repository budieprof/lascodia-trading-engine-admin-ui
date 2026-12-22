import { describe, expect, it } from 'vitest';

import {
  fallbackMarker,
  lastDataText,
  rowStatus,
  staleSeriesText,
  fmtAgo,
  fmtMs,
  fmtOffset,
  sortRows,
  statusLabel,
  statusTone,
  summaryText,
} from './feed-health.logic';
import type { FeedHealthSymbolRow } from './feed-health.types';

const row = (symbol: string, status: FeedHealthSymbolRow['status']): FeedHealthSymbolRow => ({
  symbol,
  status,
  reason: null,
  marketOpen: true,
  expected: true,
  excluded: false,
  lastReceivedUtc: null,
  secondsSinceLast: null,
  instanceId: null,
  sources: 1,
  cadenceSamples: 0,
  cadenceP50Ms: null,
  cadenceP95Ms: null,
  cadenceMaxMs: null,
  delayP50Ms: null,
  delayP95Ms: null,
  delayMaxMs: null,
});

describe('feed health logic', () => {
  it('puts what needs attention first, then by symbol', () => {
    const sorted = sortRows([
      row('USDJPY', 'ok'),
      row('XAGUSD', 'idle'),
      row('GBPUSD', 'stale'),
      row('EURUSD', 'ok'),
      row('NAS100', 'closed'),
      row('AUDUSD', 'slow'),
    ]);
    expect(sorted.map((r) => r.symbol)).toEqual([
      'GBPUSD',
      'AUDUSD',
      'EURUSD',
      'USDJPY',
      'NAS100',
      'XAGUSD',
    ]);
  });

  it('labels and tones every status', () => {
    expect(statusLabel('stale')).toBe('Stale');
    expect(statusLabel('weird')).toBe('weird');
    expect(statusTone('ok')).toBe('ok');
    expect(statusTone('slow')).toBe('warn');
    expect(statusTone('stale')).toBe('bad');
    expect(statusTone('closed')).toBe('');
  });

  it('formats milliseconds at a readable scale', () => {
    expect(fmtMs(null)).toBe('—');
    expect(fmtMs(247)).toBe('247 ms');
    expect(fmtMs(1500)).toBe('1.5 s');
    expect(fmtMs(42_000)).toBe('42 s');
    expect(fmtMs(180_000)).toBe('3.0 min');
    expect(fmtMs(7_200_000)).toBe('2.0 h');
  });

  it('formats ages and clock offsets', () => {
    expect(fmtAgo(null)).toBe('never');
    expect(fmtAgo(0.3)).toBe('just now');
    expect(fmtAgo(45)).toBe('45 s ago');
    expect(fmtAgo(600)).toBe('10 min ago');
    expect(fmtOffset(null, false)).toBe('—');
    expect(fmtOffset(40, false)).toBe('+40 ms');
    expect(fmtOffset(-7_200_000, true)).toBe('−2.0 h (clock skew)');
  });

  it('summarises only the statuses present', () => {
    expect(summaryText({ ok: 25, slow: 0, stale: 2, closed: 0, idle: 1 })).toBe(
      '25 ok · 2 stale · 1 idle',
    );
  });

  it('words the live-price fallback marker (engine 2026-12-14)', () => {
    expect(fallbackMarker({})).toBeNull();
    expect(fallbackMarker({ onFallback: false, fallbackSourceId: 'mt5-x' })).toBeNull();
    expect(
      fallbackMarker({
        onFallback: true,
        fallbackSourceId: 'mt5-x',
        fallbackSinceUtc: '2026-12-14T18:05:10',
      }),
    ).toEqual({
      serving: true,
      label: 'On fallback',
      detail: 'live prices from mt5-x since 18:05:10 UTC',
    });
    expect(fallbackMarker({ onFallback: true, fallbackSourceId: null })?.serving).toBe(false);
    expect(summaryText({ ok: 3, slow: 0, stale: 1, closed: 0, idle: 0, onFallback: 1 })).toBe(
      '3 ok · 1 stale · 1 on fallback',
    );
  });

  it('shows stale-skipped symbols as their own neutral state, last (engine 2026-12-16)', () => {
    const base = {
      reason: null,
      marketOpen: true,
      expected: false,
      excluded: false,
      lastReceivedUtc: null,
      secondsSinceLast: null,
      instanceId: null,
      sources: 0,
      cadenceSamples: 0,
      cadenceP50Ms: null,
      cadenceP95Ms: null,
      cadenceMaxMs: null,
      delayP50Ms: null,
      delayP95Ms: null,
      delayMaxMs: null,
    };
    const skipped = {
      ...base,
      symbol: 'AUDNZD',
      status: 'idle' as const,
      staleSkipped: true,
      lastDataUtc: '2026-06-03T10:00:00',
    };
    const idle = { ...base, symbol: 'ZARJPY', status: 'idle' as const };
    const live = { ...base, symbol: 'USDNGN', status: 'ok' as const, staleSeries: ['H4', 'D1'] };
    expect(sortRows([skipped, idle, live]).map((r) => r.symbol)).toEqual([
      'USDNGN',
      'ZARJPY',
      'AUDNZD',
    ]);
    expect(rowStatus(skipped)).toEqual({
      label: 'Stale, skipped',
      tone: 'skip',
      key: 'stale-skipped',
    });
    expect(rowStatus(idle)).toEqual({ label: 'Idle', tone: '', key: 'idle' });
    expect(rowStatus({ ...idle, status: 'stale' }).tone).toBe('bad');
    expect(lastDataText(skipped)).toBe('last data 2026-06-03');
    expect(lastDataText(idle)).toBeNull();
    expect(staleSeriesText(live)).toBe('H4, D1 skipped (stale)');
    expect(staleSeriesText(skipped)).toBeNull();
    // The engine counts skipped symbols as idle too: the summary names them once.
    expect(summaryText({ ok: 20, slow: 0, stale: 0, closed: 0, idle: 15, staleSkipped: 14 })).toBe(
      '20 ok · 1 idle · 14 stale, skipped',
    );
  });
});
