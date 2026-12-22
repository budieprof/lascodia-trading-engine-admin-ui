import { describe, expect, it } from 'vitest';

import { subStageNote } from './sub-stage';

describe('subStageNote (EA 8.47.318 / 8.47.319 retry sub-stages)', () => {
  it('labels Retry.HttpErrors as a retry with its attempt and cause, not a rejection', () => {
    const n = subStageNote(
      'Retry.HttpErrors',
      '{"httpCode":429,"errorCategory":3,"kind":"RateLimited","attempt":2,"maxAttempts":10}',
    );
    expect(n).not.toBeNull();
    expect(n!.label).toBe('Retrying 2/10');
    expect(n!.tone).toBe('warn');
    expect(n!.detail).toMatch(/rate limited \(429\), HTTP 429/);
    expect(n!.detail).toMatch(/not a rejection/);
  });

  it('copes with missing or broken metadata', () => {
    expect(subStageNote('Retry.HttpErrors', null)!.label).toBe('Retrying');
    expect(subStageNote('Retry.HttpErrors', '{not json')!.label).toBe('Retrying');
    expect(
      subStageNote('Retry.HttpErrors', '{"kind":"CycleBudget","httpCode":-2}')!.detail,
    ).toMatch(/per-cycle request budget\)/);
  });

  it('labels a give-up as final', () => {
    const n = subStageNote(
      'GiveUp.HttpErrors',
      '{"consecErrors":10,"httpCode":503,"kind":"EngineServer"}',
    );
    expect(n).toMatchObject({ label: 'Gave up', tone: 'bad' });
    expect(n!.detail).toMatch(/after 10 transient failures/);
  });

  it('leaves ordinary rejection sub-stages alone', () => {
    expect(subStageNote('SafetyGate.GlobalCB', '{}')).toBeNull();
    expect(subStageNote('Staleness')).toBeNull();
    expect(subStageNote(null)).toBeNull();
  });
});
