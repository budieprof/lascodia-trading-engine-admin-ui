import type { Routes } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * Portfolio Intelligence (engine module PI): `/portfolio-intelligence/*`. The area needs `portfolio.read` (route table
 * `portfolio-intelligence`); Admin needs `portfolio.admin`. Writes are gated in the pages (`portfolio.manage`: the
 * optional objective edit, queueing a comparison, saving / freezing a policy, starting a stress run, reproducing).
 * PI-3 Author: `policies` (list, `new` — portfolio.manage —, `:id?version=`), `stress-runs` (lab, `:id`) and the account
 * views `dependencies` / `capacity`. Ids are validated by the pages (a non-numeric / non-positive id is
 * the not-found state with no engine call). Static paths come before `:id` ones.
 */
export const PI_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/pi-shell/pi-shell.component').then((m) => m.PiShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Accounts' },
        loadComponent: () =>
          import('./pages/pi-home/pi-home.component').then((m) => m.PiHomePageComponent),
      },
      {
        path: 'admin',
        data: { breadcrumb: 'Admin' },
        canActivate: [canAccessPath('portfolio-intelligence/admin')],
        loadComponent: () =>
          import('./pages/pi-admin/pi-admin.component').then((m) => m.PiAdminPageComponent),
      },
      {
        path: 'policies',
        canActivate: [canAccessPath('portfolio-intelligence/policies')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Policies' },
            loadComponent: () =>
              import('./pages/pi-policies/pi-policies.component').then(
                (m) => m.PiPoliciesPageComponent,
              ),
          },
          {
            path: 'new',
            data: { breadcrumb: 'New policy', isNew: true },
            canActivate: [canAccessPath('portfolio-intelligence/policies/new')],
            loadComponent: () =>
              import('./pages/pi-policy-editor/pi-policy-editor.component').then(
                (m) => m.PiPolicyEditorPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Policy', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-policy-editor/pi-policy-editor.component').then(
                (m) => m.PiPolicyEditorPageComponent,
              ),
          },
        ],
      },
      {
        path: 'stress-runs',
        canActivate: [canAccessPath('portfolio-intelligence/stress-runs')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Stress lab' },
            loadComponent: () =>
              import('./pages/pi-stress-lab/pi-stress-lab.component').then(
                (m) => m.PiStressLabPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Stress run', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-stress-run/pi-stress-run.component').then(
                (m) => m.PiStressRunPageComponent,
              ),
          },
        ],
      },
      {
        path: 'statistics/:id',
        data: { breadcrumb: 'Statistic', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/pi-statistic/pi-statistic.component').then(
            (m) => m.PiStatisticPageComponent,
          ),
      },
      {
        path: 'comparisons/:id',
        data: { breadcrumb: 'Comparison', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/pi-comparison/pi-comparison.component').then(
            (m) => m.PiComparisonPageComponent,
          ),
      },
      {
        path: 'accounts/:accountId',
        data: { breadcrumb: 'Account', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/pi-account-shell/pi-account-shell.component').then(
            (m) => m.PiAccountShellComponent,
          ),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'timeline' },
          {
            path: 'objective',
            data: { breadcrumb: 'Objective & rules' },
            loadComponent: () =>
              import('./pages/pi-objective/pi-objective.component').then(
                (m) => m.PiObjectivePageComponent,
              ),
          },
          {
            path: 'timeline',
            data: { breadcrumb: 'Timeline' },
            loadComponent: () =>
              import('./pages/pi-timeline/pi-timeline.component').then(
                (m) => m.PiTimelinePageComponent,
              ),
          },
          {
            path: 'opportunities',
            data: { breadcrumb: 'Opportunity stream' },
            loadComponent: () =>
              import('./pages/pi-opportunities/pi-opportunities.component').then(
                (m) => m.PiOpportunitiesPageComponent,
              ),
          },
          {
            path: 'cost-model',
            data: { breadcrumb: 'Cost model' },
            loadComponent: () =>
              import('./pages/pi-cost-model/pi-cost-model.component').then(
                (m) => m.PiCostModelPageComponent,
              ),
          },
          {
            path: 'reconciliation',
            data: { breadcrumb: 'Reconciliation' },
            loadComponent: () =>
              import('./pages/pi-reconciliation/pi-reconciliation.component').then(
                (m) => m.PiReconciliationPageComponent,
              ),
          },
          {
            path: 'comparisons',
            data: { breadcrumb: 'Comparisons' },
            loadComponent: () =>
              import('./pages/pi-account-comparisons/pi-account-comparisons.component').then(
                (m) => m.PiAccountComparisonsPageComponent,
              ),
          },
          {
            path: 'dependencies',
            data: { breadcrumb: 'Dependencies' },
            loadComponent: () =>
              import('./pages/pi-dependencies/pi-dependencies.component').then(
                (m) => m.PiDependenciesPageComponent,
              ),
          },
          {
            path: 'capacity',
            data: { breadcrumb: 'Unused capacity' },
            loadComponent: () =>
              import('./pages/pi-capacity/pi-capacity.component').then(
                (m) => m.PiCapacityPageComponent,
              ),
          },
          {
            path: '**',
            data: { breadcrumb: 'Not found' },
            loadComponent: () =>
              import('./pages/pi-not-found/pi-not-found.component').then(
                (m) => m.PiNotFoundComponent,
              ),
          },
        ],
      },
      {
        path: '**',
        data: { breadcrumb: 'Not found' },
        loadComponent: () =>
          import('./pages/pi-not-found/pi-not-found.component').then((m) => m.PiNotFoundComponent),
      },
    ],
  },
];
