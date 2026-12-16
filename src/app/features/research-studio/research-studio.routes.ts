import type { Routes } from '@angular/router';

import { canAccessPath } from '@core/auth/can-access.guard';
import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';

/**
 * Research Studio: the studies list, one study's editor (studio.read; edits and runs gated inside), the organisation's
 * model bindings (W6), research governance (W8: data-use policy, dataset rights, quarantine review), the platform
 * operator switches (W10, `platform.research.manage`) and moderated usability sessions (W10 T16). Static paths come
 * before `:id`.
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
    path: ':id',
    data: { breadcrumb: 'Study' },
    // Leaving with unsaved draft edits asks first (they are also kept in this browser for recovery).
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/study-editor-page/study-editor-page.component').then(
        (m) => m.StudyEditorPageComponent,
      ),
  },
];
