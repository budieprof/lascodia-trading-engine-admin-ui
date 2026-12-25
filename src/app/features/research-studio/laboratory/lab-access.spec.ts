import { describe, expect, it } from 'vitest';
import type { UrlSegment } from '@angular/router';

import { canSee, type AccessSubject } from '@core/auth/route-access';
import { permissionsForLegacyRoles } from '@core/auth/legacy-role-permissions';
import { Permission } from '@core/auth/permissions.generated';
import { REALTIME_EVENTS } from '@core/realtime/realtime.service';
import { PAGE_CATALOG } from '@shared/navigation/page-catalog';
import { NAV_GROUPS } from '../../../layout/sidebar/nav-items';

import { LAB_ACTIVITY_METHOD } from './model/lab.logic';

import { RESEARCH_STUDIO_ROUTES } from '../research-studio.routes';
import { LAB_ROUTES } from './lab.routes';

const who = (keys: readonly string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: false,
});
const seg = (...p: string[]) => p.map((path) => ({ path }) as UrlSegment);

describe('Alpha Research Laboratory access, routes and wiring', () => {
  it('every page is lab.read alone — studio.read is not also asked for (standalone, as SD and RI)', () => {
    for (const p of [
      '/research-studio/lab',
      '/research-studio/lab/synthetic-sets',
      '/research-studio/lab/investigations/21',
      '/research-studio/lab/investigations/21/attribution',
      '/research-studio/lab/investigations/21/trials',
      '/research-studio/lab/calibrations/3',
    ]) {
      expect(canSee(p, who(['lab.read'])), p).toBe(true);
      expect(canSee(p, who(['studio.read', 'sd.read', 'intel.read'])), p).toBe(false);
    }
  });

  it('the generated keys exist; Analyst reads, Admin holds every lab.* key (plan D-AL2)', () => {
    expect([Permission.LabRead, Permission.LabInvestigate, Permission.LabAdmin]).toEqual([
      'lab.read',
      'lab.investigate',
      'lab.admin',
    ]);
    const analyst = permissionsForLegacyRoles(['Analyst']);
    expect(analyst).toContain('lab.read');
    expect(analyst).not.toContain('lab.investigate');
    const admin = permissionsForLegacyRoles(['Admin']);
    for (const k of ['lab.read', 'lab.investigate', 'lab.admin']) expect(admin).toContain(k);
  });

  it('the hub method, the sidebar link (Research group, lab.read) and the command palette entry are registered', () => {
    expect((REALTIME_EVENTS as readonly string[]).includes(LAB_ACTIVITY_METHOD)).toBe(true);
    const group = NAV_GROUPS.find((g) => g.items.some((i) => i.route === '/research-studio/lab'));
    expect(group?.items.find((i) => i.route === '/research-studio/lab')?.label).toBe(
      'Alpha Research Laboratory',
    );
    expect(group?.items.some((i) => i.route === '/research-studio/discover')).toBe(true);
    expect(PAGE_CATALOG.some((p) => p.route === '/research-studio/lab')).toBe(true);
    expect(canSee('/research-studio/lab', who(['lab.read']))).toBe(true);
    expect(canSee('/research-studio/lab', who(['sd.read', 'studio.read']))).toBe(false);
  });

  it('one route block in Research Studio, before the study matcher', () => {
    const paths = RESEARCH_STUDIO_ROUTES.map((r) => r.path ?? '<matcher>');
    expect(paths.filter((p) => p === 'lab')).toHaveLength(1);
    expect(paths.indexOf('lab')).toBeLessThan(paths.indexOf('<matcher>'));
  });

  it('investigation and calibration ids are positive integers; tabs are routed', () => {
    const children = LAB_ROUTES[0].children!;
    expect(children.map((c) => c.path ?? '<matcher>')).toEqual([
      '',
      'synthetic-sets',
      '<matcher>',
      '<matcher>',
      '**',
    ]);
    const inv = children[2];
    expect(
      inv.matcher!(seg('investigations', '21', 'trials'), {} as never, {} as never)?.posParams?.[
        'id'
      ].path,
    ).toBe('21');
    expect(inv.matcher!(seg('investigations', 'abc'), {} as never, {} as never)).toBeNull();
    expect(inv.children!.map((c) => c.path)).toEqual(['', 'attribution', 'trials']);
    const cal = children[3];
    expect(
      cal.matcher!(seg('calibrations', '3'), {} as never, {} as never)?.posParams?.['id'].path,
    ).toBe('3');
    expect(cal.matcher!(seg('calibrations', '0'), {} as never, {} as never)).toBeNull();
  });
});
