import { Routes } from '@angular/router';
import { AccountsPageComponent } from './pages/accounts-page/accounts-page.component';
import { AccountDetailPageComponent } from './pages/account-detail-page/account-detail-page.component';
import { REMOUNT_ON_PARAM_CHANGE } from '@core/routing/remount-on-param-change.strategy';
import { canAccessPath } from '@core/auth/can-access.guard';

export const TRADING_ACCOUNTS_ROUTES: Routes = [
  { path: '', component: AccountsPageComponent },
  {
    // Engine B3: each account's swap policy, detection and suggestions. Before ':id', which would swallow it.
    path: 'swap-policy',
    canActivate: [canAccessPath('trading-accounts/swap-policy')],
    data: { breadcrumb: 'Swap policies' },
    loadComponent: () =>
      import('./swap-policy/pages/swap-policy-page.component').then(
        (m) => m.SwapPolicyPageComponent,
      ),
  },
  {
    path: ':id',
    component: AccountDetailPageComponent,
    data: { breadcrumb: 'Detail', [REMOUNT_ON_PARAM_CHANGE]: true },
  },
];
