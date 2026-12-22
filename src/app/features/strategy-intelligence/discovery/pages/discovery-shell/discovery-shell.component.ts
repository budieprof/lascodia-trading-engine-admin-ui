import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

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

/**
 * SMX SX-1 discovery queues (engine feat/sx1 83b3a22ae, area doc `docs/claude/smx.md` "Discovery queues"): the Explore /
 * Challenge / Revisit budgets of the month's research budget, every admission (and refused revisit), every charge
 * attributed from RI's ledgers, the outcomes with negative results preserved, the reopen decisions and the monthly
 * report. A Director extension: nothing here searches, ranks or applies anything; every view is for an optional observer.
 * Route `smx.read`; regenerating a report `smx.admin`; the split is changed on the RI programmes page (`intel.mandate`).
 */
@Component({
  selector: 'app-discovery-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RkTabNavComponent, PageHeaderComponent],
  providers: [DiscoveryActivityService],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  styles: [
    `
    `,
  ],
  template: `
    <app-page-header
      title="Discovery queues"
      subtitle="Explore, Challenge and Revisit budgets of the research budget — every search charged, negative results kept. Optional observer views: the Director runs on its own."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="dq-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <rk-tab-nav label="Discovery queues" [tabs]="navTabs()" testIdPrefix="dq-tab-" />
    <router-outlet />
  `,
})
export class DiscoveryShellComponent {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({ path: t.path, label: t.label, exact: !!t.exact, testId: 'dq-tab-' + t.id })),
  );
  readonly activity = inject(DiscoveryActivityService);
  readonly tabs = TABS;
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
