import { describe, expect, it } from 'vitest';

import { canSee, type AccessSubject } from '@core/auth/route-access';

import { PI_ROUTES } from './pi.routes';

/**
 * PI-3 Author routes and permissions (console side): reads on `portfolio.read`, a NEW policy only with
 * `portfolio.manage`; every workspace is routed under the area shell before its `**`.
 */
const who = (keys: readonly string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: false,
});

describe('PI-3 Author access', () => {
  const reader = who(['portfolio.read']);
  const manager = who(['portfolio.read', 'portfolio.manage']);
  const none = who(['studio.read', 'intel.read']);

  it('the workspaces are reads (portfolio.read)', () => {
    for (const p of [
      '/portfolio-intelligence/policies',
      '/portfolio-intelligence/policies/41',
      '/portfolio-intelligence/stress-runs',
      '/portfolio-intelligence/stress-runs/61',
      '/portfolio-intelligence/accounts/7/dependencies',
      '/portfolio-intelligence/accounts/7/capacity',
    ]) {
      expect(canSee(p, reader), p).toBe(true);
      expect(canSee(p, none), p).toBe(false);
    }
  });

  it('a new policy needs portfolio.manage', () => {
    expect(canSee('/portfolio-intelligence/policies/new', reader)).toBe(false);
    expect(canSee('/portfolio-intelligence/policies/new', manager)).toBe(true);
  });

  it('every workspace is routed, guarded, and before the not-found route', () => {
    const children = PI_ROUTES[0].children!;
    const paths = children.map((c) => c.path);
    for (const p of ['policies', 'stress-runs']) {
      expect(paths, p).toContain(p);
      expect(paths.indexOf(p)).toBeLessThan(paths.indexOf('**'));
      expect(children.find((c) => c.path === p)!.canActivate?.length).toBe(1);
    }
    const policies = children.find((c) => c.path === 'policies')!.children!;
    expect(policies.map((c) => c.path)).toEqual(['', 'new', ':id']);
    expect(policies.find((c) => c.path === 'new')!.canActivate?.length).toBe(1);
    const account = children
      .find((c) => c.path === 'accounts/:accountId')!
      .children!.map((c) => c.path);
    expect(account).toContain('dependencies');
    expect(account).toContain('capacity');
    expect(account.indexOf('capacity')).toBeLessThan(account.indexOf('**'));
  });
});
