import { Routes } from '@angular/router';
import { canAccess, canAccessPath } from '@core/auth/can-access.guard';
import { Permission } from '@core/auth/permissions.generated';
import { StrategiesPageComponent } from './pages/strategies-page/strategies-page.component';
import { StrategyDetailPageComponent } from './pages/strategy-detail-page/strategy-detail-page.component';
import { StrategyAnalyticsPageComponent } from './pages/strategy-analytics-page/strategy-analytics-page.component';
import { StrategiesComparePageComponent } from './pages/strategies-compare-page/strategies-compare-page.component';
import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';

export const STRATEGIES_ROUTES: Routes = [
  { path: '', component: StrategiesPageComponent, data: { breadcrumb: 'Strategies' } },
  // PRD FR-3.5: the allocation-weights surface lives at /strategy-portfolio
  // (Operator-gated, combines allocation + FWER report). Anyone hitting the
  // PRD-canonical /strategies/allocation URL — saved bookmark, command-palette
  // entry, doc link — is redirected to the real page rather than 404'ing.
  { path: 'allocation', redirectTo: '/strategy-portfolio', pathMatch: 'full' },
  {
    path: 'compare',
    canActivate: [canAccessPath('strategies/compare')],
    component: StrategiesComparePageComponent,
    data: { breadcrumb: 'Compare' },
  },
  {
    path: 'llm-proposals',
    canActivate: [canAccessPath('strategies/llm-proposals')],
    data: { breadcrumb: 'LLM Proposals' },
    loadComponent: () =>
      import('./pages/llm-proposals-page/llm-proposals-page.component').then(
        (m) => m.LlmProposalsPageComponent,
      ),
  },
  {
    path: 'rejections',
    canActivate: [canAccessPath('strategies/rejections')],
    data: { breadcrumb: 'Rejection Summary' },
    loadComponent: () =>
      import('./pages/rejection-summary-page/rejection-summary-page.component').then(
        (m) => m.RejectionSummaryPageComponent,
      ),
  },
  {
    path: 'templates',
    canActivate: [canAccessPath('strategies/templates')],
    data: { breadcrumb: 'Templates' },
    loadComponent: () =>
      import('./pages/templates-page/templates-page.component').then(
        (m) => m.TemplatesPageComponent,
      ),
  },
  {
    path: 'settings',
    canActivate: [canAccessPath('strategies/settings')],
    data: { breadcrumb: 'Settings' },
    loadComponent: () =>
      import('./pages/strategies-settings-page/strategies-settings-page.component').then(
        (m) => m.StrategiesSettingsPageComponent,
      ),
  },
  {
    // Pine script libraries (ADR-0027 §7). Declared before ':id' so it is never read as an id.
    path: 'libraries',
    canActivate: [canAccessPath('strategies/libraries')],
    data: { breadcrumb: 'Pine Libraries' },
    // PE-14: an unpublished library draft asks before the page is left.
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('@features/scripting/pages/libraries-page/libraries-page.component').then(
        (m) => m.LibrariesPageComponent,
      ),
  },
  {
    path: ':id/analytics',
    component: StrategyAnalyticsPageComponent,
    data: { breadcrumb: 'Analytics' },
  },
  {
    path: ':id/edit',
    // Saving is access.operator on the engine (PUT strategy/{id}, /script); without it the page only offered
    // controls that would be refused (A09 pre-screen: the route had no guard).
    canActivate: [canAccess(Permission.AccessOperator)],
    data: { breadcrumb: 'Edit' },
    // PE-06: leaving with an unsaved script or settings edit asks first.
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/strategy-edit-page/strategy-edit-page.component').then(
        (m) => m.StrategyEditPageComponent,
      ),
  },
  {
    path: ':id',
    component: StrategyDetailPageComponent,
    data: { breadcrumb: 'Detail' },
    // PE-14: an unsaved edit (the edit dialog, the Execution or Alerts tab) asks before leaving.
    canDeactivate: [unsavedChangesGuard],
  },
];
