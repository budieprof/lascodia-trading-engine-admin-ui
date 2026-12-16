import type { Routes } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';
import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';

/**
 * Research Studio: the studies list, one study's editor (studio.read; edits and runs gated inside), the organisation's
 * model bindings (W6), research governance (W8: data-use policy, dataset rights, quarantine review), the platform
 * operator switches (W10, `platform.research.manage`), moderated usability sessions (W10 T16) and Research Intelligence
 * (`intelligence/*`, `intel.read`). Static paths come before `:id`.
 */
export const RESEARCH_STUDIO_ROUTES: Routes = [
  {
    path: '',
    data: { breadcrumb: 'Research Studio' },
    loadComponent: () =>
      import('./pages/studies-page/studies-page.component').then((m) => m.StudiesPageComponent),
  },
  {
    path: 'bindings',
    data: { breadcrumb: 'Model bindings' },
    canActivate: [canAccessPath('research-studio/bindings')],
    loadComponent: () =>
      import('./pages/bindings-page/bindings-page.component').then((m) => m.BindingsPageComponent),
  },
  {
    path: 'governance',
    data: { breadcrumb: 'Research governance' },
    canActivate: [canAccessPath('research-studio/governance')],
    loadComponent: () =>
      import('./pages/governance-page/governance-page.component').then(
        (m) => m.GovernancePageComponent,
      ),
  },
  {
    path: 'ops',
    data: { breadcrumb: 'Studio operations' },
    canActivate: [canAccessPath('research-studio/ops')],
    loadComponent: () =>
      import('./pages/ops-page/ops-page.component').then((m) => m.OpsPageComponent),
  },
  {
    path: 'usability',
    data: { breadcrumb: 'Usability sessions' },
    canActivate: [canAccessPath('research-studio/usability')],
    loadComponent: () =>
      import('./pages/usability-page/usability-page.component').then(
        (m) => m.UsabilityPageComponent,
      ),
  },
  {
    // Research Intelligence (engine module RI): autonomous research — briefing, programmes & mandates, agent activity,
    // findings, freshness, dependencies, proposals, performance, autonomous deployment, imports, admin.
    path: 'intelligence',
    data: { breadcrumb: 'Research Intelligence' },
    canActivate: [canAccessPath('research-studio/intelligence')],
    loadChildren: () => import('./intelligence/ri.routes').then((m) => m.RI_ROUTES),
  },
  {
    path: ':id',
    // A fresh editor per study (review 2026-12-16): after "Fork" navigated /research-studio/2 → /3, Angular reused
    // the editor instance, whose ngOnInit had read the id once — the URL named the fork while the editor still showed
    // and SAVED to the source study. The app's RemountOnParamChangeStrategy refuses reuse for flagged routes when the
    // params differ, so every piece of the old study's state (draft, history, polling, tab sync) goes with it.
    // Leaving with unsaved draft edits still asks first (the guard runs on the old instance before it is destroyed).
    data: { breadcrumb: 'Study', [REMOUNT_ON_PARAM_CHANGE]: true },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/study-editor-page/study-editor-page.component').then(
        (m) => m.StudyEditorPageComponent,
      ),
  },
];
