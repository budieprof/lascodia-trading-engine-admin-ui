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
import { RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkKpiStripComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RK_TONES,
  rkStyleChart,
  num,
  shortSha,
  type RkChartTable,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  availabilityLabel,
  dateInputToIso,
  money,
  reconciliationTone,
  signedMoney,
  tradeLabels,
  utc,
  utcDate,
} from '../../model/pi-logic';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { reconciliationMonthsChart, reconciliationMonthsTable } from '../../model/pi-charts';
import { tradingRoute } from '../../model/pi-routes';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { AccountReconciliationDto } from '../../types/pi.types';

/**
 * Reconciliation (FR-P04): the account's observed balances against the reference ledger built from what it booked,
 * month by month within the tolerance; every unexplained difference and missing balance listed; every closed trade
 * matched to the opportunity stream or labelled (external, manual, before capture, capture gap); every missing
 * opportunity period listed. The stored (worker's) report is shown by default; "Compute now" asks the engine for a
 * fresh one over a window — READ-ONLY on the engine (nothing is stored or changed), so it needs no confirmation.
 */
@Component({
  selector: 'app-pi-reconciliation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PiStateComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkMiniChartComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
        margin: 0;
      }
      .headline {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 12px;
        border-radius: 999px;
        font-size: 15px;
        font-weight: 700;
        border: 1px solid currentColor;
        background: color-mix(in srgb, currentColor 10%, transparent);
      }
      .headline.tone-ok {
        color: var(--rk-tone-ok);
      }
      .headline.tone-warn {
        color: var(--rk-tone-warn);
      }
      .headline.tone-bad {
        color: var(--rk-tone-bad);
      }
      .origin {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .clock {
        margin: 0 0 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .ok-line {
        margin: 0;
        font-size: 12.5px;
        color: var(--rk-tone-ok);
      }
      .bars {
        list-style: none;
        margin: 0 0 8px;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        font-size: 12.5px;
      }
      .months-chart {
        padding: 10px 12px 0;
      }
      .trades-wrap {
        max-height: 460px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Reconciliation against the reference ledger"
      [level]="3"
      hint="Does the account's money reconcile with its trades and cash flows, month by month within the tolerance? Every unexplained difference, labelled trade and missing period is listed. The worker stores one; Compute now asks the engine for a fresh one."
      testId="pi-rec-section"
    >
      <form
        rkToolbar
        class="pi-toolbar"
        (submit)="$event.preventDefault(); compute()"
        data-testid="pi-rec-fresh"
        aria-label="Compute a fresh reconciliation (read-only)"
      >
        <label>
          From (UTC, optional)
          <input
            class="input"
            type="date"
            name="from"
            [ngModel]="from()"
            (ngModelChange)="from.set($event ?? '')"
          />
        </label>
        <label>
          To (UTC, optional)
          <input
            class="input"
            type="date"
            name="to"
            [ngModel]="to()"
            (ngModelChange)="to.set($event ?? '')"
          />
        </label>
        <button type="submit" class="btn btn-sm" data-testid="pi-rec-compute">
          Compute now (read-only)
        </button>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </form>

      <div class="pi-stack">
        <p class="origin">≤ 400 days; computing now stores and changes nothing.</p>
        <app-pi-state
          [state]="state()"
          shape="kpis"
          loadingLabel="Loading the reconciliation…"
          emptyText="No reconciliation yet — the reconciliation worker stores one for accounts with Portfolio Intelligence enabled."
          (retry)="load()"
        />

        @if (state().data; as d) {
          @if (d.report; as r) {
            <div class="head">
              <span class="headline" [class]="'headline tone-' + tone()">
                <span aria-hidden="true">{{ glyph() }}</span>
                <span data-testid="pi-rec-status">{{ r.status }}</span>
              </span>
              <rk-chip
                kind="fact"
                [key]="d.stored ? 'stored' : 'computed now'"
                [label]="d.stored ? 'report #' + d.id : 'not stored'"
              />
              <rk-chip
                kind="fact"
                key="objective"
                [label]="'v' + r.objectiveVersion"
                [route]="'../objective'"
              />
              <rk-chip
                kind="fact"
                key="input digest"
                [label]="sha(r.inputDigest)"
                [mono]="true"
                [hint]="r.inputDigest"
              />
            </div>
            <p class="origin" data-testid="pi-rec-origin">
              {{
                d.stored ? 'Stored report #' + d.id + ' (the worker’s)' : 'Computed now, not stored'
              }}
              · computed {{ utc(r.computedAtUtc) }} · window {{ utc(r.fromUtc) }} →
              {{ utc(r.toUtc) }} · objective v{{ r.objectiveVersion }} · input digest
              <code>{{ r.inputDigest }}</code>
            </p>

            <rk-kpi-strip
              [kpis]="kpis()"
              label="Reconciliation"
              [asOf]="r.computedAtUtc"
              [source]="
                (d.stored ? 'stored report #' + d.id : 'computed now') +
                ' · amounts in ' +
                r.currency
              "
            />

            <rk-section
              title="Months"
              [count]="r.months.length"
              countNoun="months"
              [level]="4"
              [flush]="true"
              hint="Calendar months in UTC (not the timeline's trading-day clock): actual balance change against trading result plus cash flows."
            >
              <div class="months-chart">
                <rk-mini-chart
                  title="Actual vs expected change, month by month"
                  [unit]="r.currency"
                  [note]="monthsNote()"
                  [options]="monthsChart()"
                  [table]="monthsTable()"
                  height="220px"
                  [alt]="monthsAlt()"
                  emptyMessage="No month in the report's window yet — the chart fills as the reconciliation covers whole UTC months."
                  testId="pi-rec-months-chart"
                  tableTestId="pi-rec-months-chart-table"
                  rowTestIdPrefix="pi-rec-months-chart-row"
                />
              </div>
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Months table">
                <table class="rk-table" data-testid="pi-rec-months-table">
                  <caption class="sr-only">
                    Calendar months (UTC) · amounts in
                    {{
                      r.currency
                    }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Month (UTC)</th>
                      <th scope="col" class="num">Opening ({{ r.currency }})</th>
                      <th scope="col" class="num">Closing ({{ r.currency }})</th>
                      <th scope="col" class="num">Actual change ({{ r.currency }})</th>
                      <th scope="col" class="num">Trading ({{ r.currency }})</th>
                      <th scope="col" class="num">Cash flows ({{ r.currency }})</th>
                      <th scope="col" class="num">Expected ({{ r.currency }})</th>
                      <th scope="col" class="num">Difference ({{ r.currency }})</th>
                      <th scope="col">Tolerance ({{ r.currency }})</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of r.months; track m.monthStartUtc) {
                      <tr>
                        <th scope="row">{{ month(m.monthStartUtc) }}</th>
                        <td class="num">{{ money(m.openingBalance) }}</td>
                        <td class="num">{{ money(m.closingBalance) }}</td>
                        <td class="num">
                          {{
                            m.actualChange === null ? 'unavailable' : signedMoney(m.actualChange)
                          }}
                        </td>
                        <td class="num">{{ signedMoney(m.tradingNetResult) }}</td>
                        <td class="num">{{ signedMoney(m.cashFlows) }}</td>
                        <td class="num">{{ signedMoney(m.expectedChange) }}</td>
                        <td class="num" [class.bad]="!m.withinTolerance">
                          {{ m.difference === null ? 'unavailable' : signedMoney(m.difference) }}
                        </td>
                        <td>
                          ± {{ money(m.tolerance) }}
                          <rk-chip
                            [tone]="m.withinTolerance ? 'ok' : 'bad'"
                            [label]="m.withinTolerance ? 'within' : 'outside'"
                            size="sm"
                          />
                        </td>
                        <td class="small">{{ m.note ?? '' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>

            <div class="pi-pair">
              <rk-section
                title="Unexplained differences"
                [count]="r.differences.length"
                countNoun="differences"
                [level]="4"
                [tone]="r.differences.length ? 'bad' : null"
                [flush]="r.differences.length > 0"
              >
                @if (r.differences.length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Unexplained differences table"
                  >
                    <table class="rk-table" data-testid="pi-rec-differences">
                      <caption class="sr-only">
                        Unexplained differences · UTC ·
                        {{
                          r.currency
                        }}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Kind</th>
                          <th scope="col">Period (UTC)</th>
                          <th scope="col" class="num">Amount ({{ r.currency }})</th>
                          <th scope="col">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (x of r.differences; track $index) {
                          <tr>
                            <td>
                              <strong>{{
                                x.kind === 'missingBalance' ? 'Missing balance' : 'Unexplained'
                              }}</strong>
                            </td>
                            <td>{{ utc(x.fromUtc) }} → {{ utc(x.toUtc) }}</td>
                            <td class="num">
                              {{
                                x.amount !== null
                                  ? signedMoney(x.amount, r.currency)
                                  : 'not measured'
                              }}
                            </td>
                            <td>{{ x.detail }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="ok-line">Every month is within tolerance; nothing unexplained.</p>
                }
              </rk-section>

              <rk-section
                title="Missing opportunity data"
                [count]="r.missingOpportunityPeriods.length"
                countNoun="periods"
                [level]="4"
                [tone]="r.missingOpportunityPeriods.length ? 'warn' : null"
                [flush]="r.missingOpportunityPeriods.length > 0"
              >
                @if (r.missingOpportunityPeriods.length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Missing opportunity data table"
                  >
                    <table class="rk-table" data-testid="pi-rec-missing-list">
                      <caption class="sr-only">
                        Periods without opportunity data · UTC
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Kind</th>
                          <th scope="col">Period (UTC)</th>
                          <th scope="col">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (g of r.missingOpportunityPeriods; track $index) {
                          <tr>
                            <td>
                              <strong>{{ availability(g.kind) }}</strong>
                            </td>
                            <td>{{ utc(g.fromUtc) }} → {{ utc(g.toUtc) }}</td>
                            <td>{{ g.reason }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="ok-line">The opportunity stream is complete for the window.</p>
                }
              </rk-section>
            </div>

            <rk-section
              title="Trades matched or labelled"
              [count]="r.trades.length"
              countNoun="closed trades"
              [level]="4"
              hint="Each closed trade is matched to the opportunity stream or labelled (external, manual, before capture, capture gap)."
            >
              @if (labels().length) {
                <ul class="bars" data-testid="pi-rec-labels">
                  @for (l of labels(); track l.label) {
                    <li>
                      <rk-chip tone="warn" [label]="l.count + ' × ' + l.label" size="sm" />
                      ({{ signedMoney(l.net, r.currency) }})
                    </li>
                  }
                </ul>
              }
              @if (r.trades.length) {
                <div
                  class="rk-table-wrap trades-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Closed trades table"
                >
                  <table class="rk-table" data-testid="pi-rec-trades-table">
                    <caption class="sr-only">
                      Closed trades · closed times in UTC · net in
                      {{
                        r.currency
                      }}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Position</th>
                        <th scope="col">Order</th>
                        <th scope="col">Signal</th>
                        <th scope="col">Closed (UTC)</th>
                        <th scope="col">Symbol</th>
                        <th scope="col">Strategy</th>
                        <th scope="col" class="num">Net ({{ r.currency }})</th>
                        <th scope="col">Matched / label</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (t of r.trades; track t.positionId) {
                        <tr>
                          <td>
                            <a
                              [routerLink]="positionRoute(t.positionId)"
                              [attr.data-testid]="'pi-rec-position-' + t.positionId"
                              >#{{ t.positionId }}</a
                            >
                          </td>
                          <td>
                            @if (orderRoute(t.orderId); as or) {
                              <a [routerLink]="or">#{{ t.orderId }}</a>
                            } @else {
                              —
                            }
                          </td>
                          <td>
                            @if (signalRoute(t.tradeSignalId); as sr) {
                              <a [routerLink]="sr">#{{ t.tradeSignalId }}</a>
                            } @else {
                              —
                            }
                          </td>
                          <td>{{ utc(t.closedAtUtc) }}</td>
                          <td>{{ t.symbol }}</td>
                          <td>
                            @if (t.strategyId) {
                              <a [routerLink]="['/strategies', t.strategyId]"
                                >#{{ t.strategyId }}</a
                              >
                            } @else {
                              —
                            }
                          </td>
                          <td class="num" [attr.data-testid]="'pi-rec-trade-net-' + t.positionId">
                            {{ signedMoney(t.netResult, r.currency) }}
                          </td>
                          <td>
                            @if (t.matched) {
                              <rk-chip tone="ok" label="matched" size="sm" />
                            } @else {
                              <rk-chip tone="warn" label="labelled" size="sm" /> {{ t.label }}
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="muted small">No closed trade in the window.</p>
              }
            </rk-section>
          }
        }
      </div>
    </rk-section>
  `,
})
export class PiReconciliationPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly theme = inject(ThemeService);

  readonly utc = utc;
  readonly money = money;
  readonly signedMoney = signedMoney;

  readonly from = signal('');
  readonly to = signal('');
  readonly state = signal<PanelState<AccountReconciliationDto>>(LOADING);
  readonly loading = signal(false);
  readonly report = computed(() => this.state().data?.report ?? null);
  readonly tone = computed(() => reconciliationTone(this.report()?.status ?? ''));
  readonly unmatched = computed(
    () => (this.report()?.trades ?? []).filter((t) => !t.matched).length,
  );
  readonly labels = computed(() => {
    const r = this.report();
    return r ? tradeLabels(r) : [];
  });
  private fresh = false;
  readonly glyph = computed(() => RK_TONES[this.tone()].glyph);

  /** Monthly reconciliation chart (from the report this tab already loaded — no other read). */
  readonly monthsChart = computed(() => {
    const r = this.report();
    if (!r || !r.months.length) return {};
    return rkStyleChart(
      reconciliationMonthsChart(r.months, r.currency),
      this.theme.theme() === 'dark',
      {
        legend: 'bottom',
      },
    );
  });

  readonly monthsTable = computed<RkChartTable | null>(() => {
    const r = this.report();
    if (!r || !r.months.length) return null;
    return reconciliationMonthsTable(r.months, r.currency, (v) => signedMoney(v));
  });

  readonly monthsNote = computed(() => {
    const r = this.report();
    if (!r) return null;
    const outside = r.months.filter((m) => !m.withinTolerance).length;
    return `UTC calendar months · ${num(outside)} of ${num(r.months.length)} outside the tolerance (larger ringed dot on the difference line) · an unavailable balance is a gap, not 0 · computed ${utc(r.computedAtUtc)}`;
  });

  readonly monthsAlt = computed(() => {
    const r = this.report();
    if (!r || !r.months.length) return 'No reconciliation months';
    return (
      'Monthly reconciliation in ' +
      r.currency +
      ': ' +
      r.months
        .map(
          (m) =>
            `${this.month(m.monthStartUtc)} actual ${m.actualChange === null ? 'unavailable' : signedMoney(m.actualChange)}, expected ${signedMoney(m.expectedChange)}, difference ${m.difference === null ? 'unavailable' : signedMoney(m.difference)} (${m.withinTolerance ? 'within' : 'outside'} tolerance)`,
        )
        .join('; ')
    );
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.report();
    if (!r) return [];
    const outside = r.months.filter((m) => !m.withinTolerance).length;
    return [
      {
        label: 'Tolerance',
        value: num(r.tolerancePct),
        unit: '% of the month’s net',
        caption: `${num(outside)} of ${num(r.months.length)} months outside`,
        tone: outside ? 'bad' : undefined,
      },
      {
        label: 'Unexplained differences',
        value: String(r.differences.length),
        caption: r.differences.length ? 'listed below' : 'nothing unexplained',
        tone: r.differences.length ? 'bad' : undefined,
        testId: 'pi-rec-diff-count',
      },
      {
        label: 'Labelled trades',
        value: `${this.unmatched()} of ${r.trades.length}`,
        caption: 'closed trades not matched to the stream',
        tone: this.unmatched() ? 'warn' : undefined,
      },
      {
        label: 'Missing-data periods',
        value: num(r.missingOpportunityPeriods.length),
        unit: 'periods',
        caption: 'opportunity stream without evidence',
        tone: r.missingOpportunityPeriods.length ? 'warn' : undefined,
      },
      {
        label: 'Ledger self-check',
        value: r.ledgerSelfCheck ? 'passed' : 'FAILED',
        caption: 'the reference ledger re-adds',
        tone: r.ledgerSelfCheck ? 'ok' : 'bad',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('reconciliation').subscribe((t) => {
        // A fresh (computed-now) report stays on screen until the person asks again; pushes refresh the stored one.
        if (this.fresh || t.cause === 'poll') return;
        if (
          !t.event ||
          t.event.tradingAccountId == null ||
          t.event.tradingAccountId === this.ctx.accountId()
        )
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.fresh = false;
    this.fetch({}, quiet);
  }

  compute(): void {
    this.fresh = true;
    this.fetch({
      fresh: true,
      from: dateInputToIso(this.from()),
      to: dateInputToIso(this.to(), true),
    });
  }

  private fetch(
    q: { fresh?: boolean; from?: string | null; to?: string | null },
    quiet = false,
  ): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.reconciliation(id, q).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the reconciliation.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the reconciliation.'));
      },
    });
  }

  sha(h: string | null | undefined): string {
    return shortSha(h);
  }

  positionRoute(id: number) {
    return tradingRoute.position(id);
  }

  orderRoute(id: number | null) {
    return tradingRoute.order(id);
  }

  signalRoute(id: number | null) {
    return tradingRoute.signal(id);
  }

  month(iso: string): string {
    return utcDate(iso).slice(0, 7);
  }

  availability(k: string): string {
    return availabilityLabel(k);
  }
}
