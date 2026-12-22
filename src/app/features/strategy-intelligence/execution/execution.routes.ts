import type { Routes } from '@angular/router';

import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';

/**
 * SMX SX-5 Execution Intelligence: `/strategy-intelligence/execution/*` (route `smx.read`, route table
 * `strategy-intelligence/execution`). Running the pass now (`smx.admin`) is gated in the status page.
 */
export const EXECUTION_INTELLIGENCE_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/ei-shell/ei-shell.component').then((m) => m.EiShellComponent),
    children: [
      {
        path: '',
        data: { breadcrumb: 'Status' },
        loadComponent: () =>
          import('./pages/ei-status/ei-status.component').then((m) => m.EiStatusPageComponent),
      },
      {
        path: 'chains',
        data: { breadcrumb: 'Execution chains' },
        loadComponent: () =>
          import('./pages/ei-chains/ei-chains.component').then((m) => m.EiChainsPageComponent),
      },
      {
        // One chain REVISION by row id (a divergence's evidence), as known at `?asOf=`.
        path: 'chains/by-id/:chainId',
        data: { breadcrumb: 'Chain revision', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/ei-chain/ei-chain.component').then((m) => m.EiChainPageComponent),
      },
      {
        path: 'chains/:orderId',
        data: { breadcrumb: 'Order chain', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/ei-chain/ei-chain.component').then((m) => m.EiChainPageComponent),
      },
      {
        path: 'strategy',
        data: { breadcrumb: 'Strategy decomposition' },
        loadComponent: () =>
          import('./pages/ei-strategy/ei-strategy.component').then(
            (m) => m.EiStrategyPageComponent,
          ),
      },
      {
        path: 'divergences',
        data: { breadcrumb: 'Divergences' },
        loadComponent: () =>
          import('./pages/ei-divergences/ei-divergences.component').then(
            (m) => m.EiDivergencesPageComponent,
          ),
      },
      {
        path: 'divergences/:id',
        data: { breadcrumb: 'Divergence', [REMOUNT_ON_PARAM_CHANGE]: true },
        loadComponent: () =>
          import('./pages/ei-divergence/ei-divergence.component').then(
            (m) => m.EiDivergencePageComponent,
          ),
      },
      {
        path: 'routes',
        data: { breadcrumb: 'Routes to research' },
        loadComponent: () =>
          import('./pages/ei-routes/ei-routes.component').then((m) => m.EiRoutesPageComponent),
      },
      {
        path: 'replay',
        data: { breadcrumb: 'Cost replay' },
        loadComponent: () =>
          import('./pages/ei-replay/ei-replay.component').then((m) => m.EiReplayPageComponent),
      },
    ],
  },
];
