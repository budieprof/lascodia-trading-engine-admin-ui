import type { Routes } from '@angular/router';

import { canAccess } from '@core/auth/can-access.guard';
import { Permission } from '@core/auth/permissions.generated';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-3 feature catalogue: `/strategy-intelligence/features/*` (route `smx.read`, route table
 * `strategy-intelligence/features`); Declare `smx.manage` (route guard `canAccess(SmxManage)`, and route table
 * `strategy-intelligence/features/declare` for the sidebar). Queueing an
 * evaluation (`smx.manage`) and a rebuild (`smx.admin`) are gated in their pages. Static paths come before `:id`.
 */
export const FEATURE_CATALOGUE_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/feature-shell/feature-shell.component').then((m) => m.FeatureShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Status' },
        loadComponent: () =>
          import('./pages/feature-status/feature-status.component').then(
            (m) => m.FeatureStatusPageComponent,
          ),
      },
      {
        path: 'entries',
        data: { breadcrumb: 'Catalogue' },
        loadComponent: () =>
          import('./pages/feature-entries/feature-entries.component').then(
            (m) => m.FeatureEntriesPageComponent,
          ),
      },
      {
        path: 'entries/:id',
        data: { breadcrumb: 'Feature', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/feature-entry/feature-entry.component').then(
            (m) => m.FeatureEntryPageComponent,
          ),
      },
      {
        path: 'equivalences',
        data: { breadcrumb: 'Equivalences' },
        loadComponent: () =>
          import('./pages/feature-equivalences/feature-equivalences.component').then(
            (m) => m.FeatureEquivalencesPageComponent,
          ),
      },
      {
        path: 'evaluations',
        data: { breadcrumb: 'Evaluations' },
        loadComponent: () =>
          import('./pages/feature-evaluations/feature-evaluations.component').then(
            (m) => m.FeatureEvaluationsPageComponent,
          ),
      },
      {
        path: 'evaluations/:id',
        data: { breadcrumb: 'Evaluation', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/feature-evaluation/feature-evaluation.component').then(
            (m) => m.FeatureEvaluationPageComponent,
          ),
      },
      {
        path: 'declare',
        data: { breadcrumb: 'Declare' },
        canActivate: [canAccess(Permission.SmxManage)],
        loadComponent: () =>
          import('./pages/feature-declare/feature-declare.component').then(
            (m) => m.FeatureDeclarePageComponent,
          ),
      },
    ],
  },
];
