import type { Route, Routes, UrlMatchResult, UrlSegment } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/** A record id as the engine issues it: a positive integer within the safe range (the Studio's `isStudyId` rule). */
export function isRecordId(segment: string): boolean {
  return /^[1-9]\d{0,15}$/.test(segment) && Number.isSafeInteger(Number(segment));
}

/**
 * Matches `names.length` segments where a name in `names` is an id parameter and any other string is a literal, e.g.
 * `[':designId', 'compare', ':otherId']`. Anything else falls through to the Studio not-found page (no engine call).
 */
export function idPathMatcher(names: readonly string[], prefixOnly = false) {
  return (segments: UrlSegment[]): UrlMatchResult | null => {
    if (prefixOnly ? segments.length < names.length : segments.length !== names.length) return null;
    const posParams: Record<string, UrlSegment> = {};
    for (let i = 0; i < names.length; i++) {
      const n = names[i];
      const s = segments[i];
      if (n.startsWith(':')) {
        if (!isRecordId(s.path)) return null;
        posParams[n.slice(1)] = s;
      } else if (s.path !== n) return null;
    }
    return { consumed: segments.slice(0, names.length), posParams };
  };
}

const shell = (children: Routes): Route => ({
  path: '',
  loadComponent: () =>
    import('./pages/sd-shell/sd-shell.component').then((m) => m.SdShellComponent),
  children,
});

/**
 * Strategy discovery inside Research Studio (engine plan §5.19): `/research-studio/discover` (the four starting points,
 * the switches, the history budget and the compute allowance; `/prepared-request` sends a prepared file and needs two more
 * keys), `/research-studio/campaigns` (+ `:id` with tabs Brief,
 * Search, Families, Result, Forecast) and `/research-studio/builder/:designId` (+ `/compare/:otherId`). Route `sd.read`
 * only (standalone rules in `route-access.ts`); writes are gated in the pages.
 */
export const SD_DISCOVER_ROUTES: Routes = [
  shell([
    {
      path: '',
      data: { breadcrumb: 'Start' },
      loadComponent: () =>
        import('./pages/sd-start/sd-start.component').then((m) => m.SdStartPageComponent),
    },
    {
      path: 'prepared-request',
      data: { breadcrumb: 'Prepared request' },
      canActivate: [canAccessPath('research-studio/discover/prepared-request')],
      loadComponent: () =>
        import('./pages/sd-prepared/sd-prepared.component').then((m) => m.SdPreparedPageComponent),
    },
  ]),
];

export const SD_CAMPAIGN_ROUTES: Routes = [
  shell([
    {
      path: '',
      data: { breadcrumb: 'Campaigns' },
      loadComponent: () =>
        import('./pages/sd-campaigns/sd-campaigns.component').then(
          (m) => m.SdCampaignsPageComponent,
        ),
    },
    {
      matcher: idPathMatcher([':id'], true),
      data: { breadcrumb: 'Campaign', [REMOUNT_ON_PARAM_CHANGE]: true },
      loadComponent: () =>
        import('./pages/sd-campaign/sd-campaign.component').then((m) => m.SdCampaignPageComponent),
      children: [
        {
          path: '',
          data: { breadcrumb: 'Brief' },
          loadComponent: () =>
            import('./pages/sd-brief/sd-brief.component').then((m) => m.SdBriefTabComponent),
        },
        {
          path: 'search',
          data: { breadcrumb: 'Search' },
          loadComponent: () =>
            import('./pages/sd-search/sd-search.component').then((m) => m.SdSearchTabComponent),
        },
        {
          path: 'families',
          data: { breadcrumb: 'Families' },
          loadComponent: () =>
            import('./pages/sd-families/sd-families.component').then(
              (m) => m.SdFamiliesTabComponent,
            ),
        },
        {
          path: 'result',
          data: { breadcrumb: 'Result' },
          loadComponent: () =>
            import('./pages/sd-result/sd-result.component').then((m) => m.SdResultTabComponent),
        },
        {
          path: 'forecast',
          data: { breadcrumb: 'Forecast' },
          loadComponent: () =>
            import('./pages/sd-forecast/sd-forecast.component').then(
              (m) => m.SdForecastTabComponent,
            ),
        },
      ],
    },
    {
      path: '**',
      data: { breadcrumb: 'Not found' },
      loadComponent: () =>
        import('../pages/studio-not-found/studio-not-found.component').then(
          (m) => m.StudioNotFoundComponent,
        ),
    },
  ]),
];

export const SD_BUILDER_ROUTES: Routes = [
  shell([
    {
      matcher: idPathMatcher([':designId', 'compare', ':otherId']),
      data: { breadcrumb: 'Compare', [REMOUNT_ON_PARAM_CHANGE]: true },
      loadComponent: () =>
        import('./pages/sd-compare/sd-compare.component').then((m) => m.SdComparePageComponent),
    },
    {
      matcher: idPathMatcher([':designId']),
      data: { breadcrumb: 'Builder', [REMOUNT_ON_PARAM_CHANGE]: true },
      loadComponent: () =>
        import('./pages/sd-builder/sd-builder.component').then((m) => m.SdBuilderPageComponent),
    },
    {
      path: '**',
      data: { breadcrumb: 'Not found' },
      loadComponent: () =>
        import('../pages/studio-not-found/studio-not-found.component').then(
          (m) => m.StudioNotFoundComponent,
        ),
    },
  ]),
];
