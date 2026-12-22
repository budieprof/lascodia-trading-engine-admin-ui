import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { DossierActivityService } from '../../services/dossier-activity.service';

const TABS = [
  { path: '.', label: 'Status', exact: true, id: 'status' },
  { path: 'strategies', label: 'Strategy dossier', id: 'strategies' },
  { path: 'admissions', label: 'Admission records', id: 'admissions' },
  { path: 'retirements', label: 'Retirement reviews', id: 'retirements' },
  { path: 'rehabilitations', label: 'Rehabilitations', id: 'rehabilitations' },
];

/**
 * SMX SX-4 Strategy Intelligence (engine feat/ri 548e89e6d, area doc `docs/claude/smx.md` "SX-4"): every strategy's dossier
 * — admission record versions, retirement reviews with their diagnosis (five situations, or insufficient evidence),
 * negative knowledge and reopen triggers (linked to RI-10 stops), and rehabilitations with their eligibility checks. SMX
 * PROPOSES, the lifecycle applies: nothing here pauses, resumes, retires or reactivates a strategy. Route `smx.read`;
 * proposing a rehabilitation (a NEW paused draft) `smx.manage`.
 */
@Component({
  selector: 'app-sd-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RkTabNavComponent, PageHeaderComponent],
  providers: [DossierActivityService],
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
      title="Strategy dossier"
      subtitle="Why each strategy was admitted, what its retirement reviews found, what was learned and what would reopen it. Proposals only: nothing here changes a strategy's lifecycle."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="sd-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <rk-tab-nav label="Strategy dossier" [tabs]="navTabs()" testIdPrefix="sd-tab-" />
    <router-outlet />
  `,
})
export class SdShellComponent {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({ path: t.path, label: t.label, exact: !!t.exact, testId: 'sd-tab-' + t.id })),
  );
  readonly activity = inject(DossierActivityService);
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
