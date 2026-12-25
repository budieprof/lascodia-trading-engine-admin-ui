import type { Routes } from '@angular/router';

import { canAccess } from '@core/auth/can-access.guard';
import { Permission } from '@core/auth/permissions.generated';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-2 Market Intelligence: `/strategy-intelligence/market/*` (route `smx.read`, route table
 * `strategy-intelligence/market`; queueing a comparison `strategy-intelligence/market/comparisons/new` is `smx.manage`).
 * Adding an Operator view on a record (`smx.manage`) is gated in the page. Static paths come BEFORE their `:id`
 * siblings (`comparisons/new`, `classifiers/errors`). SX-2 ships OFF in production: every page leads with that state.
 */
export const MARKET_INTELLIGENCE_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/mi-shell/mi-shell.component').then((m) => m.MiShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Overview' },
        loadComponent: () =>
          import('./pages/mi-overview/mi-overview.component').then(
            (m) => m.MiOverviewPageComponent,
          ),
      },
      {
        path: 'records',
        data: { breadcrumb: 'Regime history' },
        loadComponent: () =>
          import('./pages/mi-records/mi-records.component').then((m) => m.MiRecordsPageComponent),
      },
      {
        path: 'records/:id',
        data: { breadcrumb: 'Regime record', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/mi-record/mi-record.component').then((m) => m.MiRecordPageComponent),
      },
      {
        path: 'classifiers/errors',
        data: { breadcrumb: 'Detector error history' },
        loadComponent: () =>
          import('./pages/mi-detector-errors/mi-detector-errors.component').then(
            (m) => m.MiDetectorErrorsPageComponent,
          ),
      },
      {
        path: 'classifiers',
        data: { breadcrumb: 'Classifier versions' },
        loadComponent: () =>
          import('./pages/mi-classifiers/mi-classifiers.component').then(
            (m) => m.MiClassifiersPageComponent,
          ),
      },
      {
        path: 'declines',
        data: { breadcrumb: 'Decline attribution' },
        loadComponent: () =>
          import('./pages/mi-declines/mi-declines.component').then(
            (m) => m.MiDeclinesPageComponent,
          ),
      },
      {
        path: 'declines/:id',
        data: { breadcrumb: 'Decline flag', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/mi-decline/mi-decline.component').then((m) => m.MiDeclinePageComponent),
      },
      {
        path: 'comparisons',
        data: { breadcrumb: 'Aware vs blind comparisons' },
        loadComponent: () =>
          import('./pages/mi-comparisons/mi-comparisons.component').then(
            (m) => m.MiComparisonsPageComponent,
          ),
      },
      {
        path: 'comparisons/new',
        data: { breadcrumb: 'Queue a comparison' },
        canActivate: [canAccess(Permission.SmxManage)],
        loadComponent: () =>
          import('./pages/mi-queue/mi-queue.component').then((m) => m.MiQueuePageComponent),
      },
      {
        path: 'comparisons/:id',
        data: { breadcrumb: 'Regime comparison', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/mi-comparison/mi-comparison.component').then(
            (m) => m.MiComparisonPageComponent,
          ),
      },
    ],
  },
];
