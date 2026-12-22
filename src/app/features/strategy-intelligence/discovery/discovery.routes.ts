import type { Routes } from '@angular/router';

import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-1 discovery queues: `/strategy-intelligence/discovery/*` (route `smx.read`, route table
 * `strategy-intelligence/discovery`). Regenerating a report (`smx.admin`) is gated in the page.
 */
export const DISCOVERY_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/discovery-shell/discovery-shell.component').then(
        (m) => m.DiscoveryShellComponent,
      ),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Status' },
        loadComponent: () =>
          import('./pages/discovery-status/discovery-status.component').then(
            (m) => m.DiscoveryStatusPageComponent,
          ),
      },
      {
        path: 'admissions',
        data: { breadcrumb: 'Admissions' },
        loadComponent: () =>
          import('./pages/discovery-admissions/discovery-admissions.component').then(
            (m) => m.DiscoveryAdmissionsPageComponent,
          ),
      },
      {
        path: 'admissions/:id',
        data: { breadcrumb: 'Admission', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/discovery-admission/discovery-admission.component').then(
            (m) => m.DiscoveryAdmissionPageComponent,
          ),
      },
      {
        path: 'charges',
        data: { breadcrumb: 'Charges' },
        loadComponent: () =>
          import('./pages/discovery-charges/discovery-charges.component').then(
            (m) => m.DiscoveryChargesPageComponent,
          ),
      },
      {
        path: 'charges/:id',
        data: { breadcrumb: 'Charge', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/discovery-charge/discovery-charge.component').then(
            (m) => m.DiscoveryChargePageComponent,
          ),
      },
      {
        path: 'outcomes',
        data: { breadcrumb: 'Outcomes' },
        loadComponent: () =>
          import('./pages/discovery-outcomes/discovery-outcomes.component').then(
            (m) => m.DiscoveryOutcomesPageComponent,
          ),
      },
      {
        path: 'reopens',
        data: { breadcrumb: 'Reopens' },
        loadComponent: () =>
          import('./pages/discovery-reopens/discovery-reopens.component').then(
            (m) => m.DiscoveryReopensPageComponent,
          ),
      },
      {
        path: 'revisit-check',
        data: { breadcrumb: 'Revisit check' },
        loadComponent: () =>
          import('./pages/discovery-revisit/discovery-revisit.component').then(
            (m) => m.DiscoveryRevisitPageComponent,
          ),
      },
      {
        path: 'reports',
        data: { breadcrumb: 'Reports' },
        loadComponent: () =>
          import('./pages/discovery-reports/discovery-reports.component').then(
            (m) => m.DiscoveryReportsPageComponent,
          ),
      },
      {
        path: 'reports/current',
        data: { breadcrumb: 'Month to date', current: true },
        loadComponent: () =>
          import('./pages/discovery-report/discovery-report.component').then(
            (m) => m.DiscoveryReportPageComponent,
          ),
      },
      {
        path: 'reports/month/:month',
        data: { breadcrumb: 'Month', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/discovery-report/discovery-report.component').then(
            (m) => m.DiscoveryReportPageComponent,
          ),
      },
      {
        path: 'reports/:id',
        data: { breadcrumb: 'Report', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/discovery-report/discovery-report.component').then(
            (m) => m.DiscoveryReportPageComponent,
          ),
      },
    ],
  },
];
