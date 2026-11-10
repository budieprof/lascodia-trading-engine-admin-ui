import { describe, expect, it } from 'vitest';
import {
  fireRateText,
  originWord,
  authorWord,
  unhealthyBanner,
  watchHealthOf,
} from './watch-health';

const base = {
  status: 'Active',
  scriptHealth: null as string | null,
  scriptHealthReason: null as string | null,
  scriptHealthSinceUtc: null as string | null,
  scriptLastEvalAtUtc: null as string | null,
  scriptFallbackSinceUtc: null as string | null,
};

describe('watchHealthOf', () => {
  it('says nothing for a healthy, unjudged or finished watch', () => {
    expect(watchHealthOf({ ...base, scriptHealth: 'Healthy' })).toBeNull();
    expect(watchHealthOf(base)).toBeNull();
    expect(watchHealthOf({ ...base, status: 'Expired', scriptHealth: 'Broken' })).toBeNull();
  });

  it('marks a broken watch, with the reason and the last good reading', () => {
    const v = watchHealthOf({
      ...base,
      scriptHealth: 'Broken',
      scriptHealthReason: 'script error: runtime error',
      scriptHealthSinceUtc: '2026-11-10T09:00:00Z',
      scriptLastEvalAtUtc: '2026-11-10T07:00:00Z',
    })!;
    expect(v.label).toBe('Script broken');
    expect(v.tone).toBe('bad');
    expect(v.reason).toContain('runtime error');
    expect(v.title).toContain('Last good script reading: 2026-11-10 07:00Z');
    expect(v.title).toContain('will not fire');
  });

  it('marks a degraded watch and one running on its fallback', () => {
    expect(watchHealthOf({ ...base, scriptHealth: 'Degraded' })!.tone).toBe('warn');
    const f = watchHealthOf({
      ...base,
      scriptHealth: 'Broken',
      scriptFallbackSinceUtc: '2026-11-10T09:30:00Z',
    })!;
    expect(f.label).toBe('On fallback');
    expect(f.onFallback).toBe(true);
    expect(f.title).toContain('plain price condition');
  });
});

describe('unhealthyBanner', () => {
  it('is null when every Pine watch is healthy', () => {
    expect(unhealthyBanner({ unhealthyScriptWatches: 0, scriptWatchesOnFallback: 0 })).toBeNull();
    expect(unhealthyBanner(null)).toBeNull();
  });

  it('counts unhealthy and fallback watches', () => {
    expect(unhealthyBanner({ unhealthyScriptWatches: 2 })).toContain(
      '2 Pine watches are not healthy',
    );
    expect(unhealthyBanner({ unhealthyScriptWatches: 1, scriptWatchesOnFallback: 1 })).toContain(
      '1 is running on the plain price condition',
    );
  });
});

describe('author stats words', () => {
  it('renders the fire rate and the names', () => {
    expect(fireRateText({ created: 10, fireRate: 0.42 })).toBe('42%');
    expect(fireRateText({ created: 0, fireRate: null })).toBe('—');
    expect(originWord('patient-trader')).toBe('Patient Trader');
    expect(authorWord('synthesized')).toBe('engine-written script');
  });
});
