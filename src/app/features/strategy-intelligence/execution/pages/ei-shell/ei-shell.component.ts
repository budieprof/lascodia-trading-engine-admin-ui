import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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

import { EiUnitsControlComponent } from '../../components/ei-controls/ei-controls.component';
import { offSwitches } from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { ExecutionStatus } from '../../types/execution.types';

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
 * strategy. Route `smx.read`; running the pass now `smx.admin`. The shell owns the h1, the feed chip, the effective
 * on / off chip (from `GET status`) and the area-wide Units control.
 */
@Component({
  selector: 'app-ei-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RkTabNavComponent,
    RkPageShellComponent,
    RkChipComponent,
    EiUnitsControlComponent,
  ],
  providers: [ExecutionActivityService],
  styles: [
    `
      :host {
        display: block;
      }
      .feed {
        display: inline-flex;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="SMX · SX-5 · read-side only"
      title="Execution intelligence"
      lede="Where realised execution departs from the research cost assumptions, decomposed exactly and routed to research. Nothing here places, changes or sizes an order; costs are in pips, R or price units — never money."
    >
      <ng-container rkStatus>
        <span class="feed" role="status" data-testid="ei-feed"><rk-chip [state]="feed()" /></span>
        @if (effective(); as e) {
          <span data-testid="ei-effective"><rk-chip [state]="e" /></span>
        }
      </ng-container>
      <ng-container rkActions>
        <ei-units-control />
      </ng-container>
      <rk-tab-nav label="Execution intelligence" [tabs]="navTabs()" testIdPrefix="ei-tab-" />
      <router-outlet />
    </rk-page-shell>
  `,
})
export class EiShellComponent implements OnInit {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'ei-tab-' + t.id,
    })),
  );
  readonly activity = inject(ExecutionActivityService);
  private readonly api = inject(ExecutionApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly tabs = TABS;
  readonly status = signal<ExecutionStatus | null>(null);

  /** Polling is information, never an error: live ok, polling info, offline warn. */
  readonly feed = computed<RkState>(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? { tone: 'ok', label: 'Live updates' }
      : m === 'polling'
        ? { tone: 'info', label: 'Refreshing every 10 s' }
        : { tone: 'warn', label: 'Offline — retrying' };
  });

  readonly effective = computed<RkState | null>(() => {
    const s = this.status();
    if (!s) return null;
    const off = offSwitches(s);
    if (off)
      return {
        tone: 'neutral',
        label: `Switched off by an operator: ${off.join(' and ')}`,
        hint: 'Records are frozen until the switch is turned back on.',
      };
    return s.workerEnabled
      ? { tone: 'ok', label: 'Analysing' }
      : { tone: 'warn', label: 'Analysing on request only (worker off)' };
  });

  ngOnInit(): void {
    this.read();
    const sub = this.activity.changes('status').subscribe(() => this.read());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  private read(): void {
    // Advisory: the status page shows the full answer; a failure here just hides the chip.
    this.api.status().subscribe({
      next: (r) => this.status.set(r?.status && r.data ? r.data : null),
      error: () => this.status.set(null),
    });
  }
}
