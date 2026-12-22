import { describe, expect, it } from 'vitest';

import { REALTIME_EVENTS } from '@core/realtime/realtime.service';
import { canSee, type AccessSubject } from '@core/auth/route-access';
import { NAV_GROUPS } from '../../layout/sidebar/nav-items';

import { EXECUTION_INTELLIGENCE_ROUTES } from './execution/execution.routes';
import { FEATURE_CATALOGUE_ROUTES } from './features/features.routes';
import { STRATEGY_DOSSIER_ROUTES } from './dossier/dossier.routes';
import { CROSS_INVESTIGATION_ROUTES } from './investigations/investigations.routes';
import { MARKET_INTELLIGENCE_ROUTES } from './market/market.routes';
import { findPage } from '@shared/navigation/page-catalog';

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
      '/strategy-intelligence/dossier',
      '/strategy-intelligence/dossier/strategies/42',
      '/strategy-intelligence/dossier/rehabilitations/5',
    ]) {
      expect(canSee(p, who(['smx.read'])), p).toBe(true);
      expect(canSee(p, who(['intel.read', 'portfolio.read'])), p).toBe(false);
    }
    expect(canSee('/strategy-intelligence/features/declare', who(['smx.read']))).toBe(false);
    expect(canSee('/strategy-intelligence/features/declare', who(['smx.read', 'smx.manage']))).toBe(
      true,
    );
  });

  it('SX-4: proposing a rehabilitation (a NEW paused draft) needs smx.manage; the dossier has its sidebar entry and hub method', () => {
    expect(
      canSee('/strategy-intelligence/dossier/rehabilitations/propose', who(['smx.read'])),
    ).toBe(false);
    expect(
      canSee(
        '/strategy-intelligence/dossier/rehabilitations/propose',
        who(['smx.read', 'smx.manage']),
      ),
    ).toBe(true);
    const items = NAV_GROUPS.flatMap((g) => g.items);
    expect(items.find((i) => i.route === '/strategy-intelligence/dossier')?.label).toBe(
      'Strategy dossier',
    );
    expect(REALTIME_EVENTS as readonly string[]).toContain('smxStrategyActivity');
    expect(STRATEGY_DOSSIER_ROUTES[0].children?.length).toBeGreaterThan(0);
  });

  it('SX-6: investigations are smx.read, asking needs smx.manage, the sidebar offers them', () => {
    expect(canSee('/strategy-intelligence/investigations/12', who(['smx.read']))).toBe(true);
    expect(canSee('/strategy-intelligence/investigations/strategies/42', who(['smx.read']))).toBe(
      true,
    );
    expect(canSee('/strategy-intelligence/investigations/ask', who(['smx.read']))).toBe(false);
    expect(
      canSee('/strategy-intelligence/investigations/ask', who(['smx.read', 'smx.manage'])),
    ).toBe(true);
    const items = NAV_GROUPS.flatMap((g) => g.items);
    expect(items.find((i) => i.route === '/strategy-intelligence/investigations')?.label).toBe(
      'Strategy investigations',
    );
    expect(CROSS_INVESTIGATION_ROUTES[0].children?.length).toBeGreaterThan(0);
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
    expect(REALTIME_EVENTS as readonly string[]).toContain('smxStrategyActivity');
    expect(STRATEGY_DOSSIER_ROUTES[0].children?.length).toBeGreaterThan(0);
  });

  it('SX-2 market intelligence: every read is smx.read; queueing a comparison needs smx.manage; sidebar, catalogue, no hub event', () => {
    for (const p of [
      '/strategy-intelligence/market',
      '/strategy-intelligence/market/records',
      '/strategy-intelligence/market/records/9',
      '/strategy-intelligence/market/classifiers',
      '/strategy-intelligence/market/classifiers/errors',
      '/strategy-intelligence/market/declines/3',
      '/strategy-intelligence/market/comparisons/4',
    ]) {
      expect(canSee(p, who(['smx.read'])), p).toBe(true);
      expect(canSee(p, who(['intel.read', 'portfolio.read'])), p).toBe(false);
    }
    expect(canSee('/strategy-intelligence/market/comparisons/new', who(['smx.read']))).toBe(false);
    expect(
      canSee('/strategy-intelligence/market/comparisons/new', who(['smx.read', 'smx.manage'])),
    ).toBe(true);
    const items = NAV_GROUPS.flatMap((g) => g.items);
    expect(items.find((i) => i.route === '/strategy-intelligence/market')?.label).toBe(
      'Market intelligence',
    );
    expect(MARKET_INTELLIGENCE_ROUTES[0].children?.length).toBeGreaterThan(0);
    // comparisons/new is matched before comparisons/:id, classifiers/errors before classifiers.
    const paths = (MARKET_INTELLIGENCE_ROUTES[0].children ?? []).map((r) => r.path);
    expect(paths.indexOf('comparisons/new')).toBeLessThan(paths.indexOf('comparisons/:id'));
    expect(paths.indexOf('classifiers/errors')).toBeLessThan(paths.indexOf('classifiers'));
    expect(findPage('/strategy-intelligence/market/records/9')?.label).toBe('Market intelligence');
    // SX-2 has no realtime event (engine gap G1): nothing may be invented for it.
    expect(
      (REALTIME_EVENTS as readonly string[]).some((e) => /market/i.test(e) && /smx|activity/i.test(e)),
    ).toBe(false);
  });
});
