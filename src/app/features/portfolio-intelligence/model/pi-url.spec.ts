import { describe, expect, it, vi } from 'vitest';
import { convertToParamMap, type ActivatedRoute, type Router } from '@angular/router';

import { queryId, queryPage, queryText, writeQuery } from './pi-url';

function route(q: Record<string, string>): ActivatedRoute {
  return { snapshot: { queryParamMap: convertToParamMap(q) } } as unknown as ActivatedRoute;
}

describe('pi-url — filters live in the query string', () => {
  it('reads text, ids and pages defensively', () => {
    const r = route({ accountId: '7', status: ' Held ', page: '3', bad: 'x7', zero: '0' });
    expect(queryText(r, 'status')).toBe('Held');
    expect(queryText(r, 'missing')).toBe('');
    expect(queryId(r, 'accountId')).toBe(7);
    expect(queryId(r, 'bad')).toBeNull();
    expect(queryId(r, 'zero')).toBeNull();
    expect(queryPage(r)).toBe(3);
    expect(queryPage(route({ page: 'abc' }))).toBe(1);
  });

  it('writes with merge + replaceUrl; blanks and page 1 drop their key', () => {
    const navigate = vi.fn().mockResolvedValue(true);
    const router = { navigate } as unknown as Router;
    const r = route({});
    writeQuery(router, r, { accountId: 7, status: '', page: 1, kind: null, q: 'x' });
    expect(navigate).toHaveBeenCalledWith([], {
      relativeTo: r,
      queryParams: { accountId: '7', status: null, page: null, kind: null, q: 'x' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });
});
