import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { LIVE_ORDER_EDITING_FLAG, allowedEditAccounts, demoOnlyProblem } from './live-order-edit';

/**
 * The shipped switch (public/config.json): on for the Demo week (D5) for the three accounts confirmed Demo in the
 * production database — 17 (MetaQuotes-Demo), 24 and 26 (Exness Trial9 / Trial10). Account 27 is Real and must never be
 * listed; any account not listed is refused.
 */
const config = JSON.parse(readFileSync(resolve(process.cwd(), 'public/config.json'), 'utf8')) as {
  featureFlags: Record<string, unknown>;
};
const rule = config.featureFlags[LIVE_ORDER_EDITING_FLAG] as {
  enabled: boolean;
  accounts: number[];
};
const allowed = allowedEditAccounts(rule);

describe('shipped chart-live-order-editing switch', () => {
  it('is on for exactly the three confirmed Demo accounts', () => {
    expect(rule.enabled).toBe(true);
    expect([...allowed].sort((a, b) => a - b)).toEqual([17, 24, 26]);
  });

  it('refuses account 27 (Real) whatever type the list reports, and never lists it', () => {
    expect(allowed.has(27)).toBe(false);
    expect(demoOnlyProblem({ id: 27, name: 'Real 27', type: 'Real' }, allowed)).toContain(
      'not enabled',
    );
    expect(demoOnlyProblem({ id: 27, name: 'Real 27', type: 'Demo' }, allowed)).toContain(
      'not enabled',
    );
  });

  it('refuses any unlisted account, and a listed account that is not Demo', () => {
    for (const id of [1, 18, 25, 28, 71, 999])
      expect(demoOnlyProblem({ id, name: null, type: 'Demo' }, allowed)).toContain('not enabled');
    expect(demoOnlyProblem({ id: 24, name: 'Trial9', type: 'Real' }, allowed)).toContain(
      'limited to Demo',
    );
    expect(demoOnlyProblem({ id: 24, name: 'Trial9', type: null }, allowed)).toContain(
      'account list',
    );
    for (const id of [17, 24, 26])
      expect(demoOnlyProblem({ id, name: null, type: 'Demo' }, allowed)).toBeNull();
  });
});
