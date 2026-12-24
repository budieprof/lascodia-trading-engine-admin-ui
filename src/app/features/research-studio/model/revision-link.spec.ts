import { describe, expect, it } from 'vitest';

import { linkedRevisionOf, linkedRevisionPresent } from './revision-link';

describe('Studio revision deep link (?revision=)', () => {
  it('reads a positive revision id and ignores anything else', () => {
    expect(linkedRevisionOf('3')).toBe(3);
    expect(linkedRevisionOf('0')).toBeNull();
    expect(linkedRevisionOf('-3')).toBeNull();
    expect(linkedRevisionOf('03')).toBeNull();
    expect(linkedRevisionOf('abc')).toBeNull();
    expect(linkedRevisionOf(null)).toBeNull();
    expect(linkedRevisionOf(undefined)).toBeNull();
    expect(linkedRevisionOf('99999999999999999')).toBeNull();
  });

  it('marks a row only when the study has that revision', () => {
    const revs = [{ id: 3 }, { id: 5 }];
    expect(linkedRevisionPresent(revs, 3)).toBe(true);
    expect(linkedRevisionPresent(revs, 4)).toBe(false);
    expect(linkedRevisionPresent(revs, null)).toBe(false);
    expect(linkedRevisionPresent(null, 3)).toBe(false);
  });
});
