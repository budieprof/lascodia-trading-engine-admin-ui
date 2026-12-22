import type { Routes } from '@angular/router';

import { canAccess } from '@core/auth/can-access.guard';
import { Permission } from '@core/auth/permissions.generated';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-4 Strategy Intelligence — the strategy dossier: `/strategy-intelligence/dossier/*` (route `smx.read`, route table
 * `strategy-intelligence/dossier`). Proposing a rehabilitation is `smx.manage` (guarded here and in the page). Static paths
 * come before `:id` ones.
 */
export const STRATEGY_DOSSIER_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/sd-shell/sd-shell.component').then((m) => m.SdShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Status' },
        loadComponent: () =>
          import('./pages/sd-status/sd-status.component').then((m) => m.SdStatusPageComponent),
      },
      {
        path: 'strategies',
        data: { breadcrumb: 'Strategy dossier' },
        loadComponent: () =>
          import('./pages/sd-dossier/sd-dossier.component').then((m) => m.SdDossierPageComponent),
      },
      {
        path: 'strategies/:strategyId',
        data: { breadcrumb: 'Strategy dossier', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/sd-dossier/sd-dossier.component').then((m) => m.SdDossierPageComponent),
      },
      {
        path: 'admissions',
        data: { breadcrumb: 'Admission records' },
        loadComponent: () =>
          import('./pages/sd-admissions/sd-admissions.component').then(
            (m) => m.SdAdmissionsPageComponent,
          ),
      },
      {
        path: 'admissions/:id',
        data: { breadcrumb: 'Admission record', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/sd-admission/sd-admission.component').then(
            (m) => m.SdAdmissionPageComponent,
          ),
      },
      {
        path: 'retirements',
        data: { breadcrumb: 'Retirement reviews' },
        loadComponent: () =>
          import('./pages/sd-retirements/sd-retirements.component').then(
            (m) => m.SdRetirementsPageComponent,
          ),
      },
      {
        path: 'retirements/:id',
        data: { breadcrumb: 'Retirement review', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/sd-retirement/sd-retirement.component').then(
            (m) => m.SdRetirementPageComponent,
          ),
      },
      {
        path: 'rehabilitations',
        data: { breadcrumb: 'Rehabilitations' },
        loadComponent: () =>
          import('./pages/sd-rehabilitations/sd-rehabilitations.component').then(
            (m) => m.SdRehabilitationsPageComponent,
          ),
      },
      {
        path: 'rehabilitations/propose',
        data: { breadcrumb: 'Propose a rehabilitation' },
        canActivate: [canAccess(Permission.SmxManage)],
        loadComponent: () =>
          import('./pages/sd-propose/sd-propose.component').then((m) => m.SdProposePageComponent),
      },
      {
        path: 'rehabilitations/:id',
        data: { breadcrumb: 'Rehabilitation', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/sd-rehabilitation/sd-rehabilitation.component').then(
            (m) => m.SdRehabilitationPageComponent,
          ),
      },
    ],
  },
];
