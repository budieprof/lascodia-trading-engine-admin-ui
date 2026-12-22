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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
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
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-rec-title">
      <div class="panel__head">
        <h2 id="pi-rec-title">Reconciliation against the reference ledger</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <form
        class="filters"
        (submit)="$event.preventDefault(); compute()"
        data-testid="pi-rec-fresh"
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
        <span class="muted small">≤ 400 days; nothing is stored or changed.</span>
      </form>

      <app-rs-panel-state [state]="state()" (retry)="load()" />

      @if (state().data; as d) {
        @if (d.report; as r) {
          <p class="small" data-testid="pi-rec-origin">
            {{
              d.stored ? 'Stored report #' + d.id + ' (the worker’s)' : 'Computed now, not stored'
            }}
            · computed {{ utc(r.computedAtUtc) }} · window {{ utc(r.fromUtc) }} →
            {{ utc(r.toUtc) }} · objective v{{ r.objectiveVersion }} · input digest
            <code>{{ r.inputDigest }}</code>
          </p>
          <div class="tiles">
            <div class="tile">
              <span class="tile__label">Status</span>
              <span
                class="tile__value"
                [class]="'tile__value tone-' + tone()"
                data-testid="pi-rec-status"
                >{{ r.status }}</span
              >
            </div>
            <div class="tile">
              <span class="tile__label">Tolerance</span
              ><span class="tile__value">{{ r.tolerancePct }}% of the month’s net</span>
            </div>
            <div class="tile">
              <span class="tile__label">Unexplained differences</span
              ><span class="tile__value" data-testid="pi-rec-diff-count">{{
                r.differences.length
              }}</span>
            </div>
            <div class="tile">
              <span class="tile__label">Labelled trades</span
              ><span class="tile__value">{{ unmatched() }} of {{ r.trades.length }}</span>
            </div>
            <div class="tile">
              <span class="tile__label">Missing-data periods</span
              ><span class="tile__value">{{ r.missingOpportunityPeriods.length }}</span>
            </div>
            <div class="tile">
              <span class="tile__label">Ledger self-check</span>
              <span class="tile__value" [class.bad]="!r.ledgerSelfCheck">{{
                r.ledgerSelfCheck ? 'passed' : 'FAILED'
              }}</span>
            </div>
          </div>

          <section class="panel" aria-labelledby="pi-rec-months">
            <h3 id="pi-rec-months">Months</h3>
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-rec-months-table">
                <caption class="small muted">
                  Calendar months (UTC) · amounts in
                  {{
                    r.currency
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Opening → closing</th>
                    <th scope="col">Actual change</th>
                    <th scope="col">Expected (trading + cash flows)</th>
                    <th scope="col">Difference</th>
                    <th scope="col">Tolerance</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of r.months; track m.monthStartUtc) {
                    <tr>
                      <td>{{ month(m.monthStartUtc) }}</td>
                      <td>{{ money(m.openingBalance) }} → {{ money(m.closingBalance) }}</td>
                      <td>
                        {{ m.actualChange === null ? 'unavailable' : signedMoney(m.actualChange) }}
                      </td>
                      <td>
                        {{ signedMoney(m.expectedChange) }} ({{ signedMoney(m.tradingNetResult) }} +
                        {{ signedMoney(m.cashFlows) }})
                      </td>
                      <td [class.bad]="!m.withinTolerance">
                        {{ m.difference === null ? 'unavailable' : signedMoney(m.difference) }}
                      </td>
                      <td>
                        ± {{ money(m.tolerance) }}
                        <span
                          class="pill"
                          [class]="'pill tone-' + (m.withinTolerance ? 'ok' : 'bad')"
                          >{{ m.withinTolerance ? 'within' : 'outside' }}</span
                        >
                      </td>
                      <td class="small">{{ m.note ?? '' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel" aria-labelledby="pi-rec-diffs">
            <h3 id="pi-rec-diffs">Unexplained differences</h3>
            @if (r.differences.length) {
              <ul data-testid="pi-rec-differences">
                @for (x of r.differences; track $index) {
                  <li>
                    <strong>{{
                      x.kind === 'missingBalance' ? 'Missing balance' : 'Unexplained'
                    }}</strong>
                    {{ utc(x.fromUtc) }} → {{ utc(x.toUtc)
                    }}{{ x.amount !== null ? ' · ' + signedMoney(x.amount, r.currency) : '' }} —
                    {{ x.detail }}
                  </li>
                }
              </ul>
            } @else {
              <p class="ok small">Every month is within tolerance; nothing unexplained.</p>
            }
          </section>

          <section class="panel" aria-labelledby="pi-rec-trades">
            <h3 id="pi-rec-trades">Trades matched or labelled</h3>
            @if (labels().length) {
              <ul class="small" data-testid="pi-rec-labels">
                @for (l of labels(); track l.label) {
                  <li>{{ l.count }} × {{ l.label }} ({{ signedMoney(l.net, r.currency) }})</li>
                }
              </ul>
            }
            @if (r.trades.length) {
              <details>
                <summary>Every closed trade ({{ r.trades.length }})</summary>
                <div
                  class="tbl-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Table — scrolls sideways when narrow"
                >
                  <table class="tbl" data-testid="pi-rec-trades-table">
                    <caption class="small muted">
                      Closed times in UTC
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Position</th>
                        <th scope="col">Closed</th>
                        <th scope="col">Symbol</th>
                        <th scope="col">Strategy</th>
                        <th scope="col">Net</th>
                        <th scope="col">Matched / label</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (t of r.trades; track t.positionId) {
                        <tr>
                          <td>
                            #{{ t.positionId }}{{ t.orderId ? ' · order #' + t.orderId : '' }}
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
                          <td [attr.data-testid]="'pi-rec-trade-net-' + t.positionId">
                            {{ signedMoney(t.netResult, r.currency) }}
                          </td>
                          <td>
                            @if (t.matched) {
                              <span class="pill tone-ok">matched</span>
                            } @else {
                              <span class="pill tone-warn">labelled</span> {{ t.label }}
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            } @else {
              <p class="muted small">No closed trade in the window.</p>
            }
          </section>

          <section class="panel" aria-labelledby="pi-rec-missing">
            <h3 id="pi-rec-missing">Missing opportunity data</h3>
            @if (r.missingOpportunityPeriods.length) {
              <ul class="small" data-testid="pi-rec-missing-list">
                @for (g of r.missingOpportunityPeriods; track $index) {
                  <li>
                    <strong>{{ availability(g.kind) }}</strong>: {{ utc(g.fromUtc) }} →
                    {{ utc(g.toUtc) }} — {{ g.reason }}
                  </li>
                }
              </ul>
            } @else {
              <p class="ok small">The opportunity stream is complete for the window.</p>
            }
          </section>
        }
      }
    </section>
  `,
})
export class PiReconciliationPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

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

  month(iso: string): string {
    return utcDate(iso).slice(0, 7);
  }

  availability(k: string): string {
    return availabilityLabel(k);
  }
}
