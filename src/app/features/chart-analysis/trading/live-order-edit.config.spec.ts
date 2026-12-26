import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  LIVE_ORDER_EDITING_FLAG,
  allowedEditAccounts,
  allowedRealAccounts,
  demoOnlyProblem,
} from './live-order-edit';

/**
 * The shipped switch (public/config.json). Demo accounts 17 (MetaQuotes-Demo), 24 and 26 (Exness Trial9 / Trial10) are
 * enabled as Demo; account 27 is enabled as a REAL account by the owner's decision of 2026-12-26 and passes only while
 * the account list says Real. Every other account is refused.
 */
const config = JSON.parse(readFileSync(resolve(process.cwd(), 'public/config.json'), 'utf8')) as {
  featureFlags: Record<string, unknown>;
};
const rule = config.featureFlags[LIVE_ORDER_EDITING_FLAG] as {
  enabled: boolean;
  accounts: number[];
  realAccounts: number[];
};
const demo = allowedEditAccounts(rule);
const real = allowedRealAccounts(rule);
const gate = (id: number, type: string | null) =>
  demoOnlyProblem({ id, name: null, type }, demo, real);

describe('shipped chart-live-order-editing switch', () => {
  it('lists exactly Demo 17, 24, 26 and Real 27', () => {
    expect(rule.enabled).toBe(true);
    expect([...demo].sort((a, b) => a - b)).toEqual([17, 24, 26]);
    expect([...real]).toEqual([27]);
    expect(demo.has(27)).toBe(false);
  });

  it('passes 27 only as Real; a Demo or unknown list type for 27 is refused', () => {
    expect(gate(27, 'Real')).toBeNull();
    expect(gate(27, 'Demo')).toContain('mismatch means something is wrong');
    expect(gate(27, null)).toContain('account list');
    expect(gate(27, 'Contest')).toContain('enabled as a real account');
  });

  it('refuses 18, 19 and any unlisted Real account, and a listed Demo account that reads Real', () => {
    for (const id of [18, 19, 25, 28, 71, 999]) {
      expect(gate(id, 'Real')).toContain('not enabled');
      expect(gate(id, 'Demo')).toContain('not enabled');
    }
    expect(gate(24, 'Real')).toContain('limited to Demo');
    for (const id of [17, 24, 26]) expect(gate(id, 'Demo')).toBeNull();
  });
});
