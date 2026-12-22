import type { Routes } from '@angular/router';

import { canAccess } from '@core/auth/can-access.guard';
import { Permission } from '@core/auth/permissions.generated';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-6 cross-capability investigations: `/strategy-intelligence/investigations/*` (route `smx.read`, route table
 * `strategy-intelligence/investigations`). Asking a question is `smx.manage` (guarded here and in the page). Static paths come
 * before `:id`.
 */
export const CROSS_INVESTIGATION_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/ci-shell/ci-shell.component').then((m) => m.CiShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Investigations' },
        loadComponent: () =>
          import('./pages/ci-investigations/ci-investigations.component').then(
            (m) => m.CiInvestigationsPageComponent,
          ),
      },
      {
        path: 'ask',
        data: { breadcrumb: 'Ask a question' },
        canActivate: [canAccess(Permission.SmxManage)],
        loadComponent: () =>
          import('./pages/ci-ask/ci-ask.component').then((m) => m.CiAskPageComponent),
      },
      {
        path: 'strategies',
        data: { breadcrumb: 'Strategy timeline' },
        loadComponent: () =>
          import('./pages/ci-strategy-timeline/ci-strategy-timeline.component').then(
            (m) => m.CiStrategyTimelinePageComponent,
          ),
      },
      {
        path: 'strategies/:strategyId',
        data: { breadcrumb: 'Strategy timeline', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/ci-strategy-timeline/ci-strategy-timeline.component').then(
            (m) => m.CiStrategyTimelinePageComponent,
          ),
      },
      {
        path: ':id',
        data: { breadcrumb: 'Investigation', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/ci-investigation/ci-investigation.component').then(
            (m) => m.CiInvestigationPageComponent,
          ),
      },
    ],
  },
];
