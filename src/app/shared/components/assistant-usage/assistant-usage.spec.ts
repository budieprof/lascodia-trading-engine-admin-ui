import { describe, expect, it } from 'vitest';

import {
  compactNumber,
  headlineWindow,
  percent,
  resetText,
  tierLabel,
  usageTone,
  windowText,
  type AssistantUsage,
  type AssistantUsageWindow,
} from './assistant-usage';

const day = (used: number, extra: Partial<AssistantUsageWindow> = {}): AssistantUsageWindow => ({
  window: 'day',
  tokensUsed: 120_000,
  tokensLimit: 300_000,
  callsUsed: 12,
  callsLimit: 30,
  usedFraction: used,
  resetsAtUtc: '2026-11-11T00:00:00Z',
  ...extra,
});

const usage = (extra: Partial<AssistantUsage> = {}): AssistantUsage => ({
  tenantId: 7,
  tier: 'free',
  scope: 'organisation',
  limited: true,
  daily: day(0.4),
  monthly: day(0.2, { window: 'month', resetsAtUtc: '2026-12-01T00:00:00Z' }),
  usedFraction: 0.4,
  warnFraction: 0.8,
  warning: false,
  reached: false,
  ...extra,
});

describe('assistant usage', () => {
  it('tone follows warning and reached', () => {
    expect(usageTone(usage())).toBe('ok');
    expect(usageTone(usage({ warning: true }))).toBe('warn');
    expect(usageTone(usage({ reached: true, warning: false }))).toBe('limit');
    expect(usageTone(null)).toBe('ok');
  });

  it('percent is whole and clamped', () => {
    expect(percent(0.819)).toBe(81);
    expect(percent(1.7)).toBe(100);
    expect(percent(undefined)).toBe(0);
  });

  it('numbers, windows and resets read plainly', () => {
    expect(compactNumber(1_250_000)).toBe('1.3M');
    expect(compactNumber(30_000_000)).toBe('30M');
    expect(compactNumber(850_400)).toBe('850k');
    expect(windowText(day(0.4))).toBe('120k / 300k tokens · 12 / 30 calls');
    expect(windowText(day(0, { tokensLimit: null, callsLimit: null }))).toContain('no limit');
    expect(resetText(day(0.4))).toBe('resets 00:00 UTC');
    expect(resetText(day(0.4, { window: 'month', resetsAtUtc: '2026-12-01T00:00:00Z' }))).toBe(
      'resets 1 Dec',
    );
    expect(tierLabel('ai-add-on')).toBe('AI add-on');
  });

  it('the headline is the reached window, else the fullest', () => {
    const month = day(1, { window: 'month', resetsAtUtc: '2026-12-01T00:00:00Z' });
    expect(headlineWindow(usage({ daily: day(1), monthly: month })).window).toBe('month');
    expect(
      headlineWindow(usage({ daily: day(0.9), monthly: day(0.1, { window: 'month' }) })).window,
    ).toBe('day');
    expect(headlineWindow(usage({ monthly: null })).window).toBe('day');
  });
});
