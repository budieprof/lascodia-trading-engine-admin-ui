import { BackdropClickDirective } from '@shared/directives/click-boundary.directive';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  Component,
  ChangeDetectionStrategy,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DatePipe, DecimalPipe } from '@angular/common';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import type { ColDef } from 'ag-grid-community';
import { configHashColumn } from '@features/strategies/util/config-hash-column';
import type { EChartsOption } from 'echarts';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  forkJoin,
  map,
  Observable,
  of,
  throttleTime,
} from 'rxjs';

import { TradeSignalsService } from '@core/services/trade-signals.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import { NotificationService } from '@core/notifications/notification.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import type {
  ResponseData,
  TradeSignalDto,
  TradingAccountDto,
  PagedData,
  PagerRequest,
  TradeSignalStatus,
  TradeDirection,
} from '@core/api/api.types';

import { DataTableComponent } from '@shared/components/data-table/data-table.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { MetricCardComponent } from '@shared/components/metric-card/metric-card.component';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { PageContextService } from '@core/assistant/page-context.service';
import { CreateSignalDialogComponent } from '../../components/create-signal-dialog/create-signal-dialog.component';
import {
  SpotRecChartComponent,
  SpotRecChartRec,
} from '@shared/components/spot-rec-chart/spot-rec-chart.component';
import { ParkedRecsCockpitComponent } from '@features/pending-signal-recs/components/parked-recs-cockpit/parked-recs-cockpit.component';
import { EARejectionsPanelComponent } from '@features/ea-instances/components/ea-rejections-panel/ea-rejections-panel.component';
import { SignalPickupsPanelComponent } from '../../components/signal-pickups-panel/signal-pickups-panel.component';
import { SignalExposurePanelComponent } from '../../components/signal-exposure-panel/signal-exposure-panel.component';
import { assertEnvelopeOk } from '@core/api/load-error';

type StatusChip = 'all' | TradeSignalStatus;
type DirectionChip = 'all' | TradeDirection;

@Component({
  selector: 'app-signals-page',
  standalone: true,
  imports: [
    BackdropClickDirective,
    ModalA11yDirective,
    FormsModule,
    DatePipe,
    DecimalPipe,
    DataTableComponent,
    PageHeaderComponent,
    MetricCardComponent,
    ChartCardComponent,
    ConfirmDialogComponent,
    CreateSignalDialogComponent,
    SpotRecChartComponent,
    ParkedRecsCockpitComponent,
    EARejectionsPanelComponent,
    SignalPickupsPanelComponent,
    SignalExposurePanelComponent,
    RouterLink,
    RelativeTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-page-header
        title="Trade Signals"
        subtitle="Review pending signals, monitor strategy output, and act on the queue"
      >
        <!-- Header-size primary: the page's compact .btn rule (bulk bar) must not shrink it. -->
        <button
          class="btn btn-primary header-btn"
          type="button"
          (click)="showCreateDialog.set(true)"
        >
          + Create signal
        </button>
      </app-page-header>

      @if (showCreateDialog()) {
        <app-create-signal-dialog
          (closed)="showCreateDialog.set(false)"
          (created)="onSignalCreated()"
        />
      }

      <!-- Live signal book — net cross-currency exposure across not-yet-resolved
           signals, so concentration (correlated same-direction bets) is visible. -->
      <app-signal-exposure-panel />

      <!-- View tabs — main signals queue vs. parked LLM recs awaiting touch -->
      <nav class="view-tabs" role="tablist" aria-label="Signals view">
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="view() === 'signals'"
          (click)="view.set('signals')"
          [attr.aria-selected]="view() === 'signals'"
        >
          Signals
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="view() === 'parked'"
          (click)="view.set('parked')"
          [attr.aria-selected]="view() === 'parked'"
        >
          Parked recs
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="view() === 'rejections'"
          (click)="openRejectionsTab()"
          [attr.aria-selected]="view() === 'rejections'"
        >
          Account Rejections
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="view() === 'pickups'"
          (click)="openPickupsTab()"
          [attr.aria-selected]="view() === 'pickups'"
        >
          Signals Picked Up
        </button>
      </nav>

      @if (view() === 'parked') {
        <app-parked-recs-cockpit />
      } @else if (view() === 'rejections') {
        <!-- Per-account rejection view: pick an active account, see the
             signals it did NOT pick up and why. Reuses the exact
             presentation of the per-instance rejection panel via its
             account-scoped mode. -->
        <div class="rejections-view">
          <div class="account-picker">
            <label class="picker-label" for="rej-account">Trading account</label>
            <select
              id="rej-account"
              class="input"
              [ngModel]="selectedAccountId()"
              (ngModelChange)="selectedAccountId.set($event)"
            >
              <option [ngValue]="'all'">All accounts</option>
              @for (a of activeAccounts(); track a.id) {
                <option [ngValue]="a.id">
                  {{ a.accountName || a.accountId || 'Account #' + a.id }}
                  @if (a.brokerName) {
                    · {{ a.brokerName }}
                  }
                </option>
              }
            </select>
            @if (accountsLoading()) {
              <span class="muted">Loading accounts…</span>
            } @else if (activeAccounts().length === 0) {
              <span class="muted">No active trading accounts.</span>
            }
          </div>

          <app-ea-rejections-panel
            [allAccounts]="selectedAccountId() === 'all'"
            [tradingAccountId]="accountIdParam(selectedAccountId())"
            [accountNames]="accountNames()"
          />
        </div>
      } @else if (view() === 'pickups') {
        <!-- Per-account pick-up view: pick an active account, see the
             signals it DID pick up (created an order from). Exact inverse
             of the Account Rejections tab. Reuses the same shared active-
             account list; a separate selected-account signal keeps the two
             tabs' selections independent. -->
        <div class="rejections-view">
          <div class="account-picker">
            <label class="picker-label" for="pickup-account">Trading account</label>
            <select
              id="pickup-account"
              class="input"
              [ngModel]="pickupAccountId()"
              (ngModelChange)="pickupAccountId.set($event)"
            >
              <option [ngValue]="'all'">All accounts</option>
              @for (a of activeAccounts(); track a.id) {
                <option [ngValue]="a.id">
                  {{ a.accountName || a.accountId || 'Account #' + a.id }}
                  @if (a.brokerName) {
                    · {{ a.brokerName }}
                  }
                </option>
              }
            </select>
            @if (accountsLoading()) {
              <span class="muted">Loading accounts…</span>
            } @else if (activeAccounts().length === 0) {
              <span class="muted">No active trading accounts.</span>
            }
          </div>

          <app-signal-pickups-panel
            [allAccounts]="pickupAccountId() === 'all'"
            [tradingAccountId]="accountIdParam(pickupAccountId())"
            [accountNames]="accountNames()"
          />
        </div>
      } @else {
        <!-- KPI strip (6 dense tiles). Zero counts take the neutral tone; a tone means
             there is something there to look at. -->
        <div class="kpi-grid">
          <app-metric-card
            label="Pending now"
            [value]="pendingCount()"
            format="number"
            caption="awaiting approval"
            [dotColor]="pendingCount() > 0 ? '#FF9500' : '#8E8E93'"
          />
          <app-metric-card
            label="Approved today"
            [value]="approvedToday()"
            format="number"
            caption="since local midnight"
            [dotColor]="approvedToday() > 0 ? '#34C759' : '#8E8E93'"
          />
          <app-metric-card
            label="Rejected today"
            [value]="rejectedToday()"
            format="number"
            caption="since local midnight"
            [dotColor]="rejectedToday() > 0 ? '#FF3B30' : '#8E8E93'"
          />
          <app-metric-card
            label="Expired today"
            [value]="expiredToday()"
            format="number"
            caption="TTL ran out unexecuted"
            [dotColor]="expiredToday() > 0 ? '#FF9500' : '#8E8E93'"
          />
          <!-- No pending signal → no average ("0.00%" read as a measured zero). -->
          <app-metric-card
            label="Avg confidence"
            [value]="avgPendingConfidence() === null ? null : avgPendingConfidence()! * 100"
            format="percent"
            [caption]="
              avgPendingConfidence() === null ? 'no pending signals' : 'across pending signals'
            "
            [dotColor]="avgPendingConfidence() === null ? '#8E8E93' : '#0071E3'"
          />
          <app-metric-card
            label="ML disagreements"
            [value]="mlDisagreementCount()"
            format="number"
            caption="ML direction ≠ signal, 24h"
            [dotColor]="mlDisagreementCount() > 0 ? '#AF52DE' : '#8E8E93'"
          />
        </div>

        <!-- Filter toolbar — status + direction segments, search, ML toggle and the match
             count on one card (the venue-page toolbar). -->
        <div class="filter-row">
          <div class="chip-group" role="tablist" aria-label="Filter by status">
            @for (s of statusChips; track s) {
              <button
                type="button"
                role="tab"
                class="chip"
                [attr.data-status]="s === 'all' ? null : s"
                [class.active]="statusFilter() === s"
                (click)="statusFilter.set(s)"
                [attr.aria-selected]="statusFilter() === s"
              >
                {{ s === 'all' ? 'All' : s }}
                @if (statusCount(s) !== null) {
                  <span class="chip-count">{{ statusCount(s) | number }}</span>
                }
              </button>
            }
          </div>

          <div class="chip-group" role="tablist" aria-label="Filter by direction">
            @for (d of directionChips; track d) {
              <button
                type="button"
                role="tab"
                class="chip"
                [class.active]="directionFilter() === d"
                [class.buy]="d === 'Buy'"
                [class.sell]="d === 'Sell'"
                (click)="directionFilter.set(d)"
                [attr.aria-selected]="directionFilter() === d"
              >
                {{ d === 'all' ? 'All directions' : d }}
              </button>
            }
          </div>

          <div class="search-box">
            <input
              type="search"
              class="input search"
              placeholder="Symbol or ID…"
              aria-label="Filter by symbol or ID"
              [ngModel]="symbolFilter()"
              (ngModelChange)="symbolFilter.set($event)"
            />
          </div>

          <label
            class="toggle"
            [class.on]="mlDisagreementOnly()"
            title="Counts the recent signals whose ML direction disagrees (the figure beside it). The engine's signal list cannot filter on ML agreement, so the table is unaffected."
          >
            <input
              type="checkbox"
              [checked]="mlDisagreementOnly()"
              (change)="mlDisagreementOnly.set($any($event.target).checked)"
            />
            <span>ML disagrees only</span>
          </label>

          <span
            class="match-count"
            title="The KPIs above and this figure are computed over the most recent 500 signals; the chip counts are engine totals for the table, which pages through the full history."
          >
            {{ visibleSignals().length }} of the last {{ recentSignals().length }} signals match
          </span>
        </div>

        <!-- Charts row. With nothing generated in the last 24h both charts would be two
             260px boxes carrying one sentence; collapse them into a single slim note. -->
        @if (!metricsLoading() && signals24hCount() === 0) {
          <div class="charts-empty" role="status">
            <span class="charts-empty-dot"></span>
            <span class="charts-empty-title">Signal flow &amp; by symbol (24h)</span>
            <span class="charts-empty-text">No signals generated in the last 24h</span>
          </div>
        } @else {
          <div class="charts-row">
            <app-chart-card
              title="Signal Flow (24h)"
              subtitle="Hourly count by terminal status"
              [options]="hourlyVolumeChart()"
              height="220px"
              [loading]="metricsLoading()"
            />
            <app-chart-card
              title="By Symbol"
              subtitle="Last 24h, count by direction"
              [options]="bySymbolChart()"
              height="220px"
              [loading]="metricsLoading()"
            />
          </div>
        }

        <!-- Comprehensive table -->
        <app-data-table
          [columnDefs]="columns"
          [fetchData]="fetchData"
          [selectable]="true"
          (rowClick)="selectedDetail.set($event)"
        >
          <ng-template #bulkActions let-rows>
            <button
              class="btn btn-success"
              (click)="requestBulkApprove(rows)"
              [disabled]="processing()"
            >
              Approve {{ pendingInSelection(rows) }} pending
            </button>
            <button class="btn btn-danger" (click)="bulkReject(rows)" [disabled]="processing()">
              Reject {{ pendingInSelection(rows) }} pending
            </button>
          </ng-template>
        </app-data-table>
      }

      <!-- Detail modal: header (what / when), optional outcome banner, then the chart beside a
           compact trade-plan panel; actions in a quiet footer. All times are UTC. -->
      @if (selectedDetail(); as s) {
        <div class="sd-backdrop" (appBackdropClick)="selectedDetail.set(null)">
          <aside
            class="sd"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sd-title"
            appModalA11y
            (dismiss)="selectedDetail.set(null)"
          >
            <header class="sd-head">
              <div class="sd-titles">
                <div class="sd-title-row">
                  <h2 id="sd-title" class="sd-symbol">{{ s.symbol }}</h2>
                  <span
                    class="sd-dir"
                    [class.sd-dir--buy]="s.direction === 'Buy'"
                    [class.sd-dir--sell]="s.direction === 'Sell'"
                    >{{ s.direction === 'Buy' ? '↑ Buy' : '↓ Sell' }}</span
                  >
                  <span class="sd-status" [attr.data-status]="s.status">{{ s.status }}</span>
                </div>
                <div class="sd-meta">
                  <span>Signal #{{ s.id }}</span>
                  <span class="sep">·</span>
                  <a [routerLink]="['/strategies', s.strategyId]">Strategy #{{ s.strategyId }}</a>
                  @if (s.orderId !== null) {
                    <span class="sep">·</span>
                    <a [routerLink]="['/orders', s.orderId]">Order #{{ s.orderId }}</a>
                  }
                  <span class="sep">·</span>
                  <span [title]="(s.generatedAt | date: 'd MMM yyyy, HH:mm:ss' : 'UTC') + ' UTC'"
                    >generated {{ s.generatedAt | relativeTime }}</span
                  >
                </div>
              </div>
              <div class="sd-head-actions">
                <a class="sd-link" [routerLink]="['/trade-signals', s.id]">Full page ↗</a>
                <button
                  type="button"
                  class="sd-close"
                  (click)="selectedDetail.set(null)"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
            </header>

            @if (s.rejectionReason) {
              <div class="sd-banner" [class.sd-banner--soft]="s.status === 'Expired'">
                <span class="sd-banner-label">{{
                  s.status === 'Expired' ? 'Why it expired' : 'Why it stopped'
                }}</span>
                <span class="sd-banner-text">{{ reasonText(s.rejectionReason) }}</span>
                <code class="sd-banner-code">{{ s.rejectionReason }}</code>
              </div>
            }

            <div class="sd-body" [class.sd-body--nochart]="!canChart(s)">
              <!-- Chart pane — Entry / SL / TP over the bar window straddling generatedAt, via the
                   shared SpotRecChart (same as the Spot Analysis drawer and the Signal Detail page);
                   H1 because the TradeSignalDto does not carry a timeframe today. -->
              @if (canChart(s)) {
                <section class="sd-chart">
                  <app-spot-rec-chart
                    [symbol]="s.symbol ?? ''"
                    [timeframe]="'H1'"
                    [asOfUtc]="s.generatedAt"
                    [recommendations]="chartRecsFor(s)"
                  />
                </section>
              }

              <section class="sd-plan" aria-label="Trade plan">
                <h4>Trade plan</h4>
                <div class="sd-ladder">
                  <div class="sd-rung sd-rung--tp">
                    <span class="k">Take profit</span>
                    <span class="v">{{ formatPrice(s.takeProfit, s) }}</span>
                    <span class="d">{{ distanceText(s, s.takeProfit) }}</span>
                    @if (s.originalTakeProfit !== null && s.originalTakeProfit !== s.takeProfit) {
                      <!-- Engine shrunk the LLM's TP via SpotAnalysisTakeProfitShrinkage; the
                           original stays visible so the operator sees intent vs executed plan. -->
                      <span
                        class="sd-tp-orig"
                        [title]="
                          'LLM proposed ' +
                          formatPrice(s.originalTakeProfit, s) +
                          ' — shrunk to ' +
                          formatPrice(s.takeProfit, s) +
                          ' (' +
                          (tpReductionPct(s) ?? '0%') +
                          ' reduction of the profit-target distance) before the signal was filed.'
                        "
                        >LLM original {{ formatPrice(s.originalTakeProfit, s) }}
                        @if (tpReductionPct(s); as pct) {
                          <b>−{{ pct }}</b>
                        }
                      </span>
                    }
                  </div>
                  <div class="sd-rung sd-rung--entry">
                    <span class="k">Entry</span>
                    <span class="v">{{ formatPrice(s.entryPrice, s) }}</span>
                    <span class="d">{{ s.suggestedLotSize | number: '1.2-2' }} lots</span>
                  </div>
                  <div class="sd-rung sd-rung--sl">
                    <span class="k">Stop loss</span>
                    <span class="v">{{ formatPrice(s.stopLoss, s) }}</span>
                    <span class="d">{{ distanceText(s, s.stopLoss) }}</span>
                  </div>
                </div>

                <dl class="sd-facts">
                  <div>
                    <dt>Risk : reward</dt>
                    <dd>
                      {{ formatRR(s) }}
                      @if (hasImpossibleStop(s)) {
                        <span class="sd-flag" [title]="impossibleStopHint">⚠ Impossible stop</span>
                      }
                    </dd>
                  </div>
                  <div>
                    <dt>Confidence</dt>
                    <dd>
                      {{ s.confidence * 100 | number: '1.1-1' }}%
                      <span class="sd-meter"
                        ><i [style.width.%]="clampPct(s.confidence * 100)"></i
                      ></span>
                    </dd>
                  </div>
                </dl>

                <h4>ML scoring</h4>
                @if (s.mlModelId !== null) {
                  <dl class="sd-facts">
                    <div>
                      <dt>Model</dt>
                      <dd>#{{ s.mlModelId }}</dd>
                    </div>
                    <div>
                      <dt>Predicts</dt>
                      <dd
                        [class.buy]="s.mlPredictedDirection === 'Buy'"
                        [class.sell]="s.mlPredictedDirection === 'Sell'"
                      >
                        {{ s.mlPredictedDirection ?? '—' }}
                        @if (s.mlPredictedDirection && s.mlPredictedDirection !== s.direction) {
                          <span class="sd-disagree">disagrees</span>
                        }
                      </dd>
                    </div>
                    <div>
                      <dt>ML confidence</dt>
                      <dd>
                        {{
                          s.mlConfidenceScore !== null
                            ? (s.mlConfidenceScore * 100 | number: '1.1-1') + '%'
                            : '—'
                        }}
                      </dd>
                    </div>
                    <div>
                      <dt>Magnitude</dt>
                      <dd>
                        {{
                          s.mlPredictedMagnitude !== null
                            ? (s.mlPredictedMagnitude | number: '1.2-2') + ' pips'
                            : '—'
                        }}
                      </dd>
                    </div>
                  </dl>
                } @else {
                  <p class="sd-muted">No ML model was active when this signal was scored.</p>
                }

                <h4>Timeline (UTC)</h4>
                <ol class="sd-timeline">
                  <li>
                    <span class="dot"></span>
                    <span class="k">Generated</span>
                    <span class="v">{{ s.generatedAt | date: 'd MMM, HH:mm:ss' : 'UTC' }}</span>
                  </li>
                  <li [class.past]="isPast(s.expiresAt)">
                    <span class="dot"></span>
                    <span class="k">{{ isPast(s.expiresAt) ? 'Expired' : 'Expires' }}</span>
                    <span class="v">{{ s.expiresAt | date: 'd MMM, HH:mm:ss' : 'UTC' }}</span>
                  </li>
                </ol>
              </section>
            </div>

            @if (s.status !== 'Cancelled') {
              <footer class="sd-actions">
                <span class="sd-actions-hint">
                  @if (s.status === 'Pending') {
                    Awaiting approval
                  } @else {
                    Cancelling also closes any position or pending order it opened.
                  }
                </span>
                @if (s.status === 'Pending') {
                  <button
                    type="button"
                    class="sd-btn sd-btn--approve"
                    (click)="requestBulkApprove([s])"
                    [disabled]="processing()"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    class="sd-btn sd-btn--danger"
                    (click)="rejectSignal(s)"
                    [disabled]="processing()"
                  >
                    Reject
                  </button>
                }
                <button
                  type="button"
                  class="sd-btn sd-btn--danger"
                  (click)="cancelSignal(s)"
                  [disabled]="processing()"
                  title="Cancel the signal and close every position / pending order it opened"
                >
                  Cancel signal
                </button>
              </footer>
            }
          </aside>
        </div>
      }

      <!-- Bulk approve releases several live signals for execution at once; it
           fired straight from the bulk-bar button with no second step. -->
      <app-confirm-dialog
        [open]="pendingApproveRows().length > 0"
        title="Approve signals"
        [message]="
          'Approve ' +
          pendingApproveRows().length +
          ' pending signal' +
          (pendingApproveRows().length === 1 ? '' : 's') +
          ' (' +
          approveDialogIds() +
          ')? They are released to the trading accounts for execution.'
        "
        confirmLabel="Approve"
        confirmVariant="primary"
        [loading]="processing()"
        (confirm)="confirmBulkApprove()"
        (cancelled)="pendingApproveRows.set([])"
      />

      <app-confirm-dialog
        [open]="showRejectDialog()"
        title="Reject signal(s)"
        [message]="rejectDialogMessage()"
        confirmLabel="Reject"
        confirmVariant="destructive"
        [loading]="processing()"
        (confirm)="confirmReject()"
        (cancelled)="showRejectDialog.set(false)"
      />

      <app-confirm-dialog
        [open]="cancelTarget() !== null"
        title="Cancel signal"
        [message]="cancelDialogMessage()"
        confirmLabel="Cancel signal"
        confirmVariant="destructive"
        [loading]="processing()"
        (confirm)="confirmCancel()"
        (cancelled)="cancelTarget.set(null)"
      >
        <label class="cancel-reason">
          <span>Reason (recorded in the audit trail)</span>
          <textarea
            rows="2"
            maxlength="400"
            placeholder="e.g. thesis invalidated by the NFP print"
            [value]="cancelReason()"
            (input)="cancelReason.set($any($event.target).value)"
          ></textarea>
        </label>
      </app-confirm-dialog>
    </div>
  `,
  styleUrls: ['./signals-page.modal.scss'],
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      /* View tabs — Signals queue vs. parked LLM recs cockpit. Visual style
         mirrors the spread-reactive page so the affordance reads as the
         same kind of "switch what the page shows" everywhere. */
      .view-tabs {
        display: flex;
        gap: 4px;
        border-bottom: 1px solid var(--border, #e3e3e3);
        padding: 0;
      }
      .view-tab {
        height: 34px;
        padding: 0 14px;
        border: none;
        background: transparent;
        color: var(--text-secondary);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        font-family: inherit;
        cursor: pointer;
        border-bottom: 2px solid transparent;
        margin-bottom: -1px;
      }
      .view-tab:hover:not(.active) {
        color: var(--text-primary);
      }
      .view-tab.active {
        color: var(--text-primary);
        border-bottom-color: var(--accent, #0071e3);
        font-weight: var(--font-semibold);
      }
      /* Account Rejections tab */
      .rejections-view {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .account-picker {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        flex-wrap: wrap;
      }
      .picker-label {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .account-picker .input {
        min-width: 280px;
      }
      .picker-hint {
        margin: 0;
        padding: var(--space-4);
        text-align: center;
      }
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: var(--space-3);
      }
      @media (max-width: 1200px) {
        .kpi-grid {
          grid-template-columns: repeat(3, 1fr);
        }
      }
      @media (max-width: 720px) {
        .kpi-grid {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      /* One toolbar card (venue-page family): segments, search, toggle, count. */
      .filter-row {
        display: flex;
        gap: var(--space-2) var(--space-3);
        align-items: center;
        flex-wrap: wrap;
        padding: var(--space-3) var(--space-4);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
      }
      /* The seven status chips carry engine totals ("Expired 5,430"), so the
         track is wider than an 820 px tablet's content column; it wraps inside
         the column instead of pushing the page sideways. 17 px = half a
         one-row track (28 + 2×3), so a single row still reads as a pill. */
      .chip-group {
        display: inline-flex;
        flex-wrap: wrap;
        max-width: 100%;
        gap: 2px;
        padding: 3px;
        background: var(--bg-tertiary);
        border-radius: 17px;
      }
      .chip {
        height: 28px;
        padding: 0 12px;
        white-space: nowrap;
        border: none;
        background: transparent;
        color: var(--text-secondary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        font-family: inherit;
        border-radius: var(--radius-full);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .chip:hover:not(.active) {
        color: var(--text-primary);
      }
      .chip.active {
        background: var(--bg-secondary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm);
      }
      .chip[data-status='Pending'].active {
        color: #c93400;
      }
      .chip[data-status='Approved'].active,
      .chip[data-status='Executed'].active {
        color: #248a3d;
      }
      .chip[data-status='Rejected'].active {
        color: #d70015;
      }
      .chip.buy.active {
        color: #248a3d;
      }
      .chip.sell.active {
        color: #d70015;
      }
      .chip-count {
        background: var(--bg-tertiary);
        color: var(--text-tertiary);
        padding: 1px 7px;
        border-radius: var(--radius-full);
        font-size: 10px;
        font-variant-numeric: tabular-nums;
      }
      .chip.active .chip-count {
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .input {
        height: 32px;
        padding: 0 var(--space-3);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        outline: none;
      }
      .search-box {
        position: relative;
        flex: 0 1 220px;
        min-width: 160px;
      }
      .search-box::before {
        content: '⌕';
        position: absolute;
        left: 11px;
        top: 50%;
        transform: translateY(-52%);
        color: var(--text-tertiary);
        font-size: 15px;
        pointer-events: none;
      }
      .input.search {
        width: 100%;
        box-sizing: border-box;
        padding-left: 30px;
        border-radius: var(--radius-full);
      }
      .input:focus {
        border-color: var(--accent);
        box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.15);
      }
      .toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 12px;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-primary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        color: var(--text-secondary);
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
      }
      .toggle input {
        margin: 0;
        accent-color: var(--accent);
      }
      .toggle.on {
        border-color: var(--accent);
        color: var(--accent);
        background: rgba(0, 113, 227, 0.08);
      }
      .match-count {
        margin-left: auto;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .muted {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
      }

      /* Slim stand-in for the two chart cards when the last 24h is empty. */
      .charts-empty {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        background: var(--bg-secondary);
        border: 1px dashed var(--border);
        border-radius: var(--radius-md);
        font-size: var(--text-sm);
      }
      .charts-empty-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--text-tertiary);
        opacity: 0.6;
        flex: none;
      }
      .charts-empty-title {
        font-weight: var(--font-semibold);
        color: var(--text-primary);
      }
      .charts-empty-text {
        color: var(--text-tertiary);
      }
      .charts-row {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: var(--space-4);
      }
      @media (max-width: 1200px) {
        .charts-row {
          grid-template-columns: 1fr;
        }
      }

      .btn {
        height: 28px;
        padding: 0 var(--space-3);
        border: none;
        border-radius: var(--radius-full);
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        font-family: inherit;
        cursor: pointer;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      /* Page-header action at the app's normal header-button size. */
      .btn.header-btn {
        height: 36px;
        padding: 0 var(--space-4);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        color: #fff;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .btn-success {
        background: rgba(52, 199, 89, 0.15);
        color: var(--tone-green);
      }
      .btn-success:hover:not(:disabled) {
        background: rgba(52, 199, 89, 0.25);
      }
      .btn-danger {
        background: rgba(255, 59, 48, 0.15);
        color: #d70015;
      }
      .btn-danger:hover:not(:disabled) {
        background: rgba(255, 59, 48, 0.25);
      }

      /* Tighter horizontal cell padding so the fitted columns keep their headers on one line. */
      :host ::ng-deep .ag-theme-alpine .ag-header-cell,
      :host ::ng-deep .ag-theme-alpine .ag-cell {
        padding-left: 10px;
        padding-right: 10px;
      }

      /* The whole row opens the signal detail (chart) modal — advertise it. */
      :host ::ng-deep .ag-theme-alpine .ag-center-cols-container .ag-row {
        cursor: pointer;
      }
    `,
  ],
})
export class SignalsPageComponent {
  private readonly signalsService = inject(TradeSignalsService);
  private readonly accountsService = inject(TradingAccountsService);
  private readonly notifications = inject(NotificationService);
  private readonly realtime = inject(RealtimeService);
  private readonly relativeTimePipe = new RelativeTimePipe();
  private readonly dataTable = viewChild(DataTableComponent<TradeSignalDto>);

  // ── View tab — signals queue / parked recs / rejections / pick-ups ─────
  readonly view = signal<'signals' | 'parked' | 'rejections' | 'pickups'>('signals');

  // ── Account Rejections + Signals-Picked-Up tab state ──────────────────
  // Both tabs share the same active-account list (loaded once); each keeps
  // its own selected-account signal so switching tabs preserves selection.
  readonly activeAccounts = signal<TradingAccountDto[]>([]);
  /** Full accounts list (incl. inactive) — used only to label rows by account. */
  readonly allAccountsList = signal<TradingAccountDto[]>([]);
  readonly accountsLoading = signal(false);
  // 'all' = aggregate across every account (the default); a number selects one.
  readonly selectedAccountId = signal<number | 'all'>('all');
  readonly pickupAccountId = signal<number | 'all'>('all');

  /** id → display label, for the account column in the aggregate panels. */
  readonly accountNames = computed<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (const a of this.allAccountsList()) {
      map[a.id] = a.accountName || a.accountId || `#${a.id}`;
    }
    return map;
  });

  /** Map the picker value to the panel's tradingAccountId input (null in 'all' mode). */
  protected accountIdParam(v: number | 'all'): number | null {
    return v === 'all' ? null : v;
  }
  private accountsLoaded = false;

  // ── Filter signals ────────────────────────────────────────────────────
  readonly statusFilter = signal<StatusChip>('all');
  readonly directionFilter = signal<DirectionChip>('all');
  readonly symbolFilter = signal('');
  readonly mlDisagreementOnly = signal(false);

  readonly statusChips: StatusChip[] = [
    'all',
    'Pending',
    'Approved',
    'Executed',
    'Rejected',
    'Expired',
    'Cancelled',
  ];
  readonly directionChips: DirectionChip[] = ['all', 'Buy', 'Sell'];

  // ── Recent-signals snapshot for KPIs / charts ────────────────────────
  // Loaded separately from the paginated table so charts/KPIs don't fight
  // with the operator's pagination state. Refreshed on every realtime push.
  readonly recentSignals = signal<TradeSignalDto[]>([]);
  readonly metricsLoading = signal(true);

  readonly processing = signal(false);

  // ── Reject confirm state ─────────────────────────────────────────────
  readonly showRejectDialog = signal(false);
  readonly pendingRejectIds = signal<number[]>([]);
  readonly rejectDialogMessage = computed(() => {
    const ids = this.pendingRejectIds();
    if (ids.length === 1) return `Reject signal #${ids[0]}?`;
    return `Reject ${ids.length} pending signals?`;
  });

  // ── Cancel confirm state ─────────────────────────────────────────────
  readonly cancelTarget = signal<TradeSignalDto | null>(null);
  readonly cancelReason = signal('');
  readonly cancelDialogMessage = computed(() => {
    const s = this.cancelTarget();
    if (!s) return '';
    return (
      `Cancel signal #${s.id} (${s.direction} ${s.symbol})? It will never execute again, and every ` +
      `open position and pending order it produced will be closed immediately on every account.`
    );
  });

  readonly selectedDetail = signal<TradeSignalDto | null>(null);
  readonly showCreateDialog = signal(false);

  /**
   * Chart-eligibility predicate. The shared `SpotRecChart` needs a symbol
   * plus the full Entry / SL / TP triple to render reference lines; signals
   * missing any of these (e.g. an orphan row, or a manual-entry placeholder
   * that hasn't been priced) skip the chart silently rather than render an
   * empty plot.
   */
  canChart(s: TradeSignalDto): boolean {
    return !!s.symbol && s.entryPrice != null && s.stopLoss != null && s.takeProfit != null;
  }

  /**
   * Wraps the TradeSignal into the chart's rec-shape (singular array — the
   * signal carries one Entry / SL / TP triple, but the chart component is
   * the same multi-rec one the Spot Analysis Report drawer uses).
   */
  chartRecsFor(s: TradeSignalDto): SpotRecChartRec[] {
    return [
      {
        label: `Signal #${s.id} ${s.direction}`,
        action: s.direction,
        entryPrice: s.entryPrice,
        stopLoss: s.stopLoss,
        takeProfit: s.takeProfit,
      },
    ];
  }

  /**
   * Fired by `<app-create-signal-dialog>` after a successful signal creation.
   * Closes the dialog and refreshes the data table so the new row appears
   * without the operator having to manually reload.
   */
  onSignalCreated(): void {
    this.showCreateDialog.set(false);
    this.dataTable()?.loadData();
    this.loadRecent();
  }

  // ── Derived KPIs ──────────────────────────────────────────────────────
  private startOfToday = (): number => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };

  readonly pendingCount = computed(
    () => this.recentSignals().filter((s) => s.status === 'Pending').length,
  );
  readonly approvedToday = computed(() => this.countByStatusToday('Approved'));
  readonly rejectedToday = computed(() => this.countByStatusToday('Rejected'));
  readonly expiredToday = computed(() => this.countByStatusToday('Expired'));

  readonly avgPendingConfidence = computed<number | null>(() => {
    const pending = this.recentSignals().filter((s) => s.status === 'Pending');
    if (pending.length === 0) return null;
    return pending.reduce((sum, s) => sum + s.confidence, 0) / pending.length;
  });

  /** Signals generated in the last 24h — zero collapses the two chart cards into one note. */
  readonly signals24hCount = computed(() => {
    const cutoff = Date.now() - 24 * 3600_000;
    return this.recentSignals().filter((s) => new Date(s.generatedAt).getTime() >= cutoff).length;
  });

  readonly mlDisagreementCount = computed(() => {
    const cutoff = Date.now() - 24 * 3600_000;
    return this.recentSignals().filter(
      (s) =>
        new Date(s.generatedAt).getTime() >= cutoff &&
        s.mlPredictedDirection !== null &&
        s.mlPredictedDirection !== s.direction,
    ).length;
  });

  /**
   * Engine totals per status chip under the table's direction / symbol
   * filters — what clicking the chip lists. The chips counted the 500-signal
   * KPI window ("All 500") above a table reading "Showing 1–25 of 7,980".
   * Null until known; the chip then shows no number.
   */
  private readonly statusTotals = signal<Partial<Record<StatusChip, number | null>>>({});

  statusCount(s: StatusChip): number | null {
    return this.statusTotals()[s] ?? null;
  }

  /** The table's server filter minus status (direction + symbol search). */
  private baseSignalFilter(): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    const direction = this.directionFilter();
    const symbol = this.debouncedSymbol().trim();
    if (direction !== 'all') filter['direction'] = direction;
    if (symbol) filter['search'] = symbol;
    return filter;
  }

  private loadStatusTotals(): void {
    const base = this.baseSignalFilter();
    const calls = Object.fromEntries(
      this.statusChips.map((s) => [
        s,
        this.signalsService
          .list({
            currentPage: 1,
            itemCountPerPage: 1,
            filter: s === 'all' ? base : { ...base, status: s },
          })
          .pipe(
            map((r) => (r?.status === false ? null : (r.data?.pager?.totalItemCount ?? null))),
            catchError(() => of(null)),
          ),
      ]),
    );
    forkJoin(calls).subscribe((totals) => this.statusTotals.set(totals));
  }

  /** The symbol box, settled — the table and chip totals re-query on this, not per keystroke. */
  private readonly debouncedSymbol = toSignal(
    toObservable(this.symbolFilter).pipe(debounceTime(300), distinctUntilChanged()),
    { initialValue: '' },
  );

  // ── Visible filter (for "X of Y" + ML-disagreement client-side) ──────
  // Note: this drives only the indicator above; the paginated table fetches
  // server-side filtered data via fetchData.
  readonly visibleSignals = computed(() => {
    const st = this.statusFilter();
    const dir = this.directionFilter();
    const q = this.symbolFilter().toLowerCase().trim();
    const mlOnly = this.mlDisagreementOnly();
    return this.recentSignals().filter((s) => {
      if (st !== 'all' && s.status !== st) return false;
      if (dir !== 'all' && s.direction !== dir) return false;
      if (q && !((s.symbol ?? '').toLowerCase().includes(q) || String(s.id).includes(q))) {
        return false;
      }
      if (mlOnly && (s.mlPredictedDirection === null || s.mlPredictedDirection === s.direction)) {
        return false;
      }
      return true;
    });
  });

  // ── Charts ────────────────────────────────────────────────────────────
  readonly hourlyVolumeChart = computed<EChartsOption>(() => {
    const cutoff = Date.now() - 24 * 3600_000;
    const buckets = new Map<string, Record<string, number>>();
    // Pre-fill 24 hourly buckets so the x-axis is regular regardless of activity.
    for (let h = 23; h >= 0; h--) {
      const t = new Date(Date.now() - h * 3600_000);
      t.setMinutes(0, 0, 0);
      const k = t.toISOString().slice(11, 16);
      buckets.set(k, { Pending: 0, Approved: 0, Executed: 0, Rejected: 0, Expired: 0 });
    }
    for (const s of this.recentSignals()) {
      const ts = new Date(s.generatedAt).getTime();
      if (ts < cutoff) continue;
      const t = new Date(ts);
      t.setMinutes(0, 0, 0);
      const k = t.toISOString().slice(11, 16);
      const b = buckets.get(k);
      if (!b) continue;
      const status = s.status as keyof typeof b;
      b[status] = (b[status] ?? 0) + 1;
    }
    const xs = Array.from(buckets.keys());
    const total = Array.from(buckets.values()).reduce(
      (acc, b) => acc + Object.values(b).reduce((a, n) => a + n, 0),
      0,
    );
    if (total === 0) {
      return {
        title: {
          text: 'No signals generated in the last 24h',
          left: 'center',
          top: 'center',
          textStyle: { fontSize: 12, color: '#8E8E93' },
        },
      };
    }
    const series = [
      { name: 'Approved', color: '#34C759' },
      { name: 'Executed', color: '#0071E3' },
      { name: 'Pending', color: '#FF9500' },
      { name: 'Rejected', color: '#FF3B30' },
      { name: 'Expired', color: '#8E8E93' },
      { name: 'Cancelled', color: '#AF52DE' },
    ].map((s) => ({
      name: s.name,
      type: 'bar' as const,
      stack: 'count',
      itemStyle: { color: s.color },
      data: xs.map((x) => buckets.get(x)?.[s.name] ?? 0),
    }));
    return {
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0, textStyle: { fontSize: 10 } },
      grid: { top: 12, right: 16, bottom: 36, left: 36 },
      xAxis: { type: 'category', data: xs, axisLabel: { fontSize: 10, hideOverlap: true } },
      yAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10 } },
      series,
    };
  });

  readonly bySymbolChart = computed<EChartsOption>(() => {
    const cutoff = Date.now() - 24 * 3600_000;
    const counts = new Map<string, { buy: number; sell: number }>();
    for (const s of this.recentSignals()) {
      if (new Date(s.generatedAt).getTime() < cutoff) continue;
      if (!s.symbol) continue;
      const c = counts.get(s.symbol) ?? { buy: 0, sell: 0 };
      if (s.direction === 'Buy') c.buy++;
      else c.sell++;
      counts.set(s.symbol, c);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1].buy + b[1].sell - (a[1].buy + a[1].sell))
      .slice(0, 10);
    if (sorted.length === 0) {
      return {
        title: {
          text: 'No signals in last 24h',
          left: 'center',
          top: 'center',
          textStyle: { fontSize: 12, color: '#8E8E93' },
        },
      };
    }
    return {
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0, textStyle: { fontSize: 10 } },
      grid: { top: 12, right: 16, bottom: 36, left: 70 },
      xAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10 } },
      yAxis: { type: 'category', data: sorted.map(([s]) => s), axisLabel: { fontSize: 10 } },
      series: [
        {
          name: 'Buy',
          type: 'bar',
          stack: 'dir',
          itemStyle: { color: '#34C759' },
          data: sorted.map(([, c]) => c.buy),
        },
        {
          name: 'Sell',
          type: 'bar',
          stack: 'dir',
          itemStyle: { color: '#FF3B30' },
          data: sorted.map(([, c]) => c.sell),
        },
      ],
    };
  });

  // ── Lifecycle ────────────────────────────────────────────────────────
  private readonly pageContext = inject(PageContextService);

  constructor() {
    this.pageContext.publish(() => ({
      headline: 'Trade signals for the selected account scope',
      filters: { status: this.statusFilter(), symbol: this.symbolFilter() || null },
    }));

    this.loadRecent();

    // The status / direction / symbol filters only fed fetchData, and nothing
    // re-ran it: clicking "Rejected" lit the chip and left the table listing
    // every signal. Reload from page 1 whenever one settles. The first run
    // (at creation) is skipped — the table does its own initial load.
    let first = true;
    effect(() => {
      this.statusFilter();
      this.directionFilter();
      this.debouncedSymbol();
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        const table = this.dataTable();
        if (table) {
          table.currentPage.set(1);
          table.loadData();
        }
        this.loadStatusTotals();
      });
    });

    // Realtime push — coalesce bursts so generation storms don't trigger 50
    // refetches in 2 seconds. 1s leading+trailing keeps the feed live without
    // hammering /trade-signal/list.
    this.realtime
      .on('tradeSignalCreated')
      .pipe(throttleTime(1_000, undefined, { leading: true, trailing: true }), takeUntilDestroyed())
      .subscribe(() => {
        this.loadRecent();
        this.dataTable()?.loadData();
      });
  }

  /** Switches to the Account Rejections tab (shared active-account load). */
  openRejectionsTab(): void {
    this.view.set('rejections');
    this.ensureAccountsLoaded();
  }

  /**
   * Switches to the Signals-Picked-Up tab. Exact inverse of the rejections
   * tab — same active-account list, but the account-scoped panel lists the
   * orders (i.e. picked-up signals) instead of the rejections.
   */
  openPickupsTab(): void {
    this.view.set('pickups');
    this.ensureAccountsLoaded();
  }

  /**
   * Lazily loads the active trading accounts on first open of either the
   * rejections or pick-ups tab. Accounts are sourced from the same
   * `/trading-account/list` endpoint the Accounts page uses, filtered
   * client-side to `isActive` — the operator only rejects/picks-up on
   * live accounts. Shared by both tabs so the fetch runs at most once.
   */
  private ensureAccountsLoaded(): void {
    if (this.accountsLoaded) return;
    this.accountsLoaded = true;
    this.accountsLoading.set(true);
    this.accountsService
      .list({ currentPage: 1, itemCountPerPage: 500, filter: null })
      .pipe(
        map((r) => r.data?.data ?? []),
        catchError(() => of([] as TradingAccountDto[])),
      )
      .subscribe((all) => {
        this.allAccountsList.set(all);
        this.activeAccounts.set(all.filter((a) => a.isActive));
        this.accountsLoading.set(false);
        // Both tabs default to 'all' (aggregate) so they populate immediately —
        // no empty "select an account" page and no per-account guessing.
      });
  }

  private loadRecent(): void {
    this.metricsLoading.set(true);
    // Big page so KPIs cover today's activity without paginating. Capped at
    // 500 — the engine's PagerRequest doesn't allow unbounded pulls.
    this.signalsService
      .list({ currentPage: 1, itemCountPerPage: 500 })
      .pipe(
        map((r) => r.data?.data ?? []),
        catchError(() => of([] as TradeSignalDto[])),
      )
      .subscribe((rows) => {
        this.recentSignals.set(rows);
        this.metricsLoading.set(false);
      });
    // Same triggers (open, push, an action) move the chip totals.
    this.loadStatusTotals();
  }

  private countByStatusToday(status: TradeSignalStatus): number {
    const start = this.startOfToday();
    return this.recentSignals().filter(
      (s) => s.status === status && new Date(s.generatedAt).getTime() >= start,
    ).length;
  }

  // ── Table ────────────────────────────────────────────────────────────
  // Fitted to a 1440px content column: the shared table's 88px default minimum
  // put 16 columns past the card edge, so every column states its own width and
  // related figures share a two-line cell (source + strategy under the symbol,
  // ML direction over its score, SL over TP, generated over expires). Cell
  // renderers return HTML outside this component's style scope — inline styles
  // only, and data-derived text is escaped. The theme makes .ag-cell a flex row,
  // so numbers are right-aligned with justify-content, not text-align.
  readonly columns: ColDef<TradeSignalDto>[] = [
    {
      headerName: 'ID',
      field: 'id',
      width: 64,
      minWidth: 64,
      sortable: true,
      cellStyle: { color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' },
    },
    {
      headerName: 'Symbol',
      headerTooltip: 'Symbol · source (Auto = strategy worker, Manual = admin UI) · strategy',
      field: 'symbol',
      flex: 1,
      minWidth: 112,
      cellRenderer: (p: { data?: TradeSignalDto }) => {
        const d = p.data;
        if (!d) return '';
        const src = d.isManual
          ? `<span title="Hand-authored via the admin UI" style="color:#8A2BE2;background:rgba(138,43,226,0.12);padding:0 6px;border-radius:999px;font-size:10px;font-weight:600;line-height:15px">Manual</span>`
          : `<span title="Generated by a strategy worker">Auto</span>`;
        const strat = d.strategyId != null ? ` · #${d.strategyId}` : '';
        return (
          `<div style="display:flex;flex-direction:column;justify-content:center;height:100%;min-width:0;line-height:1.3">` +
          `<span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(d.symbol ?? '—')}</span>` +
          `<span style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-tertiary);white-space:nowrap">${src}${strat}</span></div>`
        );
      },
    },
    {
      headerName: 'Dir',
      field: 'direction',
      width: 74,
      minWidth: 74,
      cellRenderer: (p: { value: string }) => {
        const isBuy = p.value === 'Buy';
        const color = isBuy ? '#248A3D' : '#D70015';
        const bg = isBuy ? 'rgba(52,199,89,0.12)' : 'rgba(255,59,48,0.12)';
        return `<span style="color:${color};background:${bg};padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap">${isBuy ? '↑' : '↓'} ${escapeHtml(p.value ?? '')}</span>`;
      },
    },
    {
      headerName: 'Conf',
      headerTooltip: 'Signal confidence',
      field: 'confidence',
      width: 70,
      minWidth: 70,
      cellStyle: { justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
      valueFormatter: (p) => (p.value != null ? `${(p.value * 100).toFixed(1)}%` : '—'),
    },
    {
      headerName: 'ML',
      headerTooltip:
        'ML predicted direction (≠ when it disagrees with the signal) over the ML score',
      field: 'mlPredictedDirection',
      width: 78,
      minWidth: 78,
      cellRenderer: (p: { value: string | null; data?: TradeSignalDto }) => {
        if (!p.value || !p.data) return `<span style="color:#8E8E93;font-size:11px">—</span>`;
        const disagrees = p.value !== p.data.direction;
        const color = disagrees ? '#8A2BE2' : p.value === 'Buy' ? '#248A3D' : '#D70015';
        const arrow = p.value === 'Buy' ? '↑' : '↓';
        const tag = disagrees
          ? `<span title="ML disagrees with the signal direction" style="color:#8A2BE2;font-size:10px;font-weight:700;margin-left:4px">≠</span>`
          : '';
        const score = p.data.mlConfidenceScore;
        const scoreText = score != null ? `${(score * 100).toFixed(1)}%` : '—';
        return (
          `<div style="display:flex;flex-direction:column;justify-content:center;height:100%;line-height:1.3">` +
          `<span style="color:${color};font-size:11.5px;font-weight:600;white-space:nowrap">${arrow} ${escapeHtml(p.value)}${tag}</span>` +
          `<span title="ML score" style="font-size:11px;color:var(--text-tertiary);font-variant-numeric:tabular-nums">${scoreText}</span></div>`
        );
      },
    },
    {
      headerName: 'Entry',
      field: 'entryPrice',
      width: 108,
      minWidth: 108,
      cellStyle: { justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
      valueFormatter: (p) => this.formatPrice(p.value, p.data),
    },
    {
      headerName: 'SL / TP',
      headerTooltip: 'Stop loss (top) and take profit (bottom)',
      field: 'stopLoss',
      width: 126,
      minWidth: 126,
      cellRenderer: (p: { data?: TradeSignalDto }) => {
        const d = p.data;
        if (!d) return '';
        const line = (tag: string, color: string, v: number | null | undefined) =>
          `<span style="display:flex;justify-content:flex-end;gap:6px;white-space:nowrap"><span style="font-size:9.5px;font-weight:700;letter-spacing:.04em;color:${color}">${tag}</span><span style="font-variant-numeric:tabular-nums">${escapeHtml(this.formatPrice(v ?? null, d))}</span></span>`;
        return (
          `<div style="display:flex;flex-direction:column;justify-content:center;height:100%;width:100%;line-height:1.3;font-size:12px">` +
          line('SL', '#D70015', d.stopLoss) +
          line('TP', '#248A3D', d.takeProfit) +
          `</div>`
        );
      },
    },
    {
      headerName: 'R:R',
      colId: 'rr',
      width: 78,
      minWidth: 78,
      cellStyle: { justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
      valueGetter: (p) => this.formatRR(p.data as TradeSignalDto),
      cellRenderer: (p: { value: string; data: TradeSignalDto }) => {
        if (!this.hasImpossibleStop(p.data)) return escapeHtml(p.value ?? '—');
        const risk = Math.abs(p.data.entryPrice - (p.data.stopLoss ?? p.data.entryPrice));
        return `<span title="Stop is ${escapeHtml(this.formatPrice(risk, p.data))} from entry — ${IMPOSSIBLE_STOP_HINT}" style="color:#D70015;background:rgba(255,59,48,0.12);padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap">⚠ ${escapeHtml(p.value)}</span>`;
      },
    },
    {
      headerName: 'Lots',
      headerTooltip: 'Suggested lot size',
      field: 'suggestedLotSize',
      width: 64,
      minWidth: 64,
      cellStyle: { justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
      valueFormatter: (p) => (p.value != null ? Number(p.value).toFixed(2) : '—'),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 100,
      minWidth: 100,
      cellRenderer: (p: { value: string; data: TradeSignalDto }) => {
        const map: Record<string, { bg: string; color: string }> = {
          Pending: { bg: 'rgba(255,149,0,0.12)', color: '#C93400' },
          Approved: { bg: 'rgba(52,199,89,0.12)', color: '#248A3D' },
          Executed: { bg: 'rgba(52,199,89,0.12)', color: '#248A3D' },
          Rejected: { bg: 'rgba(255,59,48,0.12)', color: '#D70015' },
          Expired: { bg: 'rgba(142,142,147,0.12)', color: '#636366' },
          Cancelled: { bg: 'rgba(175,82,222,0.12)', color: '#8944AB' },
        };
        const s = map[p.value] ?? map['Expired'];
        const reason =
          p.data.rejectionReason && p.value === 'Rejected'
            ? ` title="${escapeHtml(p.data.rejectionReason)}"`
            : '';
        return `<span${reason} style="background:${s.bg};color:${s.color};padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap">${escapeHtml(p.value ?? '')}</span>`;
      },
    },
    {
      headerName: 'Accts',
      headerTooltip: 'Distinct accounts that created an order from this signal',
      field: 'accountsPickedUpCount',
      width: 70,
      minWidth: 70,
      sortable: true,
      cellStyle: { justifyContent: 'flex-end' },
      cellRenderer: (p: { value: number | null | undefined }) => {
        const n = p.value ?? 0;
        const color = n > 0 ? '#248A3D' : '#8E8E93';
        const bg = n > 0 ? 'rgba(52,199,89,0.12)' : 'rgba(142,142,147,0.12)';
        return `<span title="Distinct accounts that created an order from this signal" style="color:${color};background:${bg};padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums">${n}</span>`;
      },
    },
    {
      headerName: 'Generated',
      headerTooltip: 'Generated (top) · expires (bottom)',
      field: 'generatedAt',
      width: 124,
      minWidth: 124,
      cellRenderer: (p: { data?: TradeSignalDto }) => {
        const d = p.data;
        if (!d) return '';
        // "about 1 month ago" → "1 month ago": the qualifier cost the column its last word.
        const short = (v: string) => v.replace(/^about /, '');
        const gen = short(this.relativeTimePipe.transform(d.generatedAt));
        const exp = short(this.relativeTimePipe.transform(d.expiresAt));
        return (
          `<div style="display:flex;flex-direction:column;justify-content:center;height:100%;line-height:1.3;white-space:nowrap;min-width:0">` +
          `<span style="font-size:12px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(gen)}</span>` +
          `<span style="font-size:11px;color:var(--text-tertiary);overflow:hidden;text-overflow:ellipsis">exp ${escapeHtml(exp)}</span></div>`
        );
      },
    },
    configHashColumn<TradeSignalDto>(),
  ];

  // No per-row Actions column: a row click opens the detail modal, which
  // carries Approve / Reject for Pending signals, and the selection
  // checkbox + bulk bar covers approving or rejecting several at once.

  // Server-side filter shape (passed to fetchData). The chip filters drive
  // engine queries via TradeSignalQueryFilter — see CreateAlertCommand for
  // the matching shape on the server.
  fetchData = (params: PagerRequest) => {
    const filterObj: Record<string, unknown> = {
      ...((params.filter as Record<string, unknown>) ?? {}),
    };
    const status = this.statusFilter();
    Object.assign(filterObj, this.baseSignalFilter());
    if (status !== 'all') filterObj['status'] = status;
    const merged: PagerRequest = {
      ...params,
      filter: Object.keys(filterObj).length > 0 ? filterObj : null,
    };
    return this.signalsService.list(merged).pipe(
      map((response) => {
        // status:false is a refusal, not "no signals": the table shows it with a retry.
        assertEnvelopeOk(response, 'The engine refused the signal list request.');
        if (response.data) {
          // Pin Pending to the top within the page so the operator's eye lands
          // on the actionable rows.
          const sorted = [...response.data.data].sort((a, b) => {
            if (a.status === 'Pending' && b.status !== 'Pending') return -1;
            if (a.status !== 'Pending' && b.status === 'Pending') return 1;
            return 0;
          });
          return { ...response.data, data: sorted };
        }
        return {
          data: [],
          pager: {
            totalItemCount: 0,
            filter: null,
            currentPage: 1,
            itemCountPerPage: 25,
            pageNo: 0,
            pageSize: 25,
          },
        } as PagedData<TradeSignalDto>;
      }),
    );
  };

  // ── Actions ──────────────────────────────────────────────────────────
  // Approving releases a live signal for execution, so a single Approve goes through the same
  // confirm dialog as bulk approve (requestBulkApprove([s])) — there is no one-click path.

  rejectSignal(s: TradeSignalDto): void {
    this.pendingRejectIds.set([s.id]);
    this.showRejectDialog.set(true);
  }

  /** Pending rows awaiting the bulk-approve confirmation; empty = dialog closed. */
  readonly pendingApproveRows = signal<TradeSignalDto[]>([]);
  readonly approveDialogIds = computed(() => {
    const ids = this.pendingApproveRows().map((s) => `#${s.id}`);
    return ids.length <= 6 ? ids.join(', ') : `${ids.slice(0, 6).join(', ')} …`;
  });

  requestBulkApprove(rows: TradeSignalDto[]): void {
    const pending = rows.filter((r) => r.status === 'Pending');
    if (pending.length === 0) {
      this.notifications.warning('No pending signals selected.');
      return;
    }
    this.pendingApproveRows.set(pending);
  }

  confirmBulkApprove(): void {
    const rows = this.pendingApproveRows();
    this.bulkApprove(rows, () => this.pendingApproveRows.set([]));
  }

  bulkApprove(rows: TradeSignalDto[], done?: () => void): void {
    const pending = rows.filter((r) => r.status === 'Pending');
    if (pending.length === 0) {
      this.notifications.warning('No pending signals selected.');
      done?.();
      return;
    }
    this.processing.set(true);
    this.runSignalBatch(
      pending.map((s) => s.id),
      (id) => this.signalsService.approve(id),
      'Approved',
      'approve',
      () => {
        done?.();
      },
    );
  }

  /**
   * Run one engine call per signal and report once, when EVERY call has settled. Each answer is
   * tallied as done (status:true), parked for a second approver ('-202-approval' — accepted, not
   * refused), refused (status:false) or failed (transport error). Anything short of all-done is a
   * warning/error, never a success toast, and the table + KPIs reload in every terminal branch.
   */
  private runSignalBatch(
    ids: number[],
    call: (id: number) => Observable<ResponseData<unknown>>,
    doneVerb: string,
    actionNoun: string,
    finish: () => void,
  ): void {
    const total = ids.length;
    let remaining = total;
    let ok = 0;
    let parked = 0;
    let refused = 0;
    let failed = 0;
    let firstRefusal: string | null = null;
    const settle = () => {
      if (--remaining > 0) return;
      this.processing.set(false);
      finish();
      if (ok > 0) this.selectedDetail.set(null);
      const parts = [`${doneVerb} ${ok} of ${total}`];
      if (parked) parts.push(`${parked} sent for a second approval`);
      if (refused) parts.push(`${refused} refused${firstRefusal ? ` (${firstRefusal})` : ''}`);
      if (failed) parts.push(`${failed} failed to reach the engine`);
      const msg = parts.join(' — ');
      if (ok === total) this.notifications.success(msg);
      else if (ok === 0 && parked === 0)
        this.notifications.error(`Could not ${actionNoun}: ${msg}`);
      else this.notifications.warning(msg);
      this.dataTable()?.loadData();
      this.loadRecent();
    };
    ids.forEach((id) => {
      call(id).subscribe({
        next: (res) => {
          if (res?.status) ok++;
          else if (res?.responseCode === '-202-approval') parked++;
          else {
            refused++;
            firstRefusal ??= res?.message ?? null;
          }
          settle();
        },
        error: () => {
          failed++;
          settle();
        },
      });
    });
  }

  bulkReject(rows: TradeSignalDto[]): void {
    const pending = rows.filter((r) => r.status === 'Pending');
    if (pending.length === 0) {
      this.notifications.warning('No pending signals selected.');
      return;
    }
    this.pendingRejectIds.set(pending.map((s) => s.id));
    this.showRejectDialog.set(true);
  }

  pendingInSelection(rows: TradeSignalDto[]): number {
    return rows.filter((r) => r.status === 'Pending').length;
  }

  confirmReject(): void {
    const ids = this.pendingRejectIds();
    if (ids.length === 0 || this.processing()) return;
    this.processing.set(true);
    this.runSignalBatch(
      ids,
      (id) => this.signalsService.reject(id, { reason: 'Manually rejected by admin' }),
      'Rejected',
      'reject',
      () => this.showRejectDialog.set(false),
    );
  }

  cancelSignal(s: TradeSignalDto): void {
    this.cancelReason.set('');
    this.cancelTarget.set(s);
  }

  confirmCancel(): void {
    const s = this.cancelTarget();
    if (!s) return;
    const reason = this.cancelReason().trim() || 'Cancelled from admin UI';
    this.processing.set(true);
    this.signalsService.cancel(s.id, reason).subscribe({
      next: (res) => {
        this.processing.set(false);
        if (!res.status || !res.data) {
          this.notifications.error(res.message ?? 'Failed to cancel signal');
          return;
        }
        this.cancelTarget.set(null);
        this.selectedDetail.set(null);
        const r = res.data;
        if (r.unresolvedCount > 0) {
          this.notifications.warning(
            `Signal #${s.id} cancelled — ${r.unresolvedCount} position(s)/order(s) not reachable yet (EA offline?); the engine keeps retrying.`,
          );
        } else {
          this.notifications.success(
            r.issuedCount > 0
              ? `Signal #${s.id} cancelled — ${r.issuedCount} position(s)/order(s) closing.`
              : `Signal #${s.id} cancelled.`,
          );
        }
        this.dataTable()?.loadData();
        this.loadRecent();
      },
      error: () => {
        this.processing.set(false);
        this.notifications.error('Failed to cancel signal');
      },
    });
  }

  // ── Helpers ──────────────────────────────────────────────────────────
  readonly impossibleStopHint = IMPOSSIBLE_STOP_HINT;

  /** "ttl_elapsed_after_approval" → "TTL elapsed after approval" (the raw code is shown beside it). */
  reasonText(code: string): string {
    const words = code.replace(/[_-]+/g, ' ').trim().split(/\s+/);
    const upper = new Set(['ttl', 'sl', 'tp', 'ea', 'ml', 'llm', 'atr', 'rr']);
    const out = words.map((w) => (upper.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
    if (out.length && !upper.has(words[0].toLowerCase()))
      out[0] = out[0][0].toUpperCase() + out[0].slice(1);
    return out.join(' ');
  }

  /**
   * Distance of a level from entry, signed by direction of travel: pips for 6-letter FX pairs
   * (0.01 for JPY quotes, 0.0001 otherwise), price points for metals, indices and anything else.
   */
  distanceText(s: TradeSignalDto, level: number | null): string {
    if (level === null || !Number.isFinite(level)) return '';
    const diff = level - s.entryPrice;
    const sym = (s.symbol ?? '').toUpperCase();
    const fx = /^[A-Z]{6}$/.test(sym) && !sym.startsWith('XAU') && !sym.startsWith('XAG');
    const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
    if (fx) {
      const pip = sym.endsWith('JPY') ? 0.01 : 0.0001;
      return `${sign}${(Math.abs(diff) / pip).toFixed(1)} pips`;
    }
    return `${sign}${Math.abs(diff).toFixed(2)} pts`;
  }

  clampPct(v: number): number {
    return Math.max(0, Math.min(100, v));
  }

  isPast(iso: string | null): boolean {
    return !!iso && Date.parse(iso) <= Date.now();
  }

  formatRR(s: TradeSignalDto | null): string {
    if (!s || s.stopLoss === null || s.takeProfit === null) return '—';
    const risk = Math.abs(s.entryPrice - s.stopLoss);
    const reward = Math.abs(s.takeProfit - s.entryPrice);
    if (risk === 0) return '—';
    return `1:${(reward / risk).toFixed(2)}`;
  }

  /**
   * Corrupt SL geometry guard.  A handful of XAUUSD signals carried stops
   * ~1,500 points from entry (entry 4471 / SL 2888 / TP 4493), which is a
   * reward:risk of 0.014 — no broker-side risk model would ever produce
   * it.  Flag anything under 0.05 so the row does not pass as a normal
   * signal.  The threshold is deliberately far below any legitimate
   * "thin" geometry (the viability gate warns at 1.0).
   */
  hasImpossibleStop(s: TradeSignalDto | null): boolean {
    if (!s || s.stopLoss === null || s.takeProfit === null) return false;
    const risk = Math.abs(s.entryPrice - s.stopLoss);
    const reward = Math.abs(s.takeProfit - s.entryPrice);
    if (risk === 0 || reward === 0) return false;
    return reward / risk < 0.05;
  }

  /** Price precision by instrument family — metals 2 dp, JPY crosses 3 dp, else 5 dp. */
  formatPrice(value: number | null | undefined, s: TradeSignalDto | null | undefined): string {
    if (value == null) return '—';
    const sym = (s?.symbol ?? '').toUpperCase();
    const dp = sym.startsWith('XAU') || sym.startsWith('XAG') ? 2 : sym.includes('JPY') ? 3 : 5;
    return Number(value).toFixed(dp);
  }

  /**
   * Reduction percentage the engine's TP shrinkage applied to this signal,
   * computed live from the stored prices (no dependency on the current
   * config value — reflects what was actually applied at generation time).
   * Returns e.g. "20%" when the executed TP distance is 80% of the LLM's
   * original. Null when the signal wasn't shrunk (no originalTakeProfit, or
   * it equals takeProfit) or the math is undefined.
   */
  tpReductionPct(s: TradeSignalDto | null): string | null {
    if (
      !s ||
      s.takeProfit === null ||
      s.originalTakeProfit === null ||
      s.originalTakeProfit === s.takeProfit
    ) {
      return null;
    }
    const origDist = Math.abs(s.originalTakeProfit - s.entryPrice);
    const execDist = Math.abs(s.takeProfit - s.entryPrice);
    if (origDist === 0) return null;
    const reductionPct = (1 - execDist / origDist) * 100;
    // Round to a whole percent — shrinkage values are coarse (0.5 / 0.7 /
    // 0.8) so the reduction always lands on a clean integer in practice.
    return `${Math.round(reductionPct)}%`;
  }
}

const IMPOSSIBLE_STOP_HINT =
  'reward:risk below 0.05. This is corrupt stop geometry from the engine, not a tradeable plan; treat the row as data to be fixed server-side.';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
