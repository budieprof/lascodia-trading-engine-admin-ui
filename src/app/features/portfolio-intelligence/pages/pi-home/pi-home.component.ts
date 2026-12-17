import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData, TradingAccountDto } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { STATUS_TONE, decisionOf, isTerminal } from '../../model/pi-compare';
import { positiveId, utcDate } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

/**
 * Portfolio Intelligence landing: choose an account (the organisation's trading accounts — that list needs
 * `accounts.read`; without it, open one by id), open a statistic or comparison by id, and the organisation's newest
 * comparisons (PI-2; "not available yet" until the engine serves them).
 */
@Component({
  selector: 'app-pi-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-home-accounts">
      <div class="panel__head">
        <h2 id="pi-home-accounts">Accounts</h2>
        <app-refresh-button [refreshing]="accountsLoading()" (refresh)="loadAccounts()" />
      </div>
      <p class="muted small">
        Each account has an objective (derived from its risk profile until a person changes it), a
        timeline on one declared clock, its opportunity stream, its own cost model and a
        reconciliation against the reference ledger.
      </p>
      <app-rs-panel-state
        [state]="accounts()"
        emptyText="This organisation has no trading accounts."
        (retry)="loadAccounts()"
      />
      @if (accounts().data?.data; as rows) {
        @if (rows.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-home-accounts">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Broker</th>
                  <th scope="col">Type</th>
                  <th scope="col">Currency</th>
                  <th scope="col">Views</th>
                </tr>
              </thead>
              <tbody>
                @for (a of rows; track a.id) {
                  <tr>
                    <td>
                      <a
                        [routerLink]="['accounts', a.id, 'timeline']"
                        [attr.data-testid]="'pi-home-account-' + a.id"
                        >#{{ a.id }} {{ a.accountName ?? '' }}</a
                      >
                    </td>
                    <td>{{ a.brokerName ?? a.brokerServer ?? '—' }}</td>
                    <td>{{ a.accountType }}</td>
                    <td>{{ a.currency ?? '—' }}</td>
                    <td class="small">
                      <a [routerLink]="['accounts', a.id, 'objective']">Objective</a> ·
                      <a [routerLink]="['accounts', a.id, 'reconciliation']">Reconciliation</a> ·
                      <a [routerLink]="['accounts', a.id, 'comparisons']">What did it add?</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="pi-home-open">
      <h2 id="pi-home-open">Open by id</h2>
      <form
        class="filters"
        (submit)="$event.preventDefault(); open()"
        data-testid="pi-home-open-form"
      >
        <label>
          What
          <select name="kind" [ngModel]="openKind()" (ngModelChange)="openKind.set($event)">
            <option value="accounts">Account</option>
            <option value="statistics">Statistic</option>
            <option value="comparisons">Comparison</option>
          </select>
        </label>
        <label>
          Id
          <input
            class="input"
            name="id"
            inputmode="numeric"
            autocomplete="off"
            [ngModel]="openId()"
            (ngModelChange)="openId.set($event ?? '')"
            data-testid="pi-home-open-id"
          />
        </label>
        <button
          type="submit"
          class="btn btn-sm"
          [disabled]="!openTarget()"
          data-testid="pi-home-open-go"
        >
          Open
        </button>
      </form>
    </section>

    <section class="panel" aria-labelledby="pi-home-comparisons">
      <div class="panel__head">
        <h2 id="pi-home-comparisons">Newest comparisons</h2>
        <app-refresh-button [refreshing]="comparisonsLoading()" (refresh)="loadComparisons()" />
      </div>
      @if (comparisons(); as s) {
        @if (s.status === 'unavailable') {
          <p class="unavailable" role="status" data-testid="pi-home-comparisons-unavailable">
            <strong>Not available yet.</strong> {{ s.message }}
          </p>
        } @else {
          <app-rs-panel-state
            [state]="comparisonsPanel()"
            emptyText="No comparison has been queued in this organisation yet."
            (retry)="loadComparisons()"
          />
          @if (comparisonRows().length) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-home-comparisons">
                <caption class="small muted">
                  Times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Comparison</th>
                    <th scope="col">Status</th>
                    <th scope="col">Entry point</th>
                    <th scope="col">Account / backtest</th>
                    <th scope="col">Subject</th>
                    <th scope="col">Window (UTC)</th>
                    <th scope="col">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of comparisonRows(); track c.id) {
                    <tr>
                      <td>
                        <a [routerLink]="['comparisons', c.id]">#{{ c.id }}</a> · {{ c.kind }}
                      </td>
                      <td>
                        <span class="pill" [class]="'pill tone-' + tone(c.status)">{{
                          c.status
                        }}</span>
                      </td>
                      <td>{{ c.entryPoint }}</td>
                      <td>
                        @if (c.tradingAccountId) {
                          <a [routerLink]="['accounts', c.tradingAccountId, 'timeline']"
                            >Account #{{ c.tradingAccountId }}</a
                          >
                        } @else if (c.portfolioBacktestRunId) {
                          <a [routerLink]="['/portfolio-backtests', c.portfolioBacktestRunId]"
                            >Backtest #{{ c.portfolioBacktestRunId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td>{{ c.subjectStrategyId ? 'Strategy #' + c.subjectStrategyId : '—' }}</td>
                      <td>{{ day(c.windowFromUtc) }} → {{ day(c.windowToUtc) }}</td>
                      <td class="small clip">{{ summary(c) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      }
    </section>
  `,
})
export class PiHomePageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly compare = inject(PiCompareApiService);
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly accounts = signal<PanelState<PagedData<TradingAccountDto>>>(LOADING);
  readonly accountsLoading = signal(false);
  readonly comparisons = signal<PiState<PagedData<PortfolioComparisonDto>> | null>(null);
  readonly comparisonsLoading = signal(false);
  readonly comparisonsPanel = computed(() => {
    const s = this.comparisons();
    return s ? asPanel(s) : LOADING;
  });
  readonly comparisonRows = computed(() => {
    const s = this.comparisons();
    return s?.status === 'ready' ? (s.data?.data ?? []) : [];
  });

  readonly openKind = signal<'accounts' | 'statistics' | 'comparisons'>('accounts');
  readonly openId = signal('');
  readonly openTarget = computed(() => {
    const id = positiveId(String(this.openId()).trim());
    if (id === null) return null;
    const k = this.openKind();
    return k === 'accounts' ? ['accounts', id, 'timeline'] : [k, id];
  });

  ngOnInit(): void {
    this.loadAccounts();
    this.loadComparisons();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe(() => this.loadComparisons());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  loadAccounts(): void {
    this.accountsLoading.set(true);
    this.api
      .post<ResponseData<PagedData<TradingAccountDto>>>(
        '/trading-account/list',
        { currentPage: 1, itemCountPerPage: 100, filter: {}, sortBy: 'Id', sortDirection: 'asc' },
        { silent: true },
      )
      .subscribe({
        next: (r) => {
          this.accountsLoading.set(false);
          this.accounts.set(
            envelopeState(r, 'The engine refused the account list.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.accountsLoading.set(false);
          this.accounts.set(failureState(e, 'Could not load the accounts — open one by id below.'));
        },
      });
  }

  loadComparisons(): void {
    this.comparisonsLoading.set(true);
    this.compare.list({ itemCountPerPage: 20 }).subscribe({
      next: (r) => {
        this.comparisonsLoading.set(false);
        this.comparisons.set(
          piEnvelope(r, 'The engine refused the comparison list.', (d) => !d?.data?.length),
        );
      },
      error: (e) => {
        this.comparisonsLoading.set(false);
        this.comparisons.set(piFailure(e, 'Could not load comparisons.'));
      },
    });
  }

  open(): void {
    const t = this.openTarget();
    if (t) void this.router.navigate(['/portfolio-intelligence', ...t]);
  }

  tone(status: string): string {
    return STATUS_TONE[status] ?? 'muted';
  }

  summary(c: PortfolioComparisonDto): string {
    return (
      decisionOf(c)?.summary ?? c.failureReason ?? (isTerminal(c.status) ? '—' : 'In progress')
    );
  }

  day(iso: string): string {
    return utcDate(iso);
  }
}
