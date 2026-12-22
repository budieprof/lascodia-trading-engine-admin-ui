import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { RkSectionComponent } from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiScorecardViewComponent } from '../../components/pi-scorecard-view/pi-scorecard-view.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import type { ScorecardReport } from '../../types/pi-observe.types';

/**
 * The account’s PI-5 scorecard (FR-P24, `GET accounts/{id}/scorecard`; another organisation’s account is `-14`,
 * portfolio.read): prospective scores only, with denominators. Money is labelled with the account's currency (from the
 * account context) when the trading-account read gave it. Links to the organisation's scorecard and this account's decisions.
 */
@Component({
  selector: 'app-pi-account-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkSectionComponent,
    PiScorecardViewComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .links {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        margin: 0 0 10px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Scorecard — this account"
      hint="Every decision for this account scored at its horizon, with its denominators. Only prospective scores count."
      testId="pi-account-scorecard"
    >
      <ng-container rkToolbar>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <p class="links" data-testid="pi-acsc-links">
        <a routerLink="/portfolio-intelligence/scorecard">The organisation's scorecard</a>
        @if (ctx.accountId(); as id) {
          <a routerLink="/portfolio-intelligence/decisions" [queryParams]="{ accountId: id }"
            >This account's decisions</a
          >
        }
      </p>
      <app-pi-state
        [state]="state()"
        shape="kpis"
        unavailableTestId="pi-sc-unavailable"
        loadingLabel="Loading the scorecard…"
        (retry)="load()"
      >
        <a routerLink="/portfolio-intelligence">All accounts</a>
      </app-pi-state>
      @if (report(); as r) {
        <app-pi-scorecard-view
          [report]="r"
          [currency]="ctx.currency()"
          [asOf]="readAt()"
          [source]="'account #' + ctx.accountId()"
        />
      }
    </rk-section>
  `,
})
export class PiAccountScorecardPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<ScorecardReport>>(LOADING);
  readonly report = computed(() => (this.state().status === 'ready' ? this.state().data : null));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('scorecard').subscribe((t) => {
        if (t.event?.tradingAccountId == null || t.event.tradingAccountId === this.ctx.accountId())
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.scorecard(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the scorecard.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the scorecard.'));
      },
    });
  }
}
