import { describe, expect, it } from 'vitest';

import { docFacts } from './ri-doc';

describe('ri-doc — engine documents as facts', () => {
  it('puts known keys first with labels and units, then the rest spaced', () => {
    const f = docFacts({ extra: 2, minTrades: 30, nested: { a: 1 } }, [
      { key: 'minTrades', label: 'Minimum trades', unit: 'trades' },
    ]);
    expect(f[0]).toEqual(
      expect.objectContaining({ label: 'Minimum trades', value: '30', unit: 'trades' }),
    );
    expect(f.map((x) => x.label)).toEqual(['Minimum trades', 'Extra', 'Nested']);
    expect(f[2].value).toBe('1 field (see As recorded)');
  });

  it('a null is not recorded, never 0; booleans read yes / no', () => {
    const f = docFacts({ a: null, b: false });
    expect(f[0].value).toBeNull();
    expect(f[0].empty).toBe('not recorded');
    expect(f[1].value).toBe('no');
  });

  it('a scalar document is one fact; nothing for an absent one', () => {
    expect(docFacts('text')).toHaveLength(1);
    expect(docFacts(null)).toEqual([]);
  });
});
