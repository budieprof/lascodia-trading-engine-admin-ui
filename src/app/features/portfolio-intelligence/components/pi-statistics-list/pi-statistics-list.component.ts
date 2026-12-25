import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { num, utcStamp } from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { clockLabel } from '../../model/pi-logic';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { totalOf } from '../../model/pi-totals';
import { PiApiService } from '../../services/pi-api.service';
import type { PortfolioListPage, PortfolioStatisticDto } from '../../types/pi.types';

/**
 * The engine's statistics (`GET statistics/list`, portfolio.read; contract §3), newest `computedAtUtc` first: the
 * organisation's (no filter, PI home), one account's or one comparison's. Each row is the statistic with its value, units
 * and currency, the clock it is aggregated on and when it was computed (UTC) — a link to its provenance page. Replaces
 * the browser's "recently opened" list (`pi-recent`, removed). Inline styles: used on several pages.
 */
@Component({
  selector: 'app-pi-statistics-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PiStateComponent],
  styles: [
    `
      :host {
        display: block;
      }
      .wrap {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }
      caption {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      th,
      td {
        padding: 5px 10px;
        text-align: left;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
        vertical-align: top;
      }
      th {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.02em;
        color: var(--text-secondary);
        word-break: keep-all;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .muted {
        color: var(--text-secondary);
      }
      a {
        color: var(--accent);
        text-decoration: underline;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .more {
        margin: 6px 10px;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <app-pi-state
      [state]="state()"
      shape="table"
      [count]="3"
      loadingLabel="Loading the statistics…"
      [emptyText]="emptyText()"
      [compact]="true"
      (retry)="load()"
    />
    @if (rows().length) {
      <div class="wrap" tabindex="0" role="region" [attr.aria-label]="label() + ' table'">
        <table [attr.data-testid]="testId()">
          <caption> {{ label() }} · newest computed first · times in UTC </caption>
          <thead>
            <tr>
              <th scope="col">Statistic</th>
              <th scope="col" class="num">Value</th>
              <th scope="col">Units</th>
              <th scope="col">Clock</th>
              @if (showScope()) {
                <th scope="col">Account / comparison</th>
              }
              <th scope="col">Computed (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr>
                <td>
                  <a [routerLink]="statRoute(r.id)" [attr.data-testid]="linkPrefix() + r.id">{{
                    r.name
                  }}</a>
                  <span class="muted"> #{{ r.id }}</span>
                </td>
                <td class="num">{{ r.value === null ? 'no value' : value(r.value) }}</td>
                <td>{{ unitText(r) }}</td>
                <td class="muted">{{ clock(r) }}</td>
                @if (showScope()) {
                  <td>
                    @if (r.tradingAccountId) {
                      <a [routerLink]="accountRoute(r.tradingAccountId)"
                        >Account #{{ r.tradingAccountId }}</a
                      >
                    }
                    @if (r.comparisonId) {
                      {{ r.tradingAccountId ? ' · ' : '' }}
                      <a [routerLink]="comparisonRoute(r.comparisonId)"
                        >Comparison #{{ r.comparisonId }}</a
                      >
                    }
                    @if (!r.tradingAccountId && !r.comparisonId) {
                      <span class="muted">none</span>
                    }
                  </td>
                }
                <td class="muted">{{ stamp(r.computedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (more(); as m) {
        <p class="more" role="note" [attr.data-testid]="testId() + '-more'">{{ m }}</p>
      }
    }
  `,
})
export class PiStatisticsListComponent implements OnInit {
  private readonly api = inject(PiApiService);

  readonly accountId = input<number | null>(null);
  readonly comparisonId = input<number | null>(null);
  readonly pageSize = input(20);
  readonly label = input('Statistics');
  readonly testId = input('pi-statistics');
  readonly linkPrefix = input('pi-statistic-');
  readonly emptyText = input<string>(
    'No statistic is stored here yet — the timeline and comparison workers compute them.',
  );

  readonly state = signal<PiState<PortfolioListPage<PortfolioStatisticDto>>>(LOADING);
  readonly rows = computed(() => {
    const s = this.state();
    return s.status === 'ready' ? (s.data?.data ?? []) : [];
  });
  /** The scope column only when the list is not already one account's or one comparison's. */
  readonly showScope = computed(() => this.accountId() === null && this.comparisonId() === null);
  readonly more = computed(() => {
    const s = this.state();
    if (s.status !== 'ready' || !s.data) return null;
    const total = totalOf(s.data.totals) ?? s.data.pager?.totalItemCount ?? null;
    const shown = this.rows().length;
    return total !== null && total > shown
      ? `The ${num(shown)} newest of ${num(total)} statistics are shown — each one is also linked from its comparison.`
      : null;
  });

  readonly statRoute = piRoute.statistic;
  readonly comparisonRoute = piRoute.comparison;
  accountRoute(id: number) {
    return piAccountRoute(id);
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.api
      .statistics({
        accountId: this.accountId(),
        comparisonId: this.comparisonId(),
        currentPage: 1,
        itemCountPerPage: this.pageSize(),
      })
      .subscribe({
        next: (r) =>
          this.state.set(
            piEnvelope(r, 'The engine refused the statistics list.', (d) => !d?.data?.length),
          ),
        error: (e) => this.state.set(piFailure(e, 'Could not load the statistics.')),
      });
  }

  value(v: number): string {
    return num(v);
  }

  /** "USD (account currency)" — units and currency each once. */
  unitText(s: Pick<PortfolioStatisticDto, 'units' | 'currency'>): string {
    if (!s.currency) return s.units;
    return s.units && s.units !== s.currency ? `${s.currency} (${s.units})` : s.currency;
  }

  clock(s: PortfolioStatisticDto): string {
    return clockLabel(s.clock, s.clockDescription);
  }

  stamp(iso: string): string {
    return utcStamp(iso);
  }
}
