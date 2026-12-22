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
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { EXECUTION_AREA, OUTCOME_TONE, delayText } from '../../model/execution-logic';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { CHAIN_OUTCOMES, type ExecutionChain } from '../../types/execution.types';

/**
 * Execution chains (`GET chains/list`, smx.read): the newest revision of each order's chain (as of an instant), newest
 * decision first — outcome, the lots requested and filled, decision → fill latency (unknown when a stage is unknown) and
 * the realised cost total (unknown when any component is). `?strategyId=` deep-links a strategy's chains.
 */
@Component({
  selector: 'app-ei-chains',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Execution chains</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter execution chains">
      <label>
        Strategy id
        <input
          class="input"
          name="strategy"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="ei-ch-strategy"
        />
      </label>
      <label>
        Trading account id
        <input class="input" name="account" inputmode="numeric" [(ngModel)]="account" />
      </label>
      <label>
        Symbol
        <input
          class="input"
          name="symbol"
          maxlength="20"
          [(ngModel)]="symbol"
          data-testid="ei-ch-symbol"
        />
      </label>
      <label>
        Outcome
        <select class="input" name="outcome" [(ngModel)]="outcome" data-testid="ei-ch-outcome">
          <option value="">Any</option>
          @for (o of outcomes; track o) {
            <option [value]="o">{{ o }}</option>
          }
        </select>
      </label>
      <label>
        Venue
        <select class="input" name="venue" [(ngModel)]="venue" data-testid="ei-ch-venue">
          <option value="">Paper and live</option>
          <option value="paper">Paper (demo accounts)</option>
          <option value="live">Live</option>
        </select>
      </label>
      <label>
        Decided from (UTC)
        <input class="input" type="datetime-local" name="from" [(ngModel)]="from" />
      </label>
      <label>
        Decided to (UTC)
        <input class="input" type="datetime-local" name="to" [(ngModel)]="to" />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="ei-ch-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No execution chain matches."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Execution chains">
        <table class="tbl" data-testid="ei-ch-table">
          <caption class="sr-only">
            Execution chains, newest decision first
          </caption>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Strategy · symbol</th>
              <th scope="col">Outcome</th>
              <th scope="col">Lots filled / requested</th>
              <th scope="col">Decision → fill</th>
              <th scope="col">Realised cost / unit</th>
              <th scope="col">Decided (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (c of rows(); track c.id) {
              <tr [attr.data-testid]="'ei-ch-row-' + c.orderId">
                <td>
                  <a
                    [routerLink]="[area, 'chains', c.orderId]"
                    [queryParams]="{ asOf: asOfParam() }"
                    >#{{ c.orderId }}</a
                  >
                  <div class="small muted">rev {{ c.revision }}</div>
                </td>
                <td>
                  {{ c.strategyId ? '#' + c.strategyId : 'no strategy' }} · {{ c.symbol }}
                  {{ c.side }}
                  <div class="small muted">
                    {{ c.executionType }}{{ c.isPaperAccount ? ' · paper' : ' · live' }}
                  </div>
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[c.outcome] ?? 'muted')">{{
                    c.outcome
                  }}</span>
                </td>
                <td>{{ c.filledLots }} / {{ c.requestedLots }}</td>
                <td>{{ delay(c.decisionToFillMs) }}</td>
                <td>{{ c.realised?.total ?? (c.realised ? 'unknown' : 'no fill') }}</td>
                <td>{{ utc(c.stages[0]?.atUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} chain(s)</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() * size >= total()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class EiChainsPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly outcomes = CHAIN_OUTCOMES;
  readonly tone = OUTCOME_TONE;
  readonly utc = utc;
  readonly delay = delayText;
  readonly size = 50;
  strategy = '';
  account = '';
  symbol = '';
  outcome = '';
  venue: '' | 'paper' | 'live' = '';
  from = '';
  to = '';
  asOf = '';
  readonly page = signal(1);
  readonly asOfParam = () => asOfIso(this.asOf);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ExecutionChain>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.symbol = q?.get('symbol') ?? '';
    const venue = q?.get('venue');
    if (venue === 'paper' || venue === 'live') this.venue = venue;
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('chains')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const problems: string[] = [];
    const strategyId = positiveId(this.strategy.trim());
    const accountId = positiveId(this.account.trim());
    if (this.strategy.trim() && strategyId === null)
      problems.push('The strategy id is a positive whole number.');
    if (this.account.trim() && accountId === null)
      problems.push('The account id is a positive whole number.');
    const f = asOfIso(this.from);
    const t = asOfIso(this.to);
    if (f && t && f > t) problems.push('From must not be after to.');
    if (problems.length) {
      this.problem.set(problems.join(' '));
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .chains({
        strategyId,
        tradingAccountId: accountId,
        symbol: this.symbol.trim() || null,
        outcome: this.outcome || null,
        venue: this.venue || null,
        from: f,
        to: t,
        asOf: asOfIso(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the chains.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the chains.'));
        },
      });
  }
}
