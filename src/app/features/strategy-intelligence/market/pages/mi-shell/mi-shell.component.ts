import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';

import {
  RkChipComponent,
  RkPageShellComponent,
  RkStateComponent,
  RkTabNavComponent,
  type RkTab,
} from '@shared/components/research-kit';

import { MarketActivityService } from '../../services/market-activity.service';
import { MarketStatusStore } from '../../services/market-status.store';

const TABS: RkTab[] = [
  { path: '.', label: 'Overview', exact: true, testId: 'mi-tab-overview' },
  { path: 'records', label: 'Regime history', testId: 'mi-tab-records' },
  { path: 'classifiers', label: 'Classifier versions', testId: 'mi-tab-classifiers' },
  { path: 'declines', label: 'Declines', testId: 'mi-tab-declines' },
  { path: 'comparisons', label: 'Comparisons', testId: 'mi-tab-comparisons' },
];

/**
 * SMX SX-2 Market Intelligence (engine `MarketIntelligenceController`; `docs/claude/smx.md` "SX-2"; plan §6 "Regime
 * history"): every regime label a strategy, model or desk acted on, kept as it was, with later views beside it, the
 * detector's error history per classifier version, declines attributed to the detector or the strategy, and
 * regime-aware vs regime-blind comparisons. READ-SIDE ONLY: nothing here changes a strategy, model, risk or order.
 * Owns the h1 and the ONE status read (`MarketStatusStore`) every page leads with — SX-2 ships off in production.
 * No realtime: there is no SX-2 hub event.
 */
@Component({
  selector: 'app-mi-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RkPageShellComponent,
    RkChipComponent,
    RkTabNavComponent,
    RkStateComponent,
  ],
  providers: [MarketStatusStore, MarketActivityService],
  template: `
    <rk-page-shell
      [level]="1"
      title="Market intelligence"
      eyebrow="SMX · SX-2 · read-side only"
      lede="Every regime label a strategy, model or desk acted on, kept as it was. Later views are kept beside it. Nothing here changes a strategy, model, risk or order."
      testId="mi-shell"
    >
      <ng-container rkStatus>
        <span data-testid="mi-effective"><rk-chip [state]="store.effective()" /></span>
        @if (store.status()?.captureBreakerOpen) {
          <span data-testid="mi-breaker"
            ><rk-chip
              tone="bad"
              label="Capture breaker open"
              hint="Capture notes exceeded their budget in this API process; new uses are dropped until it closes."
          /></span>
        }
      </ng-container>
      @if (store.forbidden()) {
        <rk-state
          status="noPermission"
          permission="smx.read"
          why="every Market intelligence read needs it"
        />
      } @else {
        <rk-tab-nav label="Market intelligence" [tabs]="tabs" testIdPrefix="mi-tab-" />
        <router-outlet />
      }
    </rk-page-shell>
  `,
})
export class MiShellComponent implements OnInit {
  readonly store = inject(MarketStatusStore);
  readonly tabs = TABS;

  constructor() {
    // Gap G1: a market.* push (or the fallback poll) re-reads the status every page leads with.
    inject(MarketActivityService, { optional: true })
      ?.changes('status')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.store.load());
  }

  ngOnInit(): void {
    this.store.load();
  }
}
