import { describe, expect, it } from 'vitest';

import { capText, queryOf, readInt, readStr, showingText } from './ri-url';

describe('ri-url — list state in the URL', () => {
  it('drops empty values so a merge clears them', () => {
    expect(queryOf({ page: 2, status: '', q: undefined, on: false, kind: 'x' })).toEqual({
      page: 2,
      status: null,
      q: null,
      on: null,
      kind: 'x',
    });
  });

  it('reads positive integers and strings', () => {
    expect(readInt({ page: '3' }, 'page', 1)).toBe(3);
    expect(readInt({ page: '-1' }, 'page', 1)).toBe(1);
    expect(readInt({}, 'id')).toBeNull();
    expect(readStr({ s: 'Open' }, 's')).toBe('Open');
  });

  it('says how much a page shows of what', () => {
    expect(showingText(2, 20, 20, 132)).toBe('Showing 21–40 of 132');
    expect(showingText(1, 20, 0, 0)).toBe('None');
    expect(capText(20, 20, 'forecasts')).toContain('at most 20');
    expect(capText(3, 20)).toBeNull();
  });
});
