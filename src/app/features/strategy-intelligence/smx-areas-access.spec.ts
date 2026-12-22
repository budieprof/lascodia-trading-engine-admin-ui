import { describe, expect, it } from 'vitest';

import { REALTIME_EVENTS } from '@core/realtime/realtime.service';
import { canSee, type AccessSubject } from '@core/auth/route-access';
import { NAV_GROUPS } from '../../layout/sidebar/nav-items';

import { EXECUTION_INTELLIGENCE_ROUTES } from './execution/execution.routes';
import { FEATURE_CATALOGUE_ROUTES } from './features/features.routes';

/** SX-3 feature catalogue and SX-5 execution intelligence: routes, permissions, sidebar entries and hub methods. */
const who = (keys: readonly string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: false,
});

describe('SX-3 / SX-5 access', () => {
  it('every read is smx.read; declaring a feature needs smx.manage', () => {
    for (const p of [
      '/strategy-intelligence/features',
      '/strategy-intelligence/features/entries/12',
      '/strategy-intelligence/features/evaluations/4',
      '/strategy-intelligence/execution',
      '/strategy-intelligence/execution/chains/900',
      '/strategy-intelligence/execution/divergences/3',
    ]) {
      expect(canSee(p, who(['smx.read'])), p).toBe(true);
      expect(canSee(p, who(['intel.read', 'portfolio.read'])), p).toBe(false);
    }
    expect(canSee('/strategy-intelligence/features/declare', who(['smx.read']))).toBe(false);
    expect(canSee('/strategy-intelligence/features/declare', who(['smx.read', 'smx.manage']))).toBe(
      true,
    );
  });

  it('the sidebar offers both areas', () => {
    const items = NAV_GROUPS.flatMap((g) => g.items);
    expect(items.find((i) => i.route === '/strategy-intelligence/features')?.label).toBe(
      'Feature catalogue',
    );
    expect(items.find((i) => i.route === '/strategy-intelligence/execution')?.label).toBe(
      'Execution intelligence',
    );
  });

  it('both areas are routed behind a shell, and their hub methods are registered', () => {
    expect(FEATURE_CATALOGUE_ROUTES[0].children?.length).toBeGreaterThan(0);
    expect(EXECUTION_INTELLIGENCE_ROUTES[0].children?.length).toBeGreaterThan(0);
    expect(REALTIME_EVENTS as readonly string[]).toContain('smxFeatureActivity');
    expect(REALTIME_EVENTS as readonly string[]).toContain('smxExecutionActivity');
  });
});
