import type { Routes } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * Portfolio Intelligence (engine module PI): `/portfolio-intelligence/*`. The area needs `portfolio.read` (route table
 * `portfolio-intelligence`); Admin needs `portfolio.admin`. Writes are gated in the pages (`portfolio.manage`: the
 * optional objective edit, queueing a comparison, saving / freezing a policy, starting a stress run, reproducing).
 * PI-3 Author: `policies` (list, `new` — portfolio.manage —, `:id?version=`), `stress-runs` (lab, `:id`) and the account
 * views `dependencies` / `capacity`. PI-4 Investigate: `observations`, `commissions(/:id)`, `proposals(/:id)`,
 * `benchmark(/runs/:id)` (reads portfolio.read; commission portfolio.manage; a benchmark run portfolio.admin). Ids are validated by the pages (a non-numeric / non-positive id is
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
        path: 'observations',
        data: { breadcrumb: 'Observations' },
        canActivate: [canAccessPath('portfolio-intelligence/observations')],
        loadComponent: () =>
          import('./pages/pi-observations/pi-observations.component').then(
            (m) => m.PiObservationsPageComponent,
          ),
      },
      {
        path: 'commissions',
        canActivate: [canAccessPath('portfolio-intelligence/commissions')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Commissions' },
            loadComponent: () =>
              import('./pages/pi-commissions/pi-commissions.component').then(
                (m) => m.PiCommissionsPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Commission', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-commission/pi-commission.component').then(
                (m) => m.PiCommissionPageComponent,
              ),
          },
        ],
      },
      {
        path: 'proposals',
        canActivate: [canAccessPath('portfolio-intelligence/proposals')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Proposals' },
            loadComponent: () =>
              import('./pages/pi-proposals/pi-proposals.component').then(
                (m) => m.PiProposalsPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Proposal', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-proposal/pi-proposal.component').then(
                (m) => m.PiProposalPageComponent,
              ),
          },
        ],
      },
      {
        path: 'benchmark',
        canActivate: [canAccessPath('portfolio-intelligence/benchmark')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Benchmark' },
            loadComponent: () =>
              import('./pages/pi-benchmark/pi-benchmark.component').then(
                (m) => m.PiBenchmarkPageComponent,
              ),
          },
          {
            path: 'runs/:id',
            data: { breadcrumb: 'Benchmark run', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-benchmark-run/pi-benchmark-run.component').then(
                (m) => m.PiBenchmarkRunPageComponent,
              ),
          },
        ],
      },
      {
        path: 'decisions',
        canActivate: [canAccessPath('portfolio-intelligence/decisions')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Decisions' },
            loadComponent: () =>
              import('./pages/pi-decisions/pi-decisions.component').then(
                (m) => m.PiDecisionsPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Decision', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-decision/pi-decision.component').then(
                (m) => m.PiDecisionPageComponent,
              ),
          },
        ],
      },
      {
        path: 'scorecard',
        data: { breadcrumb: 'Scorecard' },
        canActivate: [canAccessPath('portfolio-intelligence/scorecard')],
        loadComponent: () =>
          import('./pages/pi-scorecard/pi-scorecard.component').then(
            (m) => m.PiScorecardPageComponent,
          ),
      },
      {
        path: 'authority',
        data: { breadcrumb: 'Authority' },
        canActivate: [canAccessPath('portfolio-intelligence/authority')],
        loadComponent: () =>
          import('./pages/pi-authority/pi-authority.component').then(
            (m) => m.PiAuthorityPageComponent,
          ),
      },
      {
        path: 'applications',
        canActivate: [canAccessPath('portfolio-intelligence/applications')],
        children: [
          {
            path: '',
            data: { breadcrumb: 'Applications' },
            loadComponent: () =>
              import('./pages/pi-applications/pi-applications.component').then(
                (m) => m.PiApplicationsPageComponent,
              ),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Application', [REMOUNT_ON_PARAM_CHANGE]: true },
            loadComponent: () =>
              import('./pages/pi-application/pi-application.component').then(
                (m) => m.PiApplicationPageComponent,
              ),
          },
        ],
      },
      {
        path: 'failure-behaviours',
        data: { breadcrumb: 'Failure behaviours' },
        canActivate: [canAccessPath('portfolio-intelligence/failure-behaviours')],
        loadComponent: () =>
          import('./pages/pi-failure-behaviours/pi-failure-behaviours.component').then(
            (m) => m.PiFailureBehavioursPageComponent,
          ),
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
            path: 'scorecard',
            data: { breadcrumb: 'Scorecard' },
            loadComponent: () =>
              import('./pages/pi-account-scorecard/pi-account-scorecard.component').then(
                (m) => m.PiAccountScorecardPageComponent,
              ),
          },
          {
            path: 'allocation',
            data: { breadcrumb: 'Allocation' },
            loadComponent: () =>
              import('./pages/pi-allocation/pi-allocation.component').then(
                (m) => m.PiAllocationPageComponent,
              ),
          },
          {
            path: 'authority',
            data: { breadcrumb: 'Authority (P3)' },
            loadComponent: () =>
              import('./pages/pi-account-authority/pi-account-authority.component').then(
                (m) => m.PiAccountAuthorityPageComponent,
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
