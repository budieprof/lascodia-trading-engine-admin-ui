import type { Routes } from '@angular/router';

import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';

/** Research Studio: the studies list and one study's editor (studio.read; edits and runs gated inside). */
export const RESEARCH_STUDIO_ROUTES: Routes = [
  {
    path: '',
    data: { breadcrumb: 'Research Studio' },
    loadComponent: () =>
      import('./pages/studies-page/studies-page.component').then((m) => m.StudiesPageComponent),
  },
  {
    path: ':id',
    data: { breadcrumb: 'Study' },
    // Leaving with unsaved draft edits asks first (they are also kept in this browser for recovery).
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/study-editor-page/study-editor-page.component').then((m) => m.StudyEditorPageComponent),
  },
];
