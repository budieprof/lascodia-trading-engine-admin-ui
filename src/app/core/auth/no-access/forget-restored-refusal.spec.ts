import { describe, expect, it, vi } from 'vitest';

import { forgetRestoredRefusal } from './no-access-page.component';

/**
 * Security review 2026-12-22: the refusal page is shown with `browserUrl` = the page asked for, and the router keeps its
 * own URL (`/no-access?…`) in the history entry as `ɵrouterUrl`. On a reload (or Back/Forward to that entry) Angular
 * re-opened `/no-access` instead of re-checking the page in the address bar, so a refusal outlived a grant and a change
 * of person. The page now drops that field from its entry.
 */
describe('forgetRestoredRefusal', () => {
  it('drops the router URL from the refusal entry and keeps the rest of the state', () => {
    const h = {
      state: {
        navigationId: 3,
        ɵrouterPageId: 2,
        ɵrouterUrl: '/no-access?from=%2Fportfolio-intelligence&need=portfolio.read',
      },
      replaceState: vi.fn(),
    };
    forgetRestoredRefusal(h);
    expect(h.replaceState).toHaveBeenCalledWith({ navigationId: 3, ɵrouterPageId: 2 }, '');
  });

  it('leaves an entry without one alone', () => {
    const h = { state: { navigationId: 3 }, replaceState: vi.fn() };
    forgetRestoredRefusal(h);
    forgetRestoredRefusal({ state: null, replaceState: h.replaceState });
    forgetRestoredRefusal(undefined);
    expect(h.replaceState).not.toHaveBeenCalled();
  });
});
