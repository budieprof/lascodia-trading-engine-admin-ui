import { describe, expect, it } from 'vitest';
import type { UrlSegment } from '@angular/router';

import { noAccessParams, refusedRuleFor } from '@core/auth/can-access.guard';
import { canSee, type AccessSubject } from '@core/auth/route-access';
import { permissionsForLegacyRoles } from '@core/auth/legacy-role-permissions';
import { Permission } from '@core/auth/permissions.generated';
import { REALTIME_EVENTS } from '@core/realtime/realtime.service';
import { PAGE_CATALOG } from '@shared/navigation/page-catalog';
import { NAV_GROUPS } from '../../../layout/sidebar/nav-items';

import { SD_ACTIVITY_METHOD } from './services/sd-activity.service';
import {
  SD_BUILDER_ROUTES,
  SD_CAMPAIGN_ROUTES,
  SD_DISCOVER_ROUTES,
  idPathMatcher,
  isRecordId,
} from './sd.routes';

const who = (keys: readonly string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: true,
  platformStaff: false,
});
const seg = (...p: string[]) => p.map((path) => ({ path }) as UrlSegment);

describe('strategy discovery access, routes and wiring', () => {
  it('every page is sd.read alone — studio.read is not also asked for (standalone, as RI)', () => {
    for (const p of [
      '/research-studio/discover',
      '/research-studio/campaigns',
      '/research-studio/campaigns/7/search',
      '/research-studio/builder/31',
      '/research-studio/builder/31/compare/30',
    ]) {
      expect(canSee(p, who(['sd.read'])), p).toBe(true);
      expect(canSee(p, who(['studio.read', 'intel.read'])), p).toBe(false);
    }
  });

  it('a prepared request needs intel.admin AND sd.campaign, and the refusal names the one that is missing', () => {
    const page = '/research-studio/discover/prepared-request';
    expect(canSee(page, who(['sd.read', 'intel.admin', 'sd.campaign']))).toBe(true);
    for (const keys of [
      ['sd.read'],
      ['sd.read', 'intel.admin'],
      ['sd.read', 'sd.campaign'],
      ['intel.admin', 'sd.campaign'],
    ])
      expect(canSee(page, who(keys)), keys.join()).toBe(false);
    const half = who(['sd.read', 'intel.admin']);
    const refused = refusedRuleFor(page, half)!;
    expect(noAccessParams(refused, half, page)['need']).toBe('sd.campaign');
    const route = SD_DISCOVER_ROUTES[0].children!.find((c) => c.path === 'prepared-request')!;
    expect(route.canActivate?.length).toBe(1);
  });

  it('the generated keys exist; Analyst reads, Admin holds every sd.* key', () => {
    expect([
      Permission.SdRead,
      Permission.SdBuild,
      Permission.SdCampaign,
      Permission.SdAdmin,
    ]).toEqual(['sd.read', 'sd.build', 'sd.campaign', 'sd.admin']);
    const analyst = permissionsForLegacyRoles(['Analyst']);
    expect(analyst).toContain('sd.read');
    expect(analyst).not.toContain('sd.campaign');
    const admin = permissionsForLegacyRoles(['Admin']);
    for (const k of ['sd.read', 'sd.build', 'sd.campaign', 'sd.admin']) expect(admin).toContain(k);
  });

  it('sidebar, command palette and the hub method are registered', () => {
    expect(
      NAV_GROUPS.flatMap((g) => g.items).find((i) => i.route === '/research-studio/discover')
        ?.label,
    ).toBe('Strategy discovery');
    expect(PAGE_CATALOG.some((p) => p.route === '/research-studio/campaigns')).toBe(true);
    expect((REALTIME_EVENTS as readonly string[]).includes(SD_ACTIVITY_METHOD)).toBe(true);
  });

  it('ids are positive integers; anything else falls through to the not-found page', () => {
    expect(isRecordId('7')).toBe(true);
    for (const bad of ['0', '-1', '07', 'abc', '1.5']) expect(isRecordId(bad), bad).toBe(false);
    const m = idPathMatcher([':designId', 'compare', ':otherId']);
    expect(m(seg('31', 'compare', '30'))?.posParams?.['otherId'].path).toBe('30');
    expect(m(seg('31', 'compare', 'x'))).toBeNull();
    const prefix = idPathMatcher([':id'], true);
    expect(prefix(seg('7', 'search'))?.consumed.length).toBe(1);
  });

  it('the campaign tabs and builder pages are routed', () => {
    const campaign = SD_CAMPAIGN_ROUTES[0].children!.find((c) => c.matcher)!;
    expect(campaign.children!.map((c) => c.path)).toEqual([
      '',
      'search',
      'families',
      'result',
      'forecast',
    ]);
    expect(SD_BUILDER_ROUTES[0].children!.filter((c) => c.matcher).length).toBe(2);
  });
});
