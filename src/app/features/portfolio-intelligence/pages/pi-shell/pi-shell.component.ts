import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { PiPauseBannerComponent } from '../../components/pi-pause-banner/pi-pause-banner.component';
import { PiActivityService } from '../../services/pi-activity.service';

interface Tab {
  path: string;
  label: string;
  exact?: boolean;
  permission?: string;
}

const TABS: Tab[] = [
  { path: '.', label: 'Accounts', exact: true },
  { path: 'policies', label: 'Policies', permission: Permission.PortfolioRead },
  { path: 'stress-runs', label: 'Stress lab', permission: Permission.PortfolioRead },
  { path: 'observations', label: 'Observations', permission: Permission.PortfolioRead },
  { path: 'commissions', label: 'Commissions', permission: Permission.PortfolioRead },
  { path: 'proposals', label: 'Proposals', permission: Permission.PortfolioRead },
  { path: 'benchmark', label: 'Benchmark', permission: Permission.PortfolioRead },
  { path: 'decisions', label: 'Decisions', permission: Permission.PortfolioRead },
  { path: 'scorecard', label: 'Scorecard', permission: Permission.PortfolioRead },
  { path: 'authority', label: 'Authority', permission: Permission.PortfolioRead },
  { path: 'applications', label: 'Applications', permission: Permission.PortfolioRead },
  { path: 'failure-behaviours', label: 'Failure behaviours', permission: Permission.PortfolioRead },
  { path: 'admin', label: 'Admin', permission: Permission.PortfolioAdmin },
];

/**
 * Portfolio Intelligence (engine module PI; plan §7, vision §6): the account as the unit of decision. The module runs
 * with nobody watching — objectives are derived, timelines and reconciliations are built by workers, comparisons are
 * queued by the pipeline — so every view here is for an OPTIONAL observer and every action is an optional override.
 * The shell holds the area's navigation, the realtime feed (`PiActivityService`, provided here so every page
 * shares one subscription and one safety poll) and the pause banner (`app-pi-pause-banner`, `GET pause-status`) —
 * account views are its children, so one banner covers them too.
 */
@Component({
  selector: 'app-pi-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RkTabNavComponent, PageHeaderComponent, PiPauseBannerComponent],
  providers: [PiActivityService],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .pause {
        margin: 8px 0;
      }
    `,
  ],
  template: `
    <app-page-header
      title="Portfolio Intelligence"
      subtitle="The account as the unit of decision. Optional observer views — the module derives, builds and compares on its own; nothing waits for you."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="pi-feed">
        {{ feedText() }}
      </span>
    </app-page-header>

    <rk-tab-nav label="Portfolio Intelligence" [tabs]="navTabs()" testIdPrefix="pi-tab-" />

    <!-- The run-state row (GET pause-status): shown only while work is paused; every page and account view sits below it. -->
    <app-pi-pause-banner class="pause" />

    <router-outlet />
  `,
})
export class PiShellComponent {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs().map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'pi-tab-' + (t.path === '.' ? 'accounts' : t.path),
    })),
  );
  readonly activity = inject(PiActivityService);
  private readonly auth = inject(AuthService);

  readonly tabs = computed(() =>
    TABS.filter((t) => !t.permission || this.auth.hasPermission(t.permission)),
  );

  readonly feedText = computed(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? 'Live updates'
      : m === 'polling'
        ? 'Refreshing every 10 s'
        : 'Offline — retrying';
  });
  readonly feedTone = computed(() => {
    const m = this.activity.mode();
    return m === 'live' ? 'ok' : m === 'polling' ? 'warn' : 'bad';
  });
}
