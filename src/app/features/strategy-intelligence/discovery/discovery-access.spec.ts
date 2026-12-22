import { describe, expect, it } from 'vitest';

import { canSee, type AccessSubject } from '@core/auth/route-access';
import { permissionsForLegacyRoles } from '@core/auth/legacy-role-permissions';
import { NAV_GROUPS } from '../../../layout/sidebar/nav-items';

import { DISCOVERY_ROUTES } from './discovery.routes';

/** SX-1 and PI-4 routes, permissions and the sidebar entry (console side). */
const who = (keys: readonly string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: false,
});

describe('SX-1 discovery access', () => {
  it('every view is smx.read', () => {
    for (const p of [
      '/strategy-intelligence/discovery',
      '/strategy-intelligence/discovery/admissions/21',
      '/strategy-intelligence/discovery/reports/current',
    ]) {
      expect(canSee(p, who(['smx.read'])), p).toBe(true);
      expect(canSee(p, who(['intel.read', 'portfolio.read'])), p).toBe(false);
    }
  });

  it('the sidebar offers Discovery queues on the same rule', () => {
    const item = NAV_GROUPS.flatMap((g) => g.items).find(
      (i) => i.route === '/strategy-intelligence/discovery',
    );
    expect(item?.label).toBe('Discovery queues');
  });

  it('every tab is routed in the shell', () => {
    const paths = DISCOVERY_ROUTES[0].children!.map((c) => c.path);
    for (const p of [
      '',
      'admissions',
      'admissions/:id',
      'charges',
      'outcomes',
      'reopens',
      'revisit-check',
      'reports',
      'reports/current',
      'reports/month/:month',
      'reports/:id',
    ])
      expect(paths, p).toContain(p);
    // the static report paths come before the id route
    expect(paths.indexOf('reports/current')).toBeLessThan(paths.indexOf('reports/:id'));
  });

  it('Analyst reads the queues; Admin also regenerates (mirrors the engine DefaultRoles)', () => {
    const analyst = permissionsForLegacyRoles(['Analyst']);
    expect(analyst).toContain('smx.read');
    expect(analyst).not.toContain('smx.admin');
    expect(permissionsForLegacyRoles(['Admin'])).toEqual(
      expect.arrayContaining(['smx.read', 'smx.manage', 'smx.admin']),
    );
  });
});

describe('PI-4 access', () => {
  it('observations, commissions, proposals and the benchmark are portfolio.read', () => {
    for (const p of [
      '/portfolio-intelligence/observations',
      '/portfolio-intelligence/commissions/501',
      '/portfolio-intelligence/proposals/601',
      '/portfolio-intelligence/benchmark/runs/31',
    ]) {
      expect(canSee(p, who(['portfolio.read'])), p).toBe(true);
      expect(canSee(p, who(['smx.read'])), p).toBe(false);
    }
  });
});
