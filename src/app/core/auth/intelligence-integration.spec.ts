import { describe, expect, it } from 'vitest';

import { REALTIME_EVENTS } from '@core/realtime/realtime.service';
import { viewsOf as piViewsOf } from '@features/portfolio-intelligence/model/pi-logic';
import { viewsOf as riViewsOf } from '@features/research-studio/intelligence/model/ri-logic';
import { RI_ROUTES } from '@features/research-studio/intelligence/ri.routes';
import { RESEARCH_STUDIO_ROUTES } from '@features/research-studio/research-studio.routes';

import { permissionsForLegacyRoles } from './legacy-role-permissions';
import { PERMISSION_CATALOG } from './permissions.generated';
import { refusedRuleFor } from './can-access.guard';
import { canSee, type AccessSubject } from './route-access';

/**
 * Roadmap I1/I3 combined certification (console side): Research Intelligence and Portfolio Intelligence live in ONE
 * build. Both permission sets, both event streams and both route trees are checked together here; the browser half is
 * `e2e/intelligence-integrated.spec.ts`.
 */

const who = (keys: readonly string[], staff = false): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: staff,
});

const INTEL = ['intel.read', 'intel.review', 'intel.mandate', 'intel.admin', 'intel.register'];
const PORTFOLIO = ['portfolio.read', 'portfolio.manage', 'portfolio.admin'];

describe('permission sets (mirror of the engine’s DefaultRoles on feat/ri)', () => {
  it('every intel.* and portfolio.* key the console uses is in the generated catalogue', () => {
    const keys = new Set<string>(PERMISSION_CATALOG.map((p) => p.key));
    for (const k of [...INTEL, ...PORTFOLIO]) expect(keys.has(k), k).toBe(true);
  });

  it('Analyst reads both areas and holds no write or admin key of either', () => {
    const a = permissionsForLegacyRoles(['Analyst']);
    expect(a).toContain('intel.read');
    expect(a).toContain('portfolio.read');
    for (const k of [
      'intel.review',
      'intel.mandate',
      'intel.admin',
      'intel.register',
      'portfolio.manage',
      'portfolio.admin',
    ])
      expect(a, k).not.toContain(k);
  });

  it('Admin holds every intel.* and portfolio.* key; Viewer and Trader hold none', () => {
    const admin = permissionsForLegacyRoles(['Admin']);
    for (const k of [...INTEL, ...PORTFOLIO]) expect(admin, k).toContain(k);
    for (const role of ['Viewer', 'Trader']) {
      const keys = permissionsForLegacyRoles([role]);
      for (const k of [...INTEL, ...PORTFOLIO]) expect(keys, `${role} ${k}`).not.toContain(k);
    }
  });

  it('pages: each area’s reads, admin pages and RI-8 sealing are gated on their own keys, independently', () => {
    const studio = ['studio.read'];
    const riOnly = who([...studio, 'intel.read']);
    const piOnly = who([...studio, 'portfolio.read']);
    const both = who([...studio, 'intel.read', 'portfolio.read']);
    const admins = who([...studio, ...INTEL, ...PORTFOLIO]);

    const riPages = [
      '/research-studio/intelligence',
      '/research-studio/intelligence/descriptors/31',
      '/research-studio/intelligence/related',
      '/research-studio/intelligence/benchmark/runs/4',
    ];
    const piPages = [
      '/portfolio-intelligence',
      '/portfolio-intelligence/accounts/7/timeline',
      '/portfolio-intelligence/comparisons/91',
    ];

    for (const p of riPages) {
      expect(canSee(p, riOnly), p).toBe(true);
      expect(canSee(p, piOnly), p).toBe(false);
      expect(canSee(p, both), p).toBe(true);
    }
    for (const p of piPages) {
      expect(canSee(p, piOnly), p).toBe(true);
      expect(canSee(p, riOnly), p).toBe(false);
      expect(canSee(p, both), p).toBe(true);
    }
    for (const p of [
      '/research-studio/intelligence/admin',
      '/research-studio/intelligence/sealing',
      '/portfolio-intelligence/admin',
    ]) {
      expect(canSee(p, both), p).toBe(false);
      expect(canSee(p, admins), p).toBe(true);
    }
    // intel.admin alone does not open PI admin, and portfolio.admin alone does not open RI sealing
    expect(
      canSee('/portfolio-intelligence/admin', who([...studio, 'portfolio.read', ...INTEL])),
    ).toBe(false);
    expect(
      canSee('/research-studio/intelligence/sealing', who([...studio, 'intel.read', ...PORTFOLIO])),
    ).toBe(false);
    // ri-pi-api-recheck §7: the RI area needs the engine's key only (standalone rule) — intel.read without studio.read
    // reaches every RI view, and still no other Studio page; admin pages still need intel.admin.
    const intelOnly = who(['intel.read']);
    for (const p of [
      ...riPages,
      '/research-studio/intelligence/design',
      '/research-studio/intelligence/designs/3',
    ])
      expect(canSee(p, intelOnly), p).toBe(true);
    expect(canSee('/research-studio', intelOnly)).toBe(false);
    expect(canSee('/research-studio/12', intelOnly)).toBe(false);
    expect(canSee('/research-studio/bindings', intelOnly)).toBe(false);
    expect(canSee('/research-studio/intelligence/admin', intelOnly)).toBe(false);
    expect(
      canSee('/research-studio/intelligence/sealing', who(['intel.read', 'intel.admin'])),
    ).toBe(true);
    // studio.read alone opens the Studio but not RI
    expect(canSee('/research-studio/intelligence', who(['studio.read']))).toBe(false);
    expect(canSee('/research-studio', who(['studio.read']))).toBe(true);
  });

  it('the URL guard refuses with the first failing rule, and nothing for a page it may open', () => {
    expect(
      refusedRuleFor('/research-studio/intelligence/findings', who(['intel.read'])),
    ).toBeNull();
    expect(refusedRuleFor('/research-studio/12', who(['intel.read']))?.anyOf).toEqual([
      'studio.read',
    ]);
    expect(
      refusedRuleFor('/research-studio/intelligence/admin', who(['intel.read']))?.anyOf,
    ).toEqual(['intel.admin']);
    expect(refusedRuleFor('/research-studio/intelligence', who(['studio.read']))?.anyOf).toEqual([
      'intel.read',
    ]);
    // fails closed for a page outside the table
    expect(refusedRuleFor('/no-such-area', who(['intel.read']))).not.toBeNull();
  });
});

describe('event streams', () => {
  it('REALTIME_EVENTS carries both areas’ events (one hub connection, three tickles)', () => {
    for (const e of [
      'researchIntelligenceActivity',
      'researchFreshnessChanged',
      'portfolioIntelligenceActivity',
    ])
      expect(REALTIME_EVENTS as readonly string[], e).toContain(e);
    expect(new Set(REALTIME_EVENTS).size).toBe(REALTIME_EVENTS.length);
  });

  it('each area maps its own kinds; the RI sealing event (neutral) refreshes every RI view', () => {
    expect(
      riViewsOf({ kind: 'evaluation.sealingChanged', subjectType: 'evaluation' }),
    ).toHaveLength(16);
    expect(riViewsOf({ kind: 'benchmark.completed', subjectType: 'benchmarkRun' })).toEqual([
      'judgment',
      'design',
    ]);
    const pi = piViewsOf({
      kind: 'comparison.completed',
      subjectType: 'PortfolioComparison',
    } as never);
    expect(pi.length).toBeGreaterThan(0);
    expect(pi as string[]).not.toContain('judgment');
  });
});

describe('route trees (deep links)', () => {
  it('RI sits inside Research Studio before the study-id matcher; every RI-8 view is routed; sealing is guarded', () => {
    const paths = RESEARCH_STUDIO_ROUTES.map((r) => r.path ?? '(matcher)');
    expect(paths.indexOf('intelligence')).toBeGreaterThan(-1);
    expect(paths.indexOf('intelligence')).toBeLessThan(paths.indexOf('(matcher)'));
    expect(paths[paths.length - 1]).toBe('**');
    const children = RI_ROUTES[0].children!.map((c) => c.path);
    for (const p of [
      'descriptors',
      'descriptors/:id',
      'related',
      'benchmark',
      'benchmark/runs/:id',
      'sealing',
      'design',
      'designs/:id',
      'critic-passes/:id',
      'critic-resolutions/:id',
    ])
      expect(children, p).toContain(p);
    const sealing = RI_ROUTES[0].children!.find((c) => c.path === 'sealing')!;
    expect(sealing.canActivate?.length).toBe(1);
  });
});
