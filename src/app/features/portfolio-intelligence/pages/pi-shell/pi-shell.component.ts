import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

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
 * The shell holds the area's navigation and the realtime feed (`PiActivityService`, provided here so every page
 * shares one subscription and one safety poll).
 */
@Component({
  selector: 'app-pi-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageHeaderComponent],
  providers: [PiActivityService],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        border-bottom: 1px solid var(--border);
        margin: 4px 0 12px;
        padding: 0;
        list-style: none;
      }
      .tabs a {
        display: inline-block;
        padding: 6px 10px;
        border-radius: 6px 6px 0 0;
        color: var(--text-secondary);
        text-decoration: none;
        border-bottom: 2px solid transparent;
      }
      .tabs a.active {
        color: var(--text-primary, inherit);
        border-bottom-color: var(--accent, #2563eb);
        font-weight: 600;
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

    <nav aria-label="Portfolio Intelligence">
      <ul class="tabs">
        @for (t of tabs(); track t.path) {
          <li>
            <a
              [routerLink]="t.path"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: !!t.exact }"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="'pi-tab-' + (t.path === '.' ? 'accounts' : t.path)"
              >{{ t.label }}</a
            >
          </li>
        }
      </ul>
    </nav>

    <router-outlet />
  `,
})
export class PiShellComponent {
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
