import type { Routes } from '@angular/router';

import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

import { idPathMatcher } from '../discovery/sd.routes';

/**
 * Alpha Research Laboratory inside Research Studio (engine plan §5.12): `/research-studio/lab` (investigations + the
 * switches), `/research-studio/lab/investigations/:id` (Decision · Attribution · Trials), `/research-studio/lab/
 * calibrations/:id` and `/research-studio/lab/synthetic-sets` (`?set=` opens one). Route `lab.read` only (a standalone
 * rule in `route-access.ts`); cancel (`lab.investigate`) and the switches (`lab.admin`) are gated in the pages. Ids are
 * positive integers (`idPathMatcher`); anything else reaches the lab's own not-found page (inside the shell) and calls nothing.
 */
export const LAB_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/lab-shell/lab-shell.component').then((m) => m.LabShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Investigations' },
        loadComponent: () =>
          import('./pages/lab-home/lab-home.component').then((m) => m.LabHomePageComponent),
      },
      {
        path: 'synthetic-sets',
        data: { breadcrumb: 'Synthetic sets' },
        loadComponent: () =>
          import('./pages/lab-synthetic-sets/lab-synthetic-sets.component').then(
            (m) => m.LabSyntheticSetsPageComponent,
          ),
      },
      {
        matcher: idPathMatcher(['investigations', ':id'], true),
        data: { breadcrumb: 'Investigation', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/lab-investigation/lab-investigation.component').then(
            (m) => m.LabInvestigationPageComponent,
          ),
        children: [
          {
            path: '',
            data: { breadcrumb: 'Decision' },
            loadComponent: () =>
              import('./pages/lab-decision/lab-decision.component').then(
                (m) => m.LabDecisionTabComponent,
              ),
          },
          {
            path: 'attribution',
            data: { breadcrumb: 'Attribution' },
            loadComponent: () =>
              import('./pages/lab-attribution/lab-attribution.component').then(
                (m) => m.LabAttributionTabComponent,
              ),
          },
          {
            path: 'trials',
            data: { breadcrumb: 'Trials' },
            loadComponent: () =>
              import('./pages/lab-trials/lab-trials.component').then(
                (m) => m.LabTrialsTabComponent,
              ),
          },
        ],
      },
      {
        matcher: idPathMatcher(['calibrations', ':id']),
        data: { breadcrumb: 'Calibration', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/lab-calibration/lab-calibration.component').then(
            (m) => m.LabCalibrationPageComponent,
          ),
      },
      {
        path: '**',
        data: { breadcrumb: 'Not found' },
        loadComponent: () =>
          import('./pages/lab-not-found/lab-not-found.component').then(
            (m) => m.LabNotFoundComponent,
          ),
      },
    ],
  },
];
