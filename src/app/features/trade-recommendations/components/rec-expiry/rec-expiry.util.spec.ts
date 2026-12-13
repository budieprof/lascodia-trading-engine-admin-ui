import { describe, expect, it } from 'vitest';
import type { RecExpiryDto } from '../../trade-recommendations.types';
import { currentExpiry, manualWindowOpen, HOUR } from './rec-expiry.util';

const at = (hour: number) => new Date(hour * HOUR).toISOString();
const manual = {
  kind: 'card' as const,
  fromUtc: at(0),
  atUtc: at(48),
  refId: null,
  title: '',
  detail: '',
};
const watch = { ...manual, kind: 'monitor' as const, refId: 12, atUtc: at(72) };
const card: RecExpiryDto = {
  state: 'counting',
  binding: manual,
  others: [watch],
  manualDeadlineUtc: at(48),
};

describe('watch and manual deadlines', () => {
  it('keeps a longer watch visible after manual filing closes', () => {
    expect(manualWindowOpen(card, 48 * HOUR - 1)).toBe(true);
    expect(manualWindowOpen(card, 48 * HOUR)).toBe(false);
    expect(currentExpiry(card, 50 * HOUR).binding).toEqual(watch);
    expect(currentExpiry(card, 72 * HOUR).state).toBe('ended');
  });
  it('allows manual filing after a shorter watch expires', () => {
    const early = { ...card, binding: { ...watch, atUtc: at(12) }, others: [manual] };
    expect(manualWindowOpen(early, 13 * HOUR)).toBe(true);
    expect(currentExpiry(early, 13 * HOUR).binding).toEqual(manual);
  });
  it('ends both routes at the plan deadline', () => {
    const planned = {
      ...card,
      binding: { ...manual, kind: 'plan' as const, atUtc: at(12) },
      others: [manual, watch],
    };
    expect(manualWindowOpen(planned, 12 * HOUR)).toBe(false);
    expect(currentExpiry(planned, 12 * HOUR).state).toBe('ended');
  });
});
