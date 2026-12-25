import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';

import {
  RkChipComponent,
  RkPageShellComponent,
  RkTabNavComponent,
  type RkState,
  type RkTab,
} from '@shared/components/research-kit';

import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyIntelligenceStatus } from '../../types/dossier.types';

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
 *
 * Research kit v2: the shell owns the page's h1 (`rk-page-shell` level 1), the feed is a neutral/health chip (polling is
 * the designed fallback, never red), and a switched-off platform / worker / organisation is said once here for every tab.
 */
@Component({
  selector: 'app-sd-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RkTabNavComponent, RkPageShellComponent, RkChipComponent],
  providers: [DossierActivityService],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="SMX · SX-4 · Strategy intelligence"
      title="Strategy dossier"
      lede="Why each strategy was admitted, what its retirement reviews found, what was learned and what would reopen it. Proposals only: nothing here pauses, resumes, retires or reactivates a strategy."
    >
      <span rkStatus role="status" data-testid="sd-feed"><rk-chip [state]="feed()" /></span>
      @if (switchedOff(); as off) {
        <p rkNotice class="notice notice--warn" role="status" data-testid="sd-switched-off">
          <span
            ><strong>Switched off by an operator</strong> — {{ off }}: no new admission records,
            reviews or rehabilitations are written. What was recorded stays readable.</span
          >
        </p>
      }
      <rk-tab-nav label="Strategy dossier" [tabs]="navTabs()" testIdPrefix="sd-tab-" />
      <router-outlet />
    </rk-page-shell>
  `,
})
export class SdShellComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'sd-tab-' + t.id,
    })),
  );
  readonly activity = inject(DossierActivityService);
  readonly tabs = TABS;
  readonly status = signal<StrategyIntelligenceStatus | null>(null);

  readonly feed = computed<RkState>(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? { tone: 'ok', label: 'Live updates' }
      : m === 'polling'
        ? {
            tone: 'info',
            label: 'Refreshing every 10 s',
            hint: 'Live updates are reconnecting; the pages poll meanwhile.',
          }
        : { tone: 'warn', label: 'Offline — retrying' };
  });

  /** Which switch is off, in words (null when all are on or the status was not read). */
  readonly switchedOff = computed(() => {
    const s = this.status();
    if (!s) return null;
    const off = [
      !s.platformEnabled ? 'the platform switch' : null,
      !s.workerEnabled ? 'the worker' : null,
      !s.organisationEnabled ? 'this organisation’s switch' : null,
    ].filter((x): x is string => !!x);
    return off.length ? off.join(', ') + ' is off' : null;
  });

  ngOnInit(): void {
    // One quiet read for the area-level "switched off" notice; a failure says nothing here (the Status tab shows it).
    this.api.status().subscribe({
      next: (r) => this.status.set(r?.status && r.data ? r.data : null),
      error: () => this.status.set(null),
    });
  }
}
