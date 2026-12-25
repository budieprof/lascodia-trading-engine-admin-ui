import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import {
  RkChipComponent,
  RkTabNavComponent,
  type RkState,
  type RkTab,
} from '@shared/components/research-kit';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { DiscoveryActivityService } from '../../services/discovery-activity.service';

const TABS = [
  { path: '.', label: 'Status & budgets', exact: true, id: 'status' },
  { path: 'admissions', label: 'Admissions', id: 'admissions' },
  { path: 'charges', label: 'Charges', id: 'charges' },
  { path: 'outcomes', label: 'Outcomes', id: 'outcomes' },
  { path: 'reopens', label: 'Reopens', id: 'reopens' },
  { path: 'revisit-check', label: 'Revisit check', id: 'revisit-check' },
  { path: 'reports', label: 'Monthly reports', id: 'reports' },
];

/** Related areas: where the split is edited (RI programmes) and the SX-4 strategy dossier. */
const RELATED = [
  {
    path: '/research-studio/intelligence/programmes',
    label: 'Split edited on RI › Programmes',
    testId: 'dq-rel-programmes',
  },
  {
    path: '/strategy-intelligence/dossier',
    label: 'SX-4 Strategy dossier',
    testId: 'dq-rel-dossier',
  },
];

/**
 * SMX SX-1 discovery queues (engine feat/sx1 83b3a22ae, area doc `docs/claude/smx.md` "Discovery queues"): the Explore /
 * Challenge / Revisit budgets of the month's research budget, every admission (and refused revisit), every charge
 * attributed from RI's ledgers, the outcomes with negative results preserved, the reopen decisions and the monthly
 * report. A Director extension: nothing here searches, ranks or applies anything; every view is for an optional observer.
 * Route `smx.read`; regenerating a report `smx.admin`; the split is changed on the RI programmes page (`intel.mandate`).
 * The feed chip is a HEALTH state (live ok, polling info, offline warn) — polling is never shown as an error.
 */
@Component({
  selector: 'app-discovery-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RkTabNavComponent, RkChipComponent, PageHeaderComponent],
  providers: [DiscoveryActivityService],
  styles: [
    `
      .related {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
        margin: 6px 0 10px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .related a {
        color: var(--accent);
        text-decoration: none;
      }
      .related a:hover {
        text-decoration: underline;
      }
      .related a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 4px;
      }
      .related .k {
        font-weight: 600;
      }
      .feed {
        display: inline-flex;
      }
    `,
  ],
  template: `
    <app-page-header
      title="Discovery queues"
      subtitle="Explore, Challenge and Revisit budgets of the research budget — every search charged, negative results kept. Optional observer views: the Director runs on its own and never waits for a reader."
    >
      <span class="feed" role="status" data-testid="dq-feed"><rk-chip [state]="feed()" /></span>
    </app-page-header>
    <rk-tab-nav label="Discovery queues" [tabs]="navTabs()" testIdPrefix="dq-tab-" />
    <nav class="related" aria-label="Related areas" data-testid="dq-related">
      <span class="k">Related</span>
      @for (r of related; track r.path) {
        @if (auth.canSeePath(r.path)) {
          <a [routerLink]="r.path" [attr.data-testid]="r.testId">{{ r.label }}</a>
        } @else {
          <span [attr.data-testid]="r.testId">{{ r.label }} (not open to you)</span>
        }
      }
    </nav>
    <router-outlet />
  `,
})
export class DiscoveryShellComponent {
  readonly auth = inject(AuthService);
  readonly activity = inject(DiscoveryActivityService);
  readonly tabs = TABS;
  readonly related = RELATED;
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'dq-tab-' + t.id,
    })),
  );
  readonly feed = computed<RkState>(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? { tone: 'ok', label: 'Live updates' }
      : m === 'polling'
        ? {
            tone: 'info',
            label: 'Refreshing every 10 s',
            hint: 'The live feed is down: the views re-read every 10 s.',
          }
        : { tone: 'warn', label: 'Offline — retrying' };
  });
}
