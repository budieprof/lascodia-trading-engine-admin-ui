import { describe, expect, it } from 'vitest';
import { fractionIntoBar } from './trade-link-renderer';

describe('fractionIntoBar', () => {
  it('places an instant by how far into its bar it fell, clamped to the bar', () => {
    const open = Date.parse('2026-12-03T09:45:00Z');
    const close = Date.parse('2026-12-03T10:00:00Z');
    expect(fractionIntoBar(open, close, Date.parse('2026-12-03T09:53:00Z'))).toBeCloseTo(8 / 15);
    expect(fractionIntoBar(open, close, Date.parse('2026-12-03T09:58:00Z'))).toBeCloseTo(13 / 15);
    expect(fractionIntoBar(open, close, close + 1)).toBe(1);
    expect(fractionIntoBar(open, open, open)).toBe(0.5);
  });
});
