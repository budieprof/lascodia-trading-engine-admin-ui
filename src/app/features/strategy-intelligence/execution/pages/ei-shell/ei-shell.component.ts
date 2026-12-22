import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { ExecutionActivityService } from '../../services/execution-activity.service';

const TABS = [
  { path: '.', label: 'Status', exact: true, id: 'status' },
  { path: 'chains', label: 'Execution chains', id: 'chains' },
  { path: 'strategy', label: 'Strategy decomposition', id: 'strategy' },
  { path: 'divergences', label: 'Divergences', id: 'divergences' },
  { path: 'routes', label: 'Routes to research', id: 'routes' },
  { path: 'replay', label: 'Cost replay', id: 'replay' },
];

/**
 * SMX SX-5 Execution Intelligence (engine feat/sx5 51ada99af, area doc `docs/claude/smx.md` "SX-5 · Execution
 * Intelligence"): the gap between the research cost assumptions and realised execution — per-order chains (decision →
 * quote → claim → submission → acknowledgement → fill, each with its clock), the exact cost decomposition (spread +
 * delay + slippage + commission), divergences with their materiality evidence, routes to RI questions, the strategy-health
 * input and the cost-only replay. STRICTLY READ-SIDE: nothing here places, changes or sizes an order or changes a
 * strategy. Route `smx.read`; running the pass now `smx.admin`.
 */
@Component({
  selector: 'app-ei-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RkTabNavComponent, PageHeaderComponent],
  providers: [ExecutionActivityService],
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
      title="Execution intelligence"
      subtitle="Where realised execution departs from the research cost assumptions — decomposed exactly, routed to research. Read-side only: nothing here changes an order or a strategy."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="ei-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <rk-tab-nav label="Execution intelligence" [tabs]="navTabs()" testIdPrefix="ei-tab-" />
    <router-outlet />
  `,
})
export class EiShellComponent {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({ path: t.path, label: t.label, exact: !!t.exact, testId: 'ei-tab-' + t.id })),
  );
  readonly activity = inject(ExecutionActivityService);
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
