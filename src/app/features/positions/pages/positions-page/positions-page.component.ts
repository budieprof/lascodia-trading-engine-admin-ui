import { distanceUnitOf } from '@core/instruments/instrument-math';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  inject,
  signal,
  computed,
  OnInit,
  OnDestroy,
  ViewChild,
  effect,
  untracked,
} from '@angular/core';
import {
  catchError,
  forkJoin,
  map,
  merge,
  Observable,
  of,
  type OperatorFunction,
  throttleTime,
} from 'rxjs';
import type { ColDef } from 'ag-grid-community';
import { configHashColumn } from '@features/strategies/util/config-hash-column';
import type { EChartsOption } from 'echarts';

import { MarketDataService } from '@core/services/market-data.service';
import { PositionsService, OPEN_POSITION_STATUSES } from '@core/services/positions.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { NotificationService } from '@core/notifications/notification.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { structuralEqual } from '@core/signals/structural-equal';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { PositionDto, PagedData, PagerRequest } from '@core/api/api.types';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { MetricCardComponent } from '@shared/components/metric-card/metric-card.component';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { TabsComponent, TabItem } from '@shared/components/ui/tabs/tabs.component';
import { DirectionCellComponent } from '@shared/components/data-table/cell-renderers/direction-cell.component';
import { CurrencyFormatPipe } from '@shared/pipes/currency-format.pipe';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { PageContextService } from '@core/assistant/page-context.service';
import {
  EATradeChartModalComponent,
  type TradeChartSelection,
} from '@features/ea-instances/components/ea-trade-chart-modal/ea-trade-chart-modal.component';
import { isApprovalPendingEnvelope } from '@core/auth/approval.interceptor';
import { pagedOrThrow } from '@core/api/load-error';

@Component({
  selector: 'app-positions-page',
  standalone: true,
  imports: [
    PageHeaderComponent,
    MetricCardComponent,
    DataTableComponent,
    ChartCardComponent,
    TabsComponent,
    EATradeChartModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-page-header title="Positions" subtitle="Monitor open and closed trading positions" />

      @if (summaryError(); as se) {
        <p class="summary-error" role="alert">
          Could not refresh the position summary ({{ se }}).
          {{
            summaryEverLoaded()
              ? 'KPIs and charts show the last good data.'
              : 'KPIs and charts are not loaded — they are not zero.'
          }}
          <button type="button" class="summary-retry" (click)="retrySummary()">Retry</button>
        </p>
      }

      <!-- Account scope picker — operator wanted explicit per-account
           switching on this page (the global header dropdown also works,
           but having it inline saves the cross-page hunt). Pills mirror
           AccountScopeService directly, so picking one here propagates to
           every other page that respects the global scope. The "All real"
           pill aggregates across every live REAL account; per-account
           pills filter to one account exactly. Only shown when at least 2
           live REAL accounts exist — single-account fleets have nothing
           to switch between. -->
      @if (accountPills().length >= 2) {
        <nav class="account-pills" aria-label="Filter by trading account">
          <button
            type="button"
            class="acct-pill"
            [class.active]="accountScope.isAggregateReal()"
            (click)="selectAccountScope(aggregateRealScope)"
            title="Aggregate across every live real account"
          >
            All real
            <span class="acct-count">{{ accountPills().length }}</span>
          </button>
          @for (a of accountPills(); track a.id) {
            <button
              type="button"
              class="acct-pill"
              [class.active]="accountScope.effectiveSelectedId() === a.id"
              (click)="selectAccountScope(a.id)"
              [title]="a.brokerName ? a.brokerName + ' · ' + a.accountId : ''"
            >
              {{ a.label }}
            </button>
          }
        </nav>
      }

      <!-- Summary strip — 8 dense tiles in two even rows of four. The top row
           reads the open book; the bottom row the closed window. -->
      <div class="metrics-strip">
        <app-metric-card
          label="Unrealized P&L"
          [value]="totalUnrealizedPnL()"
          format="currency"
          [colorByValue]="true"
          [caption]="
            'Across ' + openPositionCount() + ' open ' + plural(openPositionCount(), 'position')
          "
        />
        <app-metric-card
          label="Open positions"
          [value]="openPositionCount()"
          format="number"
          [dotColor]="openPositionCount() > 0 ? '#0071E3' : '#8E8E93'"
          [caption]="openSymbolCount() + ' ' + plural(openSymbolCount(), 'symbol')"
        />
        <app-metric-card
          label="Total lots"
          [value]="totalLots()"
          format="number"
          [dotColor]="totalLots() > 0 ? '#5AC8FA' : '#8E8E93'"
          caption="Open volume, every position"
        />
        <!-- A share of lots, not a lot count: the tile said "(lots)" over a percentage. -->
        <app-metric-card
          label="Long share of lots"
          [value]="longShortRatioPct()"
          format="percent"
          dotColor="#34C759"
          [caption]="
            openPositionCount() > 0
              ? lotsLabel(longShort().longLots) +
                ' long · ' +
                lotsLabel(longShort().shortLots) +
                ' short'
              : 'Nothing open'
          "
        />
        <app-metric-card
          label="Today realized"
          [value]="realizedToday()"
          format="currency"
          [colorByValue]="true"
          caption="Closed since local midnight"
        />
        <!-- These three read the closed window (latest 500 closed in scope), like
             the Closed tab's "Closed (window)" — not all history. -->
        <app-metric-card
          label="Win rate (window)"
          [value]="winRatePct()"
          format="percent"
          dotColor="#34C759"
          [caption]="closedKnownCount() + ' closed trades with known P&L'"
        />
        <app-metric-card
          label="Profit factor (window)"
          [value]="profitFactor()"
          [displayValue]="profitFactor() === null ? null : pfLabel(profitFactor())"
          format="number"
          dotColor="#AF52DE"
          caption="Gross win ÷ gross loss"
        />
        <app-metric-card
          label="Avg hold (h, window)"
          [value]="avgHoldHours()"
          format="number"
          dotColor="#FF9500"
          caption="Open → close, per closed trade"
        />
      </div>

      <!-- Tabs -->
      <ui-tabs [tabs]="tabs" [(activeTab)]="activeTab">
        @switch (activeTab()) {
          @case ('open') {
            <!-- Quick-glance distribution above the table -->
            @if (openPositionCount() > 0) {
              <div class="open-insights">
                <app-chart-card
                  title="Exposure by symbol"
                  subtitle="Open lots per symbol, every open symbol shown"
                  [options]="exposureBySymbolChart()"
                  [height]="exposureChartHeight()"
                />
                <!-- Lots and dollars on one axis hid the lots bar entirely, so the
                     split is a strip (share of lots) plus one column per side. -->
                <section class="ls-panel" aria-label="Long vs Short">
                  <header class="ls-head">
                    <h3>Long vs Short</h3>
                    <p>Share of open lots, and unrealized P&L by side</p>
                  </header>
                  <div class="ls-strip" role="img" [attr.aria-label]="longShortAria()">
                    <span class="long" [style.width.%]="longShort().longPct"></span>
                    <span class="short" [style.width.%]="100 - longShort().longPct"></span>
                  </div>
                  <div class="ls-sides">
                    @for (side of longShortSides(); track side.key) {
                      <div class="ls-side" [class]="side.key">
                        <span class="ls-tag"><i></i>{{ side.label }}</span>
                        <span class="ls-lots">{{ lotsLabel(side.lots) }} <small>lots</small></span>
                        <span class="ls-meta">
                          {{ side.count }} {{ plural(side.count, 'position') }} ·
                          {{ side.pct.toFixed(0) }}% of lots
                        </span>
                        <span
                          class="ls-pnl"
                          [class.profit]="side.pnl > 0"
                          [class.loss]="side.pnl < 0"
                          >{{ signedUsd(side.pnl) }} <small>unrealized</small></span
                        >
                      </div>
                    }
                  </div>
                </section>
              </div>
            }
            <app-data-table
              #openTable
              [columnDefs]="openColumnDefs"
              [fetchData]="fetchOpenPositions"
              [searchable]="true"
              emptyTitle="No open positions"
              emptyDescription="Nothing is open in the selected account scope."
              (rowClick)="onRowClick($event)"
            />
          }
          @case ('closed') {
            <!-- Closed-tab quick stats — 6 dense tiles -->
            <div class="closed-stats">
              <app-metric-card
                label="Closed (window)"
                [value]="closedPositions().length"
                format="number"
                dotColor="#0071E3"
              />
              <app-metric-card
                label="Total realized"
                [value]="closedTotalRealized()"
                format="currency"
                [colorByValue]="true"
              />
              <app-metric-card
                label="Avg win"
                [value]="closedAvgWin()"
                format="currency"
                dotColor="#34C759"
              />
              <app-metric-card
                label="Avg loss"
                [value]="closedAvgLoss()"
                format="currency"
                dotColor="#FF3B30"
              />
              <app-metric-card
                label="Biggest win"
                [value]="closedBestTrade()"
                format="currency"
                dotColor="#34C759"
              />
              <app-metric-card
                label="Biggest loss"
                [value]="closedWorstTrade()"
                format="currency"
                dotColor="#FF3B30"
              />
              <app-metric-card
                label="Expectancy / trade"
                [value]="closedExpectancy()"
                format="currency"
                [colorByValue]="true"
              />
              <app-metric-card
                label="Largest streak"
                [value]="closedLargestStreak()"
                format="number"
                [dotColor]="closedLargestStreakIsWins() ? '#34C759' : '#FF3B30'"
              />
            </div>

            <!-- Cumulative P&L equity curve. 260px gives both the curve
                 and the dense daily date labels (one tick per trade) the
                 room ECharts needs once containLabel:true reserves space
                 for them inside the card. -->
            <app-chart-card
              title="Cumulative realized P&L"
              [subtitle]="cumulativeSparklineSubtitle()"
              [options]="cumulativeSparklineChart()"
              height="260px"
            />

            <!-- Filter chips -->
            <div class="filter-row">
              <div class="chip-group" role="tablist" aria-label="Filter closed positions">
                <button
                  type="button"
                  role="tab"
                  class="chip"
                  [class.active]="closedFilter() === 'all'"
                  (click)="closedFilter.set('all')"
                >
                  All <span class="chip-count">{{ closedPositions().length }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  class="chip win"
                  [class.active]="closedFilter() === 'wins'"
                  (click)="closedFilter.set('wins')"
                >
                  Wins <span class="chip-count">{{ closedWinsCount() }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  class="chip loss"
                  [class.active]="closedFilter() === 'losses'"
                  (click)="closedFilter.set('losses')"
                >
                  Losses <span class="chip-count">{{ closedLossesCount() }}</span>
                </button>
                @if (closedFlatCount() > 0) {
                  <button
                    type="button"
                    role="tab"
                    class="chip"
                    [class.active]="closedFilter() === 'flat'"
                    (click)="closedFilter.set('flat')"
                    title="Closed at exactly 0.00 — counted as neither a win nor a loss"
                  >
                    Breakeven <span class="chip-count">{{ closedFlatCount() }}</span>
                  </button>
                }
                @if (closedUnknownCount() > 0) {
                  <button
                    type="button"
                    role="tab"
                    class="chip"
                    [class.active]="closedFilter() === 'unknown'"
                    (click)="closedFilter.set('unknown')"
                    title="The engine could not recover realised P&L from broker deal history — left out of win rate and profit factor"
                  >
                    P&amp;L unknown <span class="chip-count">{{ closedUnknownCount() }}</span>
                  </button>
                }
                <button
                  type="button"
                  role="tab"
                  class="chip"
                  [class.active]="closedFilter() === 'today'"
                  (click)="closedFilter.set('today')"
                >
                  Today <span class="chip-count">{{ closedTodayCount() }}</span>
                </button>
              </div>
            </div>
            <app-data-table
              #closedTable
              [columnDefs]="closedColumnDefs"
              [fetchData]="fetchClosedPositions"
              [searchable]="true"
              [error]="closedError()"
              (retry)="retrySummary()"
              (rowClick)="onRowClick($event)"
            />

            <!-- Per-symbol breakdown table -->
            @if (closedPerSymbol().length > 0) {
              <section class="per-symbol">
                <header class="per-symbol-head">
                  <h3>Per-Symbol Breakdown</h3>
                  <span class="muted">Closed window · top 12 by trade count</span>
                </header>
                <table class="stats-table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th class="num">Trades</th>
                      <th class="num" title="Wins / losses · breakeven (closed at 0.00)">
                        W / L · BE
                      </th>
                      <th class="num">Win %</th>
                      <th class="num">Net P&L</th>
                      <th class="num">Avg P&L</th>
                      <th class="num">Best</th>
                      <th class="num">Worst</th>
                      <th class="num">Avg hold</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of closedPerSymbol(); track s.symbol) {
                      <tr>
                        <td class="mono">{{ s.symbol }}</td>
                        <td class="num mono">{{ s.trades }}</td>
                        <td class="num">
                          <span class="profit">{{ s.wins }}</span>
                          <span class="muted"> / </span>
                          <span class="loss">{{ s.losses }}</span>
                          @if (s.flat > 0) {
                            <span class="muted"> · {{ s.flat }}</span>
                          }
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.winRatePct >= 60"
                          [class.loss]="s.winRatePct < 40"
                        >
                          {{ s.winRatePct.toFixed(0) }}%
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.netPnL > 0"
                          [class.loss]="s.netPnL < 0"
                        >
                          {{ s.netPnL >= 0 ? '+' : '' }}{{ s.netPnL.toFixed(2) }}
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.avgPnL > 0"
                          [class.loss]="s.avgPnL < 0"
                        >
                          {{ s.avgPnL >= 0 ? '+' : '' }}{{ s.avgPnL.toFixed(2) }}
                        </td>
                        <td class="num mono profit">+{{ s.best.toFixed(2) }}</td>
                        <td class="num mono loss">{{ s.worst.toFixed(2) }}</td>
                        <td class="num mono">{{ s.avgHoldLabel }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </section>
            }
          }
          @case ('analytics') {
            <!-- Analytics KPI strip (deeper stats than the page-wide strip) -->
            <div class="analytics-kpis">
              <app-metric-card
                label="Sharpe-like ratio"
                [value]="sharpeLikeRatio()"
                format="number"
                dotColor="#0071E3"
              />
              <app-metric-card
                label="Std dev of trade P&L"
                [value]="closedStdDev()"
                format="currency"
                dotColor="#5856D6"
              />
              <app-metric-card
                label="Max drawdown"
                [value]="maxDrawdownAmount()"
                format="currency"
                dotColor="#FF3B30"
              />
              <app-metric-card
                label="Long P&L"
                [value]="longClosedPnL()"
                format="currency"
                [colorByValue]="true"
              />
              <app-metric-card
                label="Short P&L"
                [value]="shortClosedPnL()"
                format="currency"
                [colorByValue]="true"
              />
              <app-metric-card
                label="Best day"
                [value]="bestDayPnL()"
                format="currency"
                dotColor="#34C759"
              />
              <app-metric-card
                label="Worst day"
                [value]="worstDayPnL()"
                format="currency"
                dotColor="#FF3B30"
              />
              <app-metric-card
                label="Trading days"
                [value]="tradingDaysCount()"
                format="number"
                dotColor="#8E8E93"
              />
            </div>

            <!-- Equity curve + drawdown — full width, stacked for visual comparison -->
            <div class="equity-row">
              <app-chart-card
                title="Equity curve"
                subtitle="Cumulative realized P&L with high-water mark"
                [options]="equityCurveChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="Drawdown"
                subtitle="Distance below high-water mark"
                [options]="drawdownChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
            </div>

            <!-- 4-column compact analytics grid -->
            <div class="analytics-grid">
              <app-chart-card
                title="P&L Distribution"
                subtitle="Histogram of trade outcomes"
                [options]="pnlDistributionChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="Net P&L by Symbol"
                subtitle="Sum of realized P&L per instrument"
                [options]="netPnlBySymbolChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="Win/Loss by Symbol"
                subtitle="Green wins vs red losses per instrument"
                [options]="winLossBySymbolChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="Long vs Short"
                subtitle="P&L and trade-count comparison"
                [options]="longShortPerformanceChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="Hold Duration vs P&L"
                subtitle="Scatter of hours against trade P&L"
                [options]="holdDurationVsPnlChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="P&L by Session"
                subtitle="Performance grouped by trading session"
                [options]="pnlBySessionChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="P&L by Day of Week"
                subtitle="Realized P&L bucketed Mon–Sun"
                [options]="pnlByDayOfWeekChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
              <app-chart-card
                title="R-Multiple Distribution"
                subtitle="Distribution of risk-reward multiples"
                [options]="rMultipleChart()"
                [loading]="analyticsLoading()"
                height="220px"
              />
            </div>

            <!-- Detailed per-symbol stats with profit factor + expectancy -->
            @if (analyticsPerSymbol().length > 0) {
              <section class="per-symbol">
                <header class="per-symbol-head">
                  <h3>Per-Symbol Detailed Breakdown</h3>
                  <span class="muted">
                    Closed window · sorted by net P&L · profit factor &amp; expectancy
                  </span>
                </header>
                <table class="stats-table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th class="num">Trades</th>
                      <th class="num">Win %</th>
                      <th class="num">Net P&L</th>
                      <th class="num">Avg win</th>
                      <th class="num">Avg loss</th>
                      <th class="num">Profit factor</th>
                      <th class="num">Expectancy</th>
                      <th class="num">Max DD</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of analyticsPerSymbol(); track s.symbol) {
                      <tr>
                        <td class="mono">{{ s.symbol }}</td>
                        <td class="num mono">{{ s.trades }}</td>
                        <td
                          class="num mono"
                          [class.profit]="s.winRatePct >= 60"
                          [class.loss]="s.winRatePct < 40"
                        >
                          {{ s.winRatePct.toFixed(0) }}%
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.netPnL > 0"
                          [class.loss]="s.netPnL < 0"
                        >
                          {{ s.netPnL >= 0 ? '+' : '' }}{{ s.netPnL.toFixed(2) }}
                        </td>
                        <td class="num mono profit">
                          {{ s.avgWin !== null ? '+' + s.avgWin.toFixed(2) : '—' }}
                        </td>
                        <td class="num mono loss">
                          {{ s.avgLoss !== null ? s.avgLoss.toFixed(2) : '—' }}
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.profitFactor !== null && s.profitFactor >= 1.5"
                          [class.loss]="s.profitFactor !== null && s.profitFactor < 1"
                        >
                          {{ pfLabel(s.profitFactor) }}
                        </td>
                        <td
                          class="num mono"
                          [class.profit]="s.expectancy > 0"
                          [class.loss]="s.expectancy < 0"
                        >
                          {{ s.expectancy >= 0 ? '+' : '' }}{{ s.expectancy.toFixed(2) }}
                        </td>
                        <td class="num mono loss">{{ s.maxDD.toFixed(2) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </section>
            }
          }
        }
      </ui-tabs>

      <!-- Shared trade-chart modal: every position row click opens it directly
           (open or closed), visualising entry / SL / TP / exit against the bar
           history. action=null keeps it read-only — closing is an inline row
           action, so the modal doesn't need the EA panel's destructive footer. -->
      <app-ea-trade-chart-modal
        [selection]="chartSelection()"
        [open]="chartOpen()"
        (openChange)="chartOpen.set($event)"
      />
    </div>
  `,
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
      }
      .summary-error {
        margin: 0 0 var(--space-3);
        padding: 8px 12px;
        border-radius: var(--radius-sm);
        background: rgba(255, 59, 48, 0.08);
        border-left: 3px solid var(--loss);
        font-size: var(--text-sm);
      }
      .summary-retry {
        margin-left: 6px;
        padding: 0;
        border: none;
        background: none;
        color: var(--accent);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        text-decoration: underline;
      }

      /* Tile rows wrap via auto-fit instead of forcing eight (or nine) fixed
         columns past the viewport; align-items:start stops short tiles from
         stretching to the tallest one. */
      .closed-stats,
      .analytics-kpis {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(175px, 100%), 1fr));
        gap: var(--space-3);
        margin-bottom: var(--space-3);
        align-items: start;
      }
      /* Header strip: two even rows of four, never 6 + 2. */
      .metrics-strip {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--space-3);
        margin-bottom: var(--space-4);
      }
      @media (max-width: 720px) {
        .metrics-strip {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      /* Long vs Short panel — drift-report severity-mix look. */
      .ls-panel {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        padding: var(--card-padding);
      }
      .ls-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .ls-head p {
        margin: 2px 0 var(--space-4);
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .ls-strip {
        display: flex;
        height: 10px;
        border-radius: var(--radius-full);
        overflow: hidden;
        background: var(--bg-tertiary);
        gap: 2px;
      }
      .ls-strip span {
        min-width: 0;
      }
      .ls-strip .long {
        background: #34c759;
      }
      .ls-strip .short {
        background: #ff3b30;
      }
      .ls-sides {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-3);
        margin-top: var(--space-4);
      }
      .ls-side {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--space-3);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        border: 1px solid var(--border);
      }
      .ls-tag {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
      }
      .ls-tag i {
        width: 7px;
        height: 7px;
        border-radius: 50%;
      }
      .ls-side.long .ls-tag i {
        background: #34c759;
      }
      .ls-side.short .ls-tag i {
        background: #ff3b30;
      }
      .ls-lots {
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
        color: var(--text-primary);
      }
      .ls-side small {
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        color: var(--text-tertiary);
      }
      .ls-meta {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .ls-pnl {
        margin-top: var(--space-1);
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
      }
      .ls-pnl.profit {
        color: var(--profit);
      }
      .ls-pnl.loss {
        color: var(--loss);
      }

      .open-insights {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-4);
        margin-bottom: var(--space-3);
        align-items: start;
      }
      @media (max-width: 1200px) {
        .open-insights {
          grid-template-columns: 1fr;
        }
      }

      .per-symbol {
        margin-top: var(--space-4);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .per-symbol-head {
        display: flex;
        align-items: baseline;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-5);
        border-bottom: 1px solid var(--border);
      }
      .per-symbol-head h3 {
        margin: 0;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .per-symbol-head .muted {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
      }
      .stats-table {
        width: 100%;
        border-collapse: collapse;
      }
      .stats-table th,
      .stats-table td {
        padding: var(--space-2) var(--space-4);
        text-align: left;
        border-bottom: 1px solid var(--border);
        font-size: var(--text-xs);
      }
      .stats-table tbody tr:last-child td {
        border-bottom: none;
      }
      .stats-table th {
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .stats-table th.num,
      .stats-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .stats-table td.mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
      }
      .stats-table .profit {
        color: var(--profit);
      }
      .stats-table .loss {
        color: var(--loss);
      }

      .charts-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-4);
      }
      @media (max-width: 1024px) {
        .charts-grid {
          grid-template-columns: 1fr;
        }
      }

      .equity-row {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: var(--space-3);
        margin-bottom: var(--space-3);
      }
      @media (max-width: 1200px) {
        .equity-row {
          grid-template-columns: 1fr;
        }
      }

      .analytics-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--space-3);
        margin-bottom: var(--space-4);
      }
      @media (max-width: 1400px) {
        .analytics-grid {
          grid-template-columns: repeat(2, 1fr);
        }
      }
      @media (max-width: 720px) {
        .analytics-grid {
          grid-template-columns: 1fr;
        }
      }

      /* Account scope pills — quick per-account filter above the KPI strip. */
      .account-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 2px;
        margin: 0 0 var(--space-4);
        padding: 3px;
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
        width: fit-content;
      }
      .acct-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 28px;
        padding: 0 12px;
        border: none;
        background: transparent;
        color: var(--text-secondary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border-radius: var(--radius-full);
        cursor: pointer;
        font-family: inherit;
        transition:
          background 0.12s ease,
          color 0.12s ease;
      }
      .acct-pill:hover {
        color: var(--text-primary);
      }
      .acct-pill.active {
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm);
      }
      .acct-count {
        font-size: 10.5px;
        padding: 1px 6px;
        background: rgba(0, 113, 227, 0.16);
        color: var(--accent);
        border-radius: var(--radius-full);
        font-weight: var(--font-semibold);
      }
      .acct-pill.active .acct-count {
        background: var(--accent);
        color: #fff;
      }

      /* Closed-tab filter chips */
      .filter-row {
        display: flex;
        gap: var(--space-3);
        align-items: center;
        flex-wrap: wrap;
        /* Push down off the cumulative P&L card above — without this the
           date labels (now padded by containLabel:true) sit right against
           the chip row. */
        margin-top: var(--space-4);
        margin-bottom: var(--space-3);
      }
      .chip-group {
        display: inline-flex;
        gap: 2px;
        padding: 3px;
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
      }
      .chip {
        height: 28px;
        padding: 0 12px;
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
      .chip.active.win {
        color: #248a3d;
      }
      .chip.active.loss {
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

      .btn-secondary {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .btn-link {
        background: transparent;
        color: var(--accent);
        text-decoration: none;
        text-align: center;
        line-height: 36px;
      }
    `,
  ],
})
export class PositionsPageComponent implements OnInit, OnDestroy {
  private readonly positionsService = inject(PositionsService);
  private readonly marketData = inject(MarketDataService);
  protected readonly accountScope = inject(AccountScopeService);
  private readonly realtime = inject(RealtimeService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly currencyPipe = new CurrencyFormatPipe();
  private readonly relativeTimePipe = new RelativeTimePipe();
  private pollingInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * Live REAL accounts surfaced as pills above the metrics strip. Each
   * carries a short display label (`accountName` if present, else the
   * broker login id) so the pill is operator-readable without forcing
   * UI-side concatenation in the template. Paper accounts are excluded
   * to match the global scope's `__all_real__` semantics — the operator
   * who wants paper data flips the global header dropdown.
   */
  readonly accountPills = computed(() =>
    this.accountScope.liveRealAccounts().map((a) => ({
      id: a.id,
      label: a.accountName?.trim() || a.accountId || `#${a.id}`,
      accountId: a.accountId,
      brokerName: a.brokerName,
    })),
  );

  /** Sentinel exposed to the template so the "All real" pill doesn't have
   *  to repeat the magic string and stay in sync with the service. */
  readonly aggregateRealScope = AccountScopeService.SCOPE_AGGREGATE_REAL;

  /** Forward the on-page pill click into the global AccountScopeService. */
  selectAccountScope(next: number | string): void {
    this.accountScope.select(next);
  }

  /** Position id currently being closed, so we can disable the row's button mid-flight. */
  readonly closingId = signal<number | null>(null);

  /**
   * Send a manual close request to the engine for the given position.
   * Engine updates the position record AND queues an EA command for MT5
   * to flatten the trade. We use the engine-tracked `currentPrice` as the
   * close price — it's the most recent broker-side bid/ask the engine
   * has on file. Falls back to `averageEntryPrice` only if currentPrice
   * is missing (which would indicate a stale position record).
   */
  requestClose(p: PositionDto): void {
    if (!p?.id || p.status !== 'Open') return;
    if (this.closingId() !== null) return; // a close is already in flight
    const closePrice = p.currentPrice ?? p.averageEntryPrice;
    if (!Number.isFinite(closePrice) || closePrice <= 0) {
      this.notifications.error('No current price available for this position.');
      return;
    }
    const dirLabel = p.direction === 'Long' ? 'Long' : 'Short';
    const ok = window.confirm(
      `Close ${dirLabel} ${p.openLots} ${p.symbol ?? ''} @ ${Number(closePrice).toFixed(5)} ` +
        `(unrealized ${p.unrealizedPnL >= 0 ? '+' : ''}${Number(p.unrealizedPnL).toFixed(2)})?\n\n` +
        `The engine will queue an EA command to flatten this trade on MT5.`,
    );
    if (!ok) return;

    this.closingId.set(p.id);
    this.positionsService
      .close(p.id, closePrice)
      .pipe(
        catchError((err) => {
          const msg = (err?.error?.message as string | undefined) ?? err?.message ?? String(err);
          this.notifications.error(`Close failed: ${msg}`);
          this.closingId.set(null);
          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.closingId.set(null);
        if (res?.status) {
          this.notifications.success(`Close requested for #${p.id}. EA command queued for MT5.`);
          // Trigger an immediate refresh; the realtime channel will also push
          // when the EA acknowledges and the engine closes the position.
          this.openTable?.loadData();
        } else if (isApprovalPendingEnvelope(res)) {
          // Parked for a second approver; the approval interceptor already said so.
          this.openTable?.loadData();
        } else if (res) {
          this.notifications.error(res.message ?? 'Close refused.');
        }
      });
  }

  private readonly pageContext = inject(PageContextService);

  constructor() {
    this.pageContext.publish(() => ({
      headline: 'Open and closed positions for the selected account scope',
      filters: { tab: this.activeTab?.() ?? null },
    }));

    // This page is push-driven. `positionLifecycleEvent` is the important one:
    // the EA's delta/snapshot handlers emit it, so unrealized P&L moves arrive
    // here as they happen rather than on the next tick of a timer. Open/close
    // and fills cover the rest of the book's shape.
    // Throttle 2s — bursts of fills on a single position get batched.
    merge(
      this.realtime.on('positionOpened'),
      this.realtime.on('positionClosed'),
      this.realtime.on('positionLifecycleEvent'),
      this.realtime.on('orderFilled'),
    )
      .pipe(throttleTime(2_000, undefined, { leading: true, trailing: true }), takeUntilDestroyed())
      .subscribe(() => {
        this.openTable?.loadData();
        this.loadSummaryData();
      });

    // Re-slice the closed table whenever the chip filter changes OR the
    // underlying window refreshes (loadSummaryData is async + polls, and the
    // table client-paginates closedPositions()). Reading both signals here
    // registers the dependency; loadData() re-runs fetchClosedPositions which
    // re-filters/sorts/slices the current window. No fetch — pure client work.
    effect(() => {
      this.closedFilter();
      this.closedPositions();
      if (this.activeTab() === 'closed') {
        this.closedTable?.loadData();
      }
    });

    // Re-fetch the summary window whenever the operator flips the global
    // account-scope dropdown; the open table re-queries too (it still
    // server-paginates). The closed table re-slices via the effect above once
    // the fresh window lands.
    //
    // Depend on the KEY, never on accountIds(): that array is rebuilt by the
    // scope service's own 30 s refresh, so a reference-equality signal reports
    // a "change" every tick even when the account set is identical — turning
    // this into a refetch loop (measured: 9 /position/list calls every 30 s
    // where 3 would do, each pulling a 500-row window).
    //
    // The body must be untracked as well: loadSummaryData() and the table's
    // fetchers read accountIds() themselves, and a read inside the effect is
    // a dependency no matter what we touched at the top — swapping the top
    // line alone changed nothing. Same shape as the dashboard's scope effect.
    effect(() => {
      this.accountScope.accountIdsKey();
      untracked(() => {
        this.openTable?.loadData();
        this.loadSummaryData();
      });
    });
  }

  @ViewChild('closedTable') closedTable?: DataTableComponent<PositionDto>;

  @ViewChild('openTable') openTable?: DataTableComponent<PositionDto>;

  // ── State ──
  readonly activeTab = signal('open');
  // Structural equality, not reference: every fetch hands back a fresh array, so
  // on the default equality the 60 s fallback sweep counted as a change and
  // rebuilt every KPI, chart and table row even when the book had not moved.
  // Measured as 8 full-table repaints per 70 s before this.
  readonly openPositions = signal<PositionDto[]>([], { equal: structuralEqual });
  readonly closedPositions = signal<PositionDto[]>([], { equal: structuralEqual });
  readonly analyticsLoading = signal(true);
  /** The summary window failed to refresh; the last good open/closed sets stay on screen. */
  readonly summaryError = signal<string | null>(null);
  readonly summaryEverLoaded = signal(false);
  /** The closed half of the window failed — the closed table says so instead of "no rows". */
  readonly closedError = signal<string | null>(null);

  // ── Tabs ──
  readonly tabs: TabItem[] = [
    { label: 'Open', value: 'open' },
    { label: 'Closed', value: 'closed' },
    { label: 'Analytics', value: 'analytics' },
  ];

  // ── Computed metrics ───────────────────────────────────────────────
  readonly totalUnrealizedPnL = computed(() =>
    this.openPositions().reduce((sum, p) => sum + p.unrealizedPnL, 0),
  );

  readonly openPositionCount = computed(() => this.openPositions().length);

  readonly totalLots = computed(() => this.openPositions().reduce((sum, p) => sum + p.openLots, 0));

  // % of open *lots* that are long. Useful at a glance — "70%" tells the
  // operator the book is 70% long, 30% short by exposure (not just count).
  readonly longShortRatioPct = computed(() => {
    const open = this.openPositions();
    if (open.length === 0) return null;
    const longLots = open.filter((p) => p.direction === 'Long').reduce((s, p) => s + p.openLots, 0);
    const total = this.totalLots();
    return total === 0 ? null : (longLots / total) * 100;
  });

  // Realized P&L for positions closed today (operator-local timezone).
  readonly realizedToday = computed(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return this.closedPositions()
      .filter((p) => p.closedAt && new Date(p.closedAt).getTime() >= start.getTime())
      .reduce((s, p) => s + p.realizedPnL, 0);
  });

  // Win rate over the closed-positions window. Null when no closed trades
  // yet so the metric card shows "—" instead of "0%" which would imply a
  // catastrophic 0% win rate rather than "no data". Trades whose realised
  // P&L is unknown (pnlUnreconciledAt) are left out of the denominator — their
  // 0.00 is not a non-win.
  readonly winRatePct = computed(() => {
    const closed = this.closedPositions().filter(pnlKnown);
    if (closed.length === 0) return null;
    const wins = closed.filter((p) => p.realizedPnL > 0).length;
    return (wins / closed.length) * 100;
  });

  /** Per-symbol profit factor: "—" without trades, "∞" with no losing trade. */
  pfLabel(v: number | null): string {
    if (v === null) return '—';
    return Number.isFinite(v) ? v.toFixed(2) : '∞';
  }

  // Sum(wins) / Sum(|losses|). >1 means net profitable. No losing trade →
  // unbounded, shown "∞" (a 99 cap read as a real ratio, like the per-symbol table did).
  readonly profitFactor = computed(() => {
    const closed = this.closedPositions().filter(pnlKnown);
    if (closed.length === 0) return null;
    const grossWin = closed.filter((p) => p.realizedPnL > 0).reduce((s, p) => s + p.realizedPnL, 0);
    const grossLoss = Math.abs(
      closed.filter((p) => p.realizedPnL < 0).reduce((s, p) => s + p.realizedPnL, 0),
    );
    if (grossLoss === 0) return grossWin > 0 ? Number.POSITIVE_INFINITY : null;
    return +(grossWin / grossLoss).toFixed(2);
  });

  // Mean hold duration in hours across closed positions. Useful for sanity-
  // checking strategy hold times against backtest expectations.
  readonly avgHoldHours = computed(() => {
    const closed = this.closedPositions().filter((p) => p.openedAt && p.closedAt);
    if (closed.length === 0) return null;
    const sum = closed.reduce((acc, p) => {
      const ms = new Date(p.closedAt!).getTime() - new Date(p.openedAt).getTime();
      return acc + Math.max(0, ms);
    }, 0);
    return +(sum / closed.length / 3_600_000).toFixed(1);
  });

  // ── Column definitions ────────────────────────────────────────────
  //
  // Fourteen columns at the shared 88px minimum wrapped headers ("CURREN / T")
  // and cut "Opened" off at 1440px. Paired values now share a two-line cell —
  // current price under entry, P&L % under the dollar figure, distance under
  // SL / TP — so the minimums fit the content column. Each combined column
  // keeps its primary field (server sort unchanged); renderers style inline
  // because AG Grid renders them outside this component's style scope.
  readonly openColumnDefs: ColDef<PositionDto>[] = [
    {
      field: 'symbol',
      headerName: 'Symbol',
      width: 96,
      minWidth: 96,
      cellStyle: { fontWeight: '600' },
    },
    {
      field: 'direction',
      headerName: 'Dir',
      width: 80,
      minWidth: 80,
      cellRenderer: DirectionCellComponent,
    },
    {
      field: 'averageEntryPrice',
      headerName: 'Entry',
      headerTooltip: 'Average entry price, with the current price underneath',
      width: 108,
      minWidth: 108,
      type: 'rightAligned',
      cellRenderer: (p: any) => {
        const d = p.data as PositionDto | undefined;
        if (!d) return '';
        const entry = d.averageEntryPrice != null ? Number(d.averageEntryPrice).toFixed(5) : '—';
        const now = d.currentPrice != null ? `now ${Number(d.currentPrice).toFixed(5)}` : 'now —';
        return posStack(entry, now);
      },
    },
    {
      field: 'openLots',
      headerName: 'Lots',
      width: 72,
      minWidth: 72,
      type: 'rightAligned',
      cellStyle: POS_NUM_CELL,
      valueFormatter: (p: any) => (p.value != null ? Number(p.value).toFixed(2) : '—'),
    },
    {
      field: 'unrealizedPnL',
      headerName: 'Unrealized',
      headerTooltip: 'Unrealized P&L, with P&L % underneath',
      width: 108,
      minWidth: 108,
      type: 'rightAligned',
      cellRenderer: (params: any) => {
        if (params.value == null) return '-';
        const v = Number(params.value);
        const color = v >= 0 ? '#248A3D' : '#D70015';
        const sign = v >= 0 ? '+' : '';
        const pct = pnlPct(params.data as PositionDto);
        const pctTxt = pct === null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
        return posStack(
          `<span style="color:${color};font-weight:600">${sign}${v.toFixed(2)}</span>`,
          pctTxt,
        );
      },
    },
    {
      headerName: 'R',
      headerTooltip: 'Open P&L in multiples of the initial risk',
      colId: 'rMultiple',
      width: 72,
      minWidth: 72,
      type: 'rightAligned',
      cellStyle: POS_NUM_CELL,
      valueGetter: (p: any) => rMultiple(p.data as PositionDto),
      cellRenderer: (params: any) => {
        const v = params.value as number | null;
        if (v === null) return '<span style="color:#8E8E93">—</span>';
        const color = v >= 0 ? '#248A3D' : '#D70015';
        const sign = v >= 0 ? '+' : '';
        return `<span style="color:${color};font-weight:600;font-variant-numeric:tabular-nums">${sign}${v.toFixed(2)}R</span>`;
      },
    },
    {
      field: 'stopLoss',
      headerName: 'SL',
      headerTooltip: 'Stop loss, with the distance to it underneath',
      width: 104,
      minWidth: 104,
      type: 'rightAligned',
      cellRenderer: (p: any) => {
        const d = p.data as PositionDto | undefined;
        if (!d) return '';
        const sl = d.stopLoss != null ? Number(d.stopLoss).toFixed(5) : '—';
        const dist = pipsToSl(d);
        return posStack(sl, dist !== null ? `${dist.toFixed(1)}p away` : '—');
      },
    },
    {
      field: 'takeProfit',
      headerName: 'TP',
      headerTooltip: 'Take profit, with the distance to it underneath',
      width: 104,
      minWidth: 104,
      type: 'rightAligned',
      cellRenderer: (p: any) => {
        const d = p.data as PositionDto | undefined;
        if (!d) return '';
        const tp = d.takeProfit != null ? Number(d.takeProfit).toFixed(5) : '—';
        const dist = pipsToTp(d);
        return posStack(tp, dist !== null ? `${dist.toFixed(1)}p away` : '—');
      },
    },
    {
      field: 'openedAt',
      headerName: 'Opened',
      width: 104,
      minWidth: 104,
      cellStyle: { color: 'var(--text-secondary)' },
      valueFormatter: (p: any) => this.relativeTimePipe.transform(p.value),
    },
    // No Status column here: every row on the Open tab is "Open", and the
    // 15-column grid was truncating eight headers to make room for it.
    {
      headerName: '',
      colId: 'actions',
      width: 92,
      minWidth: 92,
      sortable: false,
      cellStyle: { justifyContent: 'flex-end' },
      cellRenderer: (params: any) => {
        const pos = params.data as PositionDto | undefined;
        if (!pos || pos.status !== 'Open') return '';
        const isClosing = this.closingId() === pos.id;
        const disabled = isClosing || this.closingId() !== null;
        const bg = disabled ? 'rgba(142,142,147,0.18)' : 'rgba(255,59,48,0.14)';
        const color = disabled ? '#8E8E93' : '#D70015';
        const label = isClosing ? 'Closing…' : 'Close';
        return `<button data-action="close" ${disabled ? 'disabled' : ''} style="height:24px;padding:0 12px;border:none;border-radius:999px;font-size:11px;font-weight:600;cursor:${disabled ? 'not-allowed' : 'pointer'};background:${bg};color:${color}">${label}</button>`;
      },
      onCellClicked: (p: any) => {
        const target = p.event?.target as HTMLElement | undefined;
        const action = target?.getAttribute('data-action');
        if (action === 'close' && p.data) {
          this.requestClose(p.data as PositionDto);
        }
      },
    },
    configHashColumn<PositionDto>(),
  ];

  readonly closedColumnDefs: ColDef<PositionDto>[] = [
    {
      headerName: 'W/L',
      colId: 'wl',
      width: 70,
      valueGetter: (p: any) => (p.data as PositionDto).realizedPnL,
      cellRenderer: (params: any) => {
        // Unknown realised P&L is neither a win nor "Flat" — it read "Flat"
        // beside a 33-pip move and an "n/a" Realized cell.
        if (!pnlKnown(params.data as PositionDto)) {
          return `<span title="Realised P&L could not be recovered from broker deal history" style="background:rgba(255,149,0,0.12);color:#C93400;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600">?</span>`;
        }
        const v = params.value as number;
        const isWin = v > 0;
        const isFlat = v === 0;
        const bg = isWin
          ? 'rgba(52,199,89,0.12)'
          : isFlat
            ? 'rgba(142,142,147,0.12)'
            : 'rgba(255,59,48,0.12)';
        const color = isWin ? '#248A3D' : isFlat ? '#636366' : '#D70015';
        const label = isWin ? 'Win' : isFlat ? 'Flat' : 'Loss';
        return `<span style="background:${bg};color:${color};padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600">${label}</span>`;
      },
    },
    { field: 'symbol', headerName: 'Symbol', width: 90 },
    {
      field: 'direction',
      headerName: 'Dir',
      width: 80,
      cellRenderer: DirectionCellComponent,
    },
    {
      field: 'averageEntryPrice',
      headerName: 'Entry',
      width: 100,
      cellClass: 'mono',
      valueFormatter: (p: any) => (p.value != null ? Number(p.value).toFixed(5) : '—'),
    },
    {
      field: 'currentPrice',
      headerName: 'Exit',
      width: 100,
      cellClass: 'mono',
      valueFormatter: (p: any) => (p.value != null ? Number(p.value).toFixed(5) : '—'),
    },
    {
      // CLOSED rows must show what TRADED, not what is still open. A full close
      // decrements openLots to zero on the engine's virtual SL/TP path, so this
      // column read 0.00 for those rows while EA-closed rows kept their size.
      field: 'tradedLots',
      headerName: 'Lots',
      width: 70,
      cellClass: 'mono',
      valueFormatter: (p: any) => (p.value != null ? Number(p.value).toFixed(2) : '—'),
    },
    {
      field: 'realizedPnL',
      headerName: 'Realized',
      width: 110,
      cellRenderer: (params: any) => {
        // A position the engine could not reconcile carries realizedPnL = 0 meaning UNKNOWN,
        // not break-even. Rendering it as "+0.00" turned real wins into "Flat" rows — position
        // 6231 showed +0.00 next to a +0.73R price move. Say unknown instead.
        if ((params.data as PositionDto)?.pnlUnreconciledAt) {
          return `<span style="color:#FF9500;font-weight:600;font-family:'SF Mono',monospace;font-size:12px" title="Realised P&L could not be recovered from broker deal history — value unknown, not zero">n/a</span>`;
        }
        if (params.value == null) return '-';
        const color = params.value >= 0 ? '#34C759' : '#FF3B30';
        const sign = params.value >= 0 ? '+' : '';
        return `<span style="color:${color};font-weight:600;font-family:'SF Mono',monospace;font-size:12px">${sign}${Number(params.value).toFixed(2)}</span>`;
      },
    },
    {
      headerName: 'R',
      colId: 'rMultipleClosed',
      width: 70,
      cellClass: 'mono',
      valueGetter: (p: any) => rMultipleClosed(p.data as PositionDto),
      cellRenderer: (params: any) => {
        const v = params.value as number | null;
        if (v === null) return '<span style="color:#8E8E93">—</span>';
        const color = v >= 0 ? '#34C759' : '#FF3B30';
        const sign = v >= 0 ? '+' : '';
        return `<span style="color:${color};font-weight:600;font-family:'SF Mono',monospace;font-size:12px">${sign}${v.toFixed(2)}R</span>`;
      },
    },
    {
      headerName: 'Hold',
      colId: 'hold',
      width: 100,
      valueGetter: (params: any) => {
        const d = params.data as PositionDto;
        if (!d?.openedAt || !d?.closedAt) return '—';
        const ms = new Date(d.closedAt).getTime() - new Date(d.openedAt).getTime();
        const hours = Math.floor(ms / 3600000);
        const minutes = Math.floor((ms % 3600000) / 60000);
        if (hours > 24) {
          const days = Math.floor(hours / 24);
          return `${days}d ${hours % 24}h`;
        }
        return `${hours}h ${minutes}m`;
      },
    },
    {
      field: 'openedAt',
      headerName: 'Opened',
      width: 105,
      valueFormatter: (p: any) => this.relativeTimePipe.transform(p.value),
    },
    {
      field: 'closedAt',
      headerName: 'Closed',
      width: 105,
      valueFormatter: (p: any) => (p.value ? this.relativeTimePipe.transform(p.value) : '—'),
    },
    configHashColumn<PositionDto>(),
  ];

  // ── Filters ────────────────────────────────────────────────────────
  readonly closedFilter = signal<'all' | 'wins' | 'losses' | 'flat' | 'unknown' | 'today'>('all');
  /** Closed at exactly 0.00 — the remainder that made "Wins + Losses ≠ Closed". */
  readonly closedFlatCount = computed(
    () => this.closedPositions().filter((p) => pnlKnown(p) && p.realizedPnL === 0).length,
  );
  /** Realised P&L unknown (unreconciled) — used to be counted as breakeven. */
  readonly closedUnknownCount = computed(
    () => this.closedPositions().filter((p) => !pnlKnown(p)).length,
  );

  readonly closedWinsCount = computed(
    () => this.closedPositions().filter((p) => p.realizedPnL > 0).length,
  );
  readonly closedLossesCount = computed(
    () => this.closedPositions().filter((p) => p.realizedPnL < 0).length,
  );
  readonly closedTodayCount = computed(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return this.closedPositions().filter(
      (p) => p.closedAt && new Date(p.closedAt).getTime() >= start.getTime(),
    ).length;
  });

  onRowClick(p: PositionDto): void {
    // Every row click opens the chart modal directly — entry / SL / TP / exit
    // (or live price) visualised against the bar history. Operator preference
    // (2026-07-21): no side drawer. Closing a position is available inline via
    // the row's Actions button, so the chart stays a focused read view.
    this.openChartFor(p);
  }

  // ── Click-to-chart for closed positions ────────────────────────────────
  // Mirrors the EA Positions panel's `openChart`: builds a TradeChartSelection
  // from a PositionDto, then asynchronously fetches signal→order timing so
  // the chart can show the signal-to-fill latency once it lands. Closed
  // positions surface exitPrice + exitTime; the action footer is null
  // because there's nothing destructive left to do.
  readonly chartSelection = signal<TradeChartSelection | null>(null);
  readonly chartOpen = signal(false);
  private selectedChartPositionId: number | null = null;

  openChartFor(p: PositionDto): void {
    if (!p.symbol) return;
    const isClosed = p.status === 'Closed';
    this.selectedChartPositionId = p.id;
    this.chartSelection.set({
      title: `Position #${p.id} · ${p.symbol} · ${p.direction}`,
      symbol: p.symbol,
      direction: p.direction === 'Long' ? 'Buy' : 'Sell',
      referencePrice: p.averageEntryPrice,
      referenceTime: p.openedAt,
      referenceLabel: 'ENTRY',
      stopLoss: p.stopLoss,
      takeProfit: p.takeProfit,
      // Closed: `currentPrice` carries the exit fill price (same convention
      // the drawer uses); open: `currentPrice` is the live tick.
      currentPrice: isClosed ? null : p.currentPrice,
      // Closed positions have no meaningful "now" — the trade is done. Open
      // positions get patched once the account-aware live-price fetch lands.
      currentAsk: null,
      exitPrice: isClosed ? p.currentPrice : null,
      exitTime: isClosed ? p.closedAt : null,
      action: null,
    });
    this.chartOpen.set(true);

    // Account-aware live bid/ask for open positions — draws the BID + ASK
    // pair using this broker's current spread.  Skipped for closed positions
    // (the chart is a post-mortem, not a live view).
    if (!isClosed) {
      this.marketData
        .getAccountLivePrice(p.tradingAccountId, p.symbol)
        .pipe(catchError(() => of(null)))
        .subscribe((res) => {
          if (!res?.status || !res.data) return;
          if (this.selectedChartPositionId !== p.id) return;
          const cur = this.chartSelection();
          if (!cur) return;
          const bid = res.data.bid ?? cur.currentPrice;
          const ask =
            bid !== null && res.data.perAccountSpread !== null
              ? bid + res.data.perAccountSpread
              : res.data.ask;
          this.chartSelection.set({
            ...cur,
            currentPrice: bid,
            currentAsk: ask,
          });
        });
    }

    // Patch the selection with signal→order timing once the service responds.
    // Wrapped in a try/catch via `catchError` so a timing-endpoint failure
    // (uncommon) doesn't tear down the chart — the latency badge just stays
    // hidden in that case.
    this.positionsService
      .getTiming(p.id)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (!res?.status || !res.data) return;
        if (this.selectedChartPositionId !== p.id) return; // operator moved on
        const cur = this.chartSelection();
        if (!cur) return;
        this.chartSelection.set({
          ...cur,
          signalAt: res.data.signalGeneratedAt ?? res.data.signalTriggeredAt,
          orderPlacedAt: res.data.orderPlacedAt,
        });
      });
  }

  // ── Drawer template helpers ──────────────────────────────────────
  pnlPctValue(p: PositionDto): number | null {
    return pnlPct(p);
  }
  pnlPctLabel(p: PositionDto): string {
    const v = pnlPct(p);
    if (v === null) return '—';
    const sign = v >= 0 ? '+' : '';
    return `${sign}${v.toFixed(2)}%`;
  }
  rMultipleValue(p: PositionDto): number | null {
    return p.status === 'Closed' ? rMultipleClosed(p) : rMultiple(p);
  }
  rMultipleLabel(p: PositionDto): string {
    const v = this.rMultipleValue(p);
    if (v === null) return '—';
    const sign = v >= 0 ? '+' : '';
    return `${sign}${v.toFixed(2)}R`;
  }
  pipsToSlLabel(p: PositionDto): string {
    const v = pipsToSl(p);
    return v !== null ? `${v.toFixed(1)}p` : '—';
  }
  pipsToTpLabel(p: PositionDto): string {
    const v = pipsToTp(p);
    return v !== null ? `${v.toFixed(1)}p` : '—';
  }

  // ── Closed-tab quick stats ───────────────────────────────────────
  readonly closedTotalRealized = computed(() =>
    this.closedPositions().reduce((s, p) => s + p.realizedPnL, 0),
  );

  readonly closedAvgWin = computed(() => {
    const wins = this.closedPositions().filter((p) => p.realizedPnL > 0);
    if (wins.length === 0) return null;
    return wins.reduce((s, p) => s + p.realizedPnL, 0) / wins.length;
  });

  readonly closedAvgLoss = computed(() => {
    const losses = this.closedPositions().filter((p) => p.realizedPnL < 0);
    if (losses.length === 0) return null;
    return losses.reduce((s, p) => s + p.realizedPnL, 0) / losses.length;
  });

  readonly closedBestTrade = computed(() => {
    const positives = this.closedPositions()
      .map((p) => p.realizedPnL)
      .filter((v) => v > 0);
    return positives.length > 0 ? Math.max(...positives) : null;
  });

  readonly closedWorstTrade = computed(() => {
    const negatives = this.closedPositions()
      .map((p) => p.realizedPnL)
      .filter((v) => v < 0);
    return negatives.length > 0 ? Math.min(...negatives) : null;
  });

  // Expectancy: average P&L per trade. > 0 means the system is net profitable
  // even with a sub-50% win rate (asymmetric reward/risk).
  readonly closedExpectancy = computed(() => {
    const closed = this.closedPositions().filter(pnlKnown);
    if (closed.length === 0) return null;
    return closed.reduce((s, p) => s + p.realizedPnL, 0) / closed.length;
  });

  // Largest run of consecutive same-sign trades. Tells the operator whether
  // the strategy is streaky — useful for sizing decisions.
  private readonly largestStreakInfo = computed(() => {
    const closed = [...this.closedPositions()]
      .filter((p) => p.closedAt)
      .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''));
    if (closed.length === 0) return { length: 0, isWins: true };
    let bestLen = 0,
      bestSign: 'win' | 'loss' = 'win',
      curLen = 0,
      curSign: 'win' | 'loss' | 'flat' = 'flat';
    for (const p of closed) {
      const sign: 'win' | 'loss' | 'flat' =
        p.realizedPnL > 0 ? 'win' : p.realizedPnL < 0 ? 'loss' : 'flat';
      if (sign === 'flat') {
        curLen = 0;
        curSign = 'flat';
        continue;
      }
      if (sign === curSign) {
        curLen++;
      } else {
        curLen = 1;
        curSign = sign;
      }
      if (curLen > bestLen) {
        bestLen = curLen;
        bestSign = curSign;
      }
    }
    return { length: bestLen, isWins: bestSign === 'win' };
  });
  readonly closedLargestStreak = computed(() => this.largestStreakInfo().length || null);
  readonly closedLargestStreakIsWins = computed(() => this.largestStreakInfo().isWins);

  // ── Analytics-tab KPIs ───────────────────────────────────────────

  readonly closedStdDev = computed(() => {
    const closed = this.closedPositions();
    if (closed.length < 2) return null;
    const mean = closed.reduce((s, p) => s + p.realizedPnL, 0) / closed.length;
    const variance =
      closed.reduce((s, p) => s + (p.realizedPnL - mean) ** 2, 0) / (closed.length - 1);
    return Math.sqrt(variance);
  });

  /**
   * Per-trade Sharpe-like ratio: mean(P&L) / stddev(P&L). Not annualized — this
   * is a unitless ratio comparing average reward to volatility of trade
   * outcomes. Useful for cross-strategy comparison; for portfolio-level
   * Sharpe, use the strategy analytics page.
   */
  readonly sharpeLikeRatio = computed(() => {
    const std = this.closedStdDev();
    if (std === null || std === 0) return null;
    const mean = this.closedExpectancy();
    return mean === null ? null : +(mean / std).toFixed(2);
  });

  /**
   * Maximum peak-to-trough drawdown of the cumulative P&L curve. Returned
   * as an absolute (positive) currency amount — biggest cumulative loss
   * from any prior high.
   */
  private readonly drawdownSeries = computed(() => {
    const closed = [...this.closedPositions()]
      .filter((p) => p.closedAt)
      .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''));
    let cum = 0;
    let peak = 0;
    let maxDD = 0;
    // [closedAt ms, value] pairs for a TIME axis. These were category axes, one
    // slot per trade, so a burst of trades on one day took more width than a
    // quiet fortnight — and the drawdown chart's dates did not line up with the
    // equity chart's beside it.
    const cumulative: [number, number][] = [];
    const peakSeries: [number, number][] = [];
    const drawdownSeries: [number, number][] = [];
    for (const p of closed) {
      cum += p.realizedPnL;
      if (cum > peak) peak = cum;
      const dd = peak - cum;
      if (dd > maxDD) maxDD = dd;
      const t = new Date(p.closedAt!).getTime();
      cumulative.push([t, +cum.toFixed(2)]);
      peakSeries.push([t, +peak.toFixed(2)]);
      drawdownSeries.push([t, +(-dd).toFixed(2)]);
    }
    return { count: closed.length, cumulative, peakSeries, drawdownSeries, maxDD };
  });

  readonly maxDrawdownAmount = computed(() => {
    const dd = this.drawdownSeries().maxDD;
    return dd === 0 ? null : -dd;
  });

  readonly longClosedPnL = computed(() =>
    this.closedPositions()
      .filter((p) => p.direction === 'Long')
      .reduce((s, p) => s + p.realizedPnL, 0),
  );
  readonly shortClosedPnL = computed(() =>
    this.closedPositions()
      .filter((p) => p.direction === 'Short')
      .reduce((s, p) => s + p.realizedPnL, 0),
  );

  // Per-day P&L: bucket closed positions by their closedAt date, sum P&L.
  // Drives Best day / Worst day / Trading days KPIs and the day-of-week chart.
  private readonly dailyPnLs = computed(() => {
    const map = new Map<string, number>();
    for (const p of this.closedPositions()) {
      if (!p.closedAt) continue;
      const day = p.closedAt.slice(0, 10);
      map.set(day, (map.get(day) ?? 0) + p.realizedPnL);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  });

  readonly bestDayPnL = computed(() => {
    const days = this.dailyPnLs();
    if (days.length === 0) return null;
    return Math.max(...days.map(([, v]) => v));
  });

  readonly worstDayPnL = computed(() => {
    const days = this.dailyPnLs();
    if (days.length === 0) return null;
    return Math.min(...days.map(([, v]) => v));
  });

  readonly tradingDaysCount = computed(() => this.dailyPnLs().length || null);

  // ── Analytics-tab charts ─────────────────────────────────────────

  readonly equityCurveChart = computed<EChartsOption>(() => {
    const { count, cumulative, peakSeries } = this.drawdownSeries();
    if (count === 0) return this.emptyChartOption('No closed trades');
    const last = cumulative[cumulative.length - 1]?.[1] ?? 0;
    const lineColor = last >= 0 ? '#34C759' : '#FF3B30';
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v) => usd(tooltipNumber(v)) },
      legend: { bottom: 0, textStyle: { fontSize: 10 } },
      grid: { top: 8, right: 16, bottom: 32, left: 50 },
      xAxis: TIME_AXIS,
      yAxis: { type: 'value', axisLabel: { fontSize: 9, color: '#8E8E93' } },
      series: [
        {
          name: 'Equity',
          type: 'line',
          // Realised equity moves in trade-sized steps; the spline drew dips
          // and recoveries between closes that no account had.
          step: 'end',
          symbol: 'none',
          data: cumulative,
          lineStyle: { color: lineColor, width: 2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: hexAlpha(lineColor, 0.25) },
                { offset: 1, color: hexAlpha(lineColor, 0.0) },
              ],
            } as any,
          },
        },
        {
          name: 'High-water',
          type: 'line',
          step: 'end' as const,
          symbol: 'none',
          data: peakSeries,
          lineStyle: { color: '#8E8E93', width: 1, type: 'dashed' },
        },
      ],
    };
  });

  readonly drawdownChart = computed<EChartsOption>(() => {
    const { count, drawdownSeries: dd } = this.drawdownSeries();
    if (count === 0) return this.emptyChartOption('No closed trades');
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v) => usd(tooltipNumber(v)) },
      grid: { top: 8, right: 12, bottom: 32, left: 44 },
      xAxis: TIME_AXIS,
      yAxis: { type: 'value', axisLabel: { fontSize: 9, color: '#8E8E93' } },
      series: [
        {
          name: 'Drawdown',
          type: 'line',
          step: 'end',
          symbol: 'none',
          data: dd,
          lineStyle: { color: '#FF3B30', width: 1.5 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(255,59,48,0.05)' },
                { offset: 1, color: 'rgba(255,59,48,0.3)' },
              ],
            } as any,
          },
        },
      ],
    };
  });

  readonly netPnlBySymbolChart = computed<EChartsOption>(() => {
    const map = new Map<string, number>();
    for (const p of this.closedPositions()) {
      if (!p.symbol) continue;
      map.set(p.symbol, (map.get(p.symbol) ?? 0) + p.realizedPnL);
    }
    // The ten biggest contributors by MAGNITUDE, then best → worst. Taking the
    // top ten by value kept the ten best symbols and dropped every big loser
    // (EURUSD, the window's −$129k, was not on the chart).
    const sorted = Array.from(map.entries())
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 10)
      .sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return this.emptyChartOption('No closed trades');
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v) => usd(tooltipNumber(v)) },
      grid: { top: 8, right: 16, bottom: 24, left: 70 },
      xAxis: { type: 'value', axisLabel: { fontSize: 9, color: '#8E8E93' } },
      yAxis: {
        type: 'category',
        data: sorted.map(([s]) => s).reverse(),
        axisLabel: { fontSize: 10, color: '#8E8E93' },
      },
      series: [
        {
          type: 'bar',
          data: sorted
            .map(([, v]) => ({
              value: +v.toFixed(2),
              itemStyle: { color: v >= 0 ? '#34C759' : '#FF3B30' },
            }))
            .reverse(),
          barMaxWidth: 18,
        },
      ],
    };
  });

  readonly longShortPerformanceChart = computed<EChartsOption>(() => {
    const closed = this.closedPositions();
    if (closed.length === 0) return this.emptyChartOption('No closed trades');
    const longTrades = closed.filter((p) => p.direction === 'Long');
    const shortTrades = closed.filter((p) => p.direction === 'Short');
    const longPnl = longTrades.reduce((s, p) => s + p.realizedPnL, 0);
    const shortPnl = shortTrades.reduce((s, p) => s + p.realizedPnL, 0);
    // One bar per side on a dollar axis, trade counts in the labels. Trade
    // counts and dollars used to share one value axis (stacked), so the
    // "Trades" row was a few hundred units against a ±$100k scale — invisible.
    const rows = [
      { side: 'Long', pnl: longPnl, n: longTrades.length },
      { side: 'Short', pnl: shortPnl, n: shortTrades.length },
    ];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          const r = rows[1 - (params[0]?.dataIndex ?? 0)];
          return r ? `${r.side}<br/>Net P&L: ${usd(r.pnl)}<br/>Trades: ${r.n}` : '';
        },
      },
      grid: { top: 8, right: 16, bottom: 24, left: 8, containLabel: true },
      xAxis: { type: 'value', axisLabel: { fontSize: 9, color: '#8E8E93' } },
      yAxis: {
        type: 'category',
        data: rows.map((r) => `${r.side} · ${r.n} trades`).reverse(),
        axisLabel: { fontSize: 10, color: '#8E8E93' },
      },
      series: [
        {
          name: 'Net P&L',
          type: 'bar',
          data: rows
            .map((r) => ({
              value: +r.pnl.toFixed(2),
              itemStyle: { color: r.pnl >= 0 ? '#34C759' : '#FF3B30' },
            }))
            .reverse(),
          barMaxWidth: 22,
        },
      ],
    };
  });

  readonly pnlByDayOfWeekChart = computed<EChartsOption>(() => {
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const buckets = new Array(7).fill(0) as number[];
    const counts = new Array(7).fill(0) as number[];
    for (const p of this.closedPositions()) {
      if (!p.closedAt) continue;
      const dow = new Date(p.closedAt).getDay(); // 0=Sun..6=Sat
      const idx = (dow + 6) % 7; // shift so Mon=0
      buckets[idx] = (buckets[idx] ?? 0) + p.realizedPnL;
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    if (buckets.every((v) => v === 0) && counts.every((v) => v === 0)) {
      return this.emptyChartOption('No closed trades');
    }
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const idx = params[0]?.dataIndex ?? 0;
          return `${labels[idx]}<br/>P&L: ${(buckets[idx] ?? 0).toFixed(2)}<br/>Trades: ${counts[idx] ?? 0}`;
        },
      },
      grid: { top: 12, right: 12, bottom: 24, left: 40 },
      xAxis: { type: 'category', data: labels, axisLabel: { fontSize: 10, color: '#8E8E93' } },
      yAxis: { type: 'value', axisLabel: { fontSize: 9, color: '#8E8E93' } },
      series: [
        {
          type: 'bar',
          data: buckets.map((v) => ({
            value: +v.toFixed(2),
            itemStyle: {
              color: v >= 0 ? '#34C759' : '#FF3B30',
              borderRadius: [3, 3, 0, 0] as [number, number, number, number],
            },
          })),
          barMaxWidth: 30,
        },
      ],
    };
  });

  // ── Analytics-tab detailed per-symbol breakdown ─────────────────
  readonly analyticsPerSymbol = computed(() => {
    const map = new Map<string, { symbol: string; pnls: number[] }>();
    for (const p of this.closedPositions()) {
      // P&L statistics: a trade whose realised P&L is unknown has none to add.
      if (!p.symbol || !pnlKnown(p)) continue;
      let s = map.get(p.symbol);
      if (!s) {
        s = { symbol: p.symbol, pnls: [] };
        map.set(p.symbol, s);
      }
      s.pnls.push(p.realizedPnL);
    }
    return (
      Array.from(map.values())
        .map((s) => {
          const wins = s.pnls.filter((v) => v > 0);
          const losses = s.pnls.filter((v) => v < 0);
          const grossWin = wins.reduce((a, b) => a + b, 0);
          const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
          const netPnL = s.pnls.reduce((a, b) => a + b, 0);
          // Per-symbol drawdown: walk the trade sequence, track peak/trough.
          let cum = 0;
          let peak = 0;
          let maxDD = 0;
          for (const v of s.pnls) {
            cum += v;
            if (cum > peak) peak = cum;
            const dd = peak - cum;
            if (dd > maxDD) maxDD = dd;
          }
          return {
            symbol: s.symbol,
            trades: s.pnls.length,
            wins: wins.length,
            losses: losses.length,
            winRatePct: s.pnls.length > 0 ? (wins.length / s.pnls.length) * 100 : 0,
            netPnL,
            avgWin: wins.length > 0 ? grossWin / wins.length : null,
            avgLoss: losses.length > 0 ? -grossLoss / losses.length : null,
            // No losing trade → unbounded; rendered "∞". A 99 sentinel read as a real
            // profit factor (EURAUD "99.00" on three wins).
            profitFactor:
              grossLoss === 0
                ? grossWin > 0
                  ? Number.POSITIVE_INFINITY
                  : null
                : +(grossWin / grossLoss).toFixed(2),
            expectancy: s.pnls.length > 0 ? netPnL / s.pnls.length : 0,
            maxDD: -maxDD,
          };
        })
        // Every symbol, best to worst. It kept the 12 BEST by net P&L, so the
        // table "sorted by net P&L" silently dropped the biggest losers — EURUSD
        // (−$129k of the window's −$139k) never appeared.
        .sort((a, b) => b.netPnL - a.netPnL)
    );
  });

  // ── Closed-tab cumulative sparkline ──────────────────────────────
  readonly cumulativeSparklineSubtitle = computed(() => {
    const closed = [...this.closedPositions()]
      .filter((p) => p.closedAt)
      .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''));
    const n = closed.length;
    if (n === 0) return 'No closed trades in window';

    // Walk the equity curve to derive headline stats — peak, max drawdown,
    // ending P&L. Cheaper to compute here once than to thread shared state
    // out of the chart computed.
    let cum = 0;
    let peak = 0;
    let maxDrawdown = 0;
    for (const p of closed) {
      cum += p.realizedPnL;
      if (cum > peak) peak = cum;
      const dd = peak - cum;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }
    return `${n} trades · ending ${usd(cum)} · peak ${usd(peak)} · max DD ${usd(-maxDrawdown)}`;
  });

  readonly cumulativeSparklineChart = computed<EChartsOption>(() => {
    const closed = [...this.closedPositions()]
      .filter((p) => p.closedAt)
      .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''));
    if (closed.length === 0) return this.emptyChartOption('No closed trades');

    // Build the cumulative series + a running high-water-mark series so
    // drawdown from peak is visible at a glance. Stepped, not smooth —
    // equity moves in discrete trade-sized jumps, and `smooth: true` on a
    // sharp drawdown produces an ugly curved overshoot that looked like
    // a rendering bug.
    let cum = 0;
    let peak = 0;
    // [closedAt ms, value] on a time axis. The category axis (one slot per
    // trade) labelled only 08-04 / 08-26 / 09-02 across a window that runs to
    // mid-October, because 16 trades on one day took 16 slots.
    const cumValues: [number, number][] = [];
    const peakValues: [number, number][] = [];
    const tooltipMeta: {
      idx: number;
      closedAt: string;
      symbol: string | null;
      realized: number;
    }[] = [];
    closed.forEach((p, idx) => {
      cum += p.realizedPnL;
      if (cum > peak) peak = cum;
      const t = new Date(p.closedAt!).getTime();
      cumValues.push([t, +cum.toFixed(2)]);
      peakValues.push([t, +peak.toFixed(2)]);
      tooltipMeta.push({
        idx: idx + 1,
        closedAt: p.closedAt!.replace('T', ' ').slice(0, 19),
        symbol: p.symbol,
        realized: p.realizedPnL,
      });
    });
    const last = cumValues[cumValues.length - 1]?.[1] ?? 0;
    const lineColor = last >= 0 ? '#34C759' : '#FF3B30';

    const opt: EChartsOption = {
      animation: false,
      // Show cum + peak rows together in the tooltip; format the header
      // with the trade index + symbol so a single hover answers "which
      // trade was that?" without cross-referencing the table.
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: '#0071e3', width: 1, type: 'dashed' } },
        formatter: (params: any) => {
          const idx = Array.isArray(params) ? params[0]?.dataIndex : params?.dataIndex;
          const meta = tooltipMeta[idx];
          if (!meta) return '';
          const sign = (v: number) => (v >= 0 ? '+' : '');
          const sym = meta.symbol ?? '—';
          return [
            `<div style="font-weight:600;margin-bottom:4px">Trade #${meta.idx} · ${sym}</div>`,
            `<div style="color:#8e8e93;font-size:11px">${meta.closedAt}</div>`,
            `<div style="margin-top:6px">Realized: <strong style="color:${meta.realized >= 0 ? '#15803d' : '#b91c1c'}">${sign(meta.realized)}${meta.realized.toFixed(2)}</strong></div>`,
            `<div>Cumulative: <strong>${sign(cumValues[idx][1])}${cumValues[idx][1].toFixed(2)}</strong></div>`,
            `<div style="color:#8e8e93">Peak: ${peakValues[idx][1].toFixed(2)} · DD ${(cumValues[idx][1] - peakValues[idx][1]).toFixed(2)}</div>`,
          ].join('');
        },
      },
      // `containLabel: true` tells ECharts to reserve space for the axis
      // labels INSIDE the chart bounds — without it the date labels render
      // past the configured `bottom`, spilling out of the chart-card's
      // 220px height and overlapping the filter row below. The numeric
      // padding is now treated as minimum padding; ECharts grows the
      // bottom band as needed for the dense date labels.
      grid: { top: 16, right: 24, bottom: 24, left: 12, containLabel: true },
      xAxis: {
        ...TIME_AXIS,
        axisLabel: { fontSize: 10, color: '#8E8E93', hideOverlap: true, formatter: '{dd} {MMM}' },
        axisLine: { lineStyle: { color: 'rgba(0,0,0,0.08)' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 10,
          color: '#8E8E93',
          formatter: (v: number) =>
            Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0),
        },
        splitLine: { lineStyle: { color: 'rgba(0,0,0,0.05)' } },
      },
      series: [
        // Running peak — thin gray dashed reference so drawdown depth from
        // peak is immediately legible. Drawn FIRST so the equity line
        // paints over it where they coincide.
        {
          name: 'Peak',
          type: 'line',
          step: 'end',
          symbol: 'none',
          data: peakValues,
          lineStyle: { color: '#8E8E93', width: 1, type: 'dashed', opacity: 0.6 },
          z: 1,
        } as any,
        // Cumulative equity — stepped to honestly show per-trade jumps.
        {
          name: 'Cumulative',
          type: 'line',
          step: 'end',
          symbol: 'none',
          data: cumValues,
          lineStyle: { color: lineColor, width: 2 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: hexAlpha(lineColor, 0.22) },
                { offset: 1, color: hexAlpha(lineColor, 0) },
              ],
            } as any,
          },
          // Zero baseline + max-drawdown marker. yAxis: 0 anchors the
          // operator's mental model regardless of the y-range; the
          // drawdown markPoint pin-points the trough on the curve.
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: '#8E8E93', width: 0.8, type: 'dashed', opacity: 0.7 },
            data: [{ yAxis: 0, label: { show: false } } as any],
          },
          markPoint: {
            symbol: 'circle',
            symbolSize: 8,
            data: [
              {
                type: 'min' as const,
                itemStyle: { color: '#FF3B30', borderColor: '#fff', borderWidth: 1.5 },
                label: { show: false },
              },
            ],
          },
          z: 2,
        } as any,
      ],
    };
    return opt;
  });

  // ── Per-symbol breakdown (closed window) ─────────────────────────
  readonly closedPerSymbol = computed(() => {
    const map = new Map<
      string,
      {
        symbol: string;
        trades: number;
        wins: number;
        losses: number;
        pnls: number[];
        holdsMs: number[];
      }
    >();
    for (const p of this.closedPositions()) {
      if (!p.symbol) continue;
      let s = map.get(p.symbol);
      if (!s) {
        s = { symbol: p.symbol, trades: 0, wins: 0, losses: 0, pnls: [], holdsMs: [] };
        map.set(p.symbol, s);
      }
      s.trades++;
      if (p.realizedPnL > 0) s.wins++;
      else if (p.realizedPnL < 0) s.losses++;
      if (pnlKnown(p)) s.pnls.push(p.realizedPnL);
      if (p.openedAt && p.closedAt) {
        const ms = new Date(p.closedAt).getTime() - new Date(p.openedAt).getTime();
        if (ms >= 0) s.holdsMs.push(ms);
      }
    }
    return Array.from(map.values())
      .map((s) => {
        const netPnL = s.pnls.reduce((a, b) => a + b, 0);
        const avgPnL = s.pnls.length > 0 ? netPnL / s.pnls.length : 0;
        const best = s.pnls.length > 0 ? Math.max(...s.pnls) : 0;
        const worst = s.pnls.length > 0 ? Math.min(...s.pnls) : 0;
        const avgHoldMs =
          s.holdsMs.length > 0 ? s.holdsMs.reduce((a, b) => a + b, 0) / s.holdsMs.length : 0;
        return {
          symbol: s.symbol,
          trades: s.trades,
          wins: s.wins,
          losses: s.losses,
          // Breakeven = known closes at 0.00; unknown-P&L closes count in
          // `trades` but in neither this nor the win-rate denominator.
          flat: s.pnls.length - s.wins - s.losses,
          winRatePct: s.pnls.length > 0 ? (s.wins / s.pnls.length) * 100 : 0,
          netPnL,
          avgPnL,
          best,
          worst,
          avgHoldLabel: formatHoldMs(avgHoldMs),
        };
      })
      .sort((a, b) => b.trades - a.trades)
      .slice(0, 12);
  });

  // ── Open-tab insights charts ─────────────────────────────────────
  readonly exposureBySymbolChart = computed<EChartsOption>(() => {
    const open = this.openPositions();
    if (open.length === 0) return this.emptyChartOption('No open positions');
    const map = new Map<string, number>();
    for (const p of open) {
      if (!p.symbol) continue;
      map.set(p.symbol, (map.get(p.symbol) ?? 0) + p.openLots);
    }
    // Every open symbol is listed — a capped top-N hid NZDUSD while two of its
    // positions were open, which defeats an exposure view. Card height scales.
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    return {
      tooltip: { trigger: 'axis' },
      grid: { top: 4, right: 16, bottom: 24, left: 70 },
      xAxis: { type: 'value', minInterval: 0.01, axisLabel: { fontSize: 9, color: '#8E8E93' } },
      yAxis: {
        type: 'category',
        data: sorted.map(([s]) => s).reverse(),
        axisLabel: { fontSize: 10, color: '#8E8E93' },
      },
      series: [
        {
          type: 'bar',
          data: sorted.map(([, v]) => +v.toFixed(2)).reverse(),
          itemStyle: { color: '#0071E3', borderRadius: [0, 3, 3, 0] },
          barMaxWidth: 18,
        },
      ],
    };
  });

  /** ~22px per symbol row so labels stay legible; content-height, not a fixed 180px. */
  readonly exposureChartHeight = computed(() => {
    const symbols = new Set(
      this.openPositions()
        .map((p) => p.symbol)
        .filter(Boolean),
    ).size;
    return `${Math.min(360, Math.max(120, 40 + symbols * 22))}px`;
  });

  /** Long / short split of the open book: lots, unrealized P&L, counts. */
  readonly longShort = computed(() => {
    let longLots = 0,
      shortLots = 0,
      longPnl = 0,
      shortPnl = 0,
      longCount = 0,
      shortCount = 0;
    for (const p of this.openPositions()) {
      if (p.direction === 'Long') {
        longLots += p.openLots;
        longPnl += p.unrealizedPnL;
        longCount++;
      } else {
        shortLots += p.openLots;
        shortPnl += p.unrealizedPnL;
        shortCount++;
      }
    }
    const total = longLots + shortLots;
    const longPct = total > 0 ? (longLots / total) * 100 : 50;
    return { longLots, shortLots, longPnl, shortPnl, longCount, shortCount, longPct };
  });

  readonly longShortSides = computed(() => {
    const ls = this.longShort();
    const total = ls.longLots + ls.shortLots;
    return [
      {
        key: 'long',
        label: 'Long',
        lots: ls.longLots,
        pnl: ls.longPnl,
        count: ls.longCount,
        pct: total > 0 ? (ls.longLots / total) * 100 : 0,
      },
      {
        key: 'short',
        label: 'Short',
        lots: ls.shortLots,
        pnl: ls.shortPnl,
        count: ls.shortCount,
        pct: total > 0 ? (ls.shortLots / total) * 100 : 0,
      },
    ];
  });

  readonly longShortAria = computed(() => {
    const ls = this.longShort();
    return `Long ${this.lotsLabel(ls.longLots)} lots, short ${this.lotsLabel(ls.shortLots)} lots`;
  });

  readonly openSymbolCount = computed(
    () =>
      new Set(
        this.openPositions()
          .map((p) => p.symbol)
          .filter(Boolean),
      ).size,
  );

  readonly closedKnownCount = computed(() => this.closedPositions().filter(pnlKnown).length);

  plural(n: number, word: string): string {
    return n === 1 ? word : `${word}s`;
  }

  lotsLabel(v: number): string {
    return v.toFixed(2);
  }

  signedUsd(v: number): string {
    const abs = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
      Math.abs(v),
    );
    return v > 0 ? `+${abs}` : v < 0 ? `−${abs}` : abs;
  }

  // ── Data fetchers ────────────────────────────────────────────────
  //
  // Both list fetchers drop the global account-scope's tradingAccountIds
  // onto the request filter so PositionQueryFilter narrows server-side.
  // Decorating in one helper keeps the open / closed paths consistent
  // and makes future scope semantics (e.g. include-paper toggle) a
  // one-line change.
  // Decorate a paged table request with the current account scope AND a
  // status filter so the grid narrows server-side. The table fetchers below
  // are for the GRID ONLY — they no longer write the KPI window signals (those
  // are owned exclusively by loadSummaryData), so a page change can't corrupt
  // the headline metrics.
  private scoped(params: PagerRequest, status: 'Open' | 'Closed'): PagerRequest {
    const scopedIds = this.accountScope.accountIds();
    const filter = {
      ...((params.filter as object | null) ?? {}),
      status,
      // "Open" also means Closing: a full close parks the row there until the EA confirms, and a
      // position still live at the broker must not vanish from the page while it waits. `statuses`
      // wins on engines that know it; `status` keeps older engines on the previous behaviour.
      ...(status === 'Open' ? { statuses: OPEN_POSITION_STATUSES } : {}),
      ...(scopedIds.length > 0 ? { tradingAccountIds: Array.from(scopedIds) } : {}),
    };
    return { ...params, filter };
  }

  readonly fetchOpenPositions = (params: PagerRequest): Observable<PagedData<PositionDto>> => {
    return this.positionsService.list(this.scoped(params, 'Open')).pipe(
      map((response) => {
        // A refusal throws into the table's error state; `response.data!` used to make it a TypeError.
        const pagedData = pagedOrThrow(response);
        // Defensive re-filter for older builds where the status filter no-ops.
        const openOnly = pagedData.data.filter(
          (p) => p.status === 'Open' || p.status === 'Closing',
        );
        return { ...pagedData, data: openOnly };
      }),
    );
  };

  // The closed table CLIENT-paginates the loadSummaryData window rather than
  // issuing its own server query. This is deliberate: the wins/losses/today
  // chips can't be expressed as PositionQueryFilter, and the engine clamps
  // page size (~500), so a server-paginated full-history table could never
  // agree with the window-scoped chip counts + KPIs sitting right above it.
  // Paginating the same window makes the table, chips, counts, and KPIs one
  // coherent story (the recent closed window). Filter → search → sort → slice.
  readonly fetchClosedPositions = (params: PagerRequest): Observable<PagedData<PositionDto>> => {
    let rows = this.closedPositions();

    const f = this.closedFilter();
    if (f === 'wins') rows = rows.filter((p) => p.realizedPnL > 0);
    else if (f === 'losses') rows = rows.filter((p) => p.realizedPnL < 0);
    else if (f === 'flat') rows = rows.filter((p) => pnlKnown(p) && p.realizedPnL === 0);
    else if (f === 'unknown') rows = rows.filter((p) => !pnlKnown(p));
    else if (f === 'today') {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      rows = rows.filter((p) => p.closedAt && new Date(p.closedAt).getTime() >= start.getTime());
    }

    const search = ((params.filter as { search?: string } | null)?.search ?? '')
      .trim()
      .toLowerCase();
    if (search) rows = rows.filter((p) => (p.symbol ?? '').toLowerCase().includes(search));

    rows = sortClosedWindow(rows, params.sortBy, params.sortDirection);
    return of(pageOf(rows, params));
  };

  // ── Analytics Charts (computed from closed positions) ──

  readonly pnlDistributionChart = computed<EChartsOption>(() => {
    const positions = this.closedPositions();
    const pnls = positions.map((p) => p.realizedPnL);
    if (pnls.length === 0) return this.emptyChartOption('No data');

    const min = Math.min(...pnls);
    const max = Math.max(...pnls);
    // With every P&L in one narrow band (max ≈ min) twelve auto bins collapse
    // into a single bar; widen the range so at least 8 bins carry a label.
    const binCount = 12;
    const rawSpan = max - min;
    const binSize = rawSpan > 0 ? rawSpan / binCount : Math.max(1, Math.abs(max) / 4 || 1);
    const bins = Array(binCount).fill(0);
    const binLabels: string[] = [];

    for (let i = 0; i < binCount; i++) {
      const lo = min + i * binSize;
      // "-$13,571", not "$-13571".
      const abs = Math.abs(lo).toLocaleString('en-US', { maximumFractionDigits: 0 });
      binLabels.push(`${lo < 0 ? '-' : ''}$${abs}`);
    }

    pnls.forEach((v) => {
      let idx = Math.floor((v - min) / binSize);
      if (idx >= binCount) idx = binCount - 1;
      if (idx < 0) idx = 0;
      bins[idx]++;
    });

    const colors = binLabels.map((_, i) => {
      const midVal = min + (i + 0.5) * binSize;
      return midVal >= 0 ? '#34C759' : '#FF3B30';
    });

    return {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: binLabels, axisLabel: { fontSize: 10 } },
      yAxis: { type: 'value', name: 'Count', nameGap: 14, minInterval: 1 },
      series: [
        {
          type: 'bar',
          data: bins.map((val, i) => ({ value: val, itemStyle: { color: colors[i] } })),
          barWidth: '80%',
        },
      ],
      grid: { left: 50, right: 20, bottom: 40, top: 34 },
    };
  });

  readonly winLossBySymbolChart = computed<EChartsOption>(() => {
    const positions = this.closedPositions();
    if (positions.length === 0) return this.emptyChartOption('No data');

    const symbolMap = new Map<string, { wins: number; losses: number }>();
    positions.forEach((p) => {
      const sym = p.symbol ?? 'Unknown';
      if (!symbolMap.has(sym)) symbolMap.set(sym, { wins: 0, losses: 0 });
      const entry = symbolMap.get(sym)!;
      // Consistent with winRatePct / closedWinsCount / per-symbol breakdown:
      // > 0 is a win, < 0 a loss, exactly 0 is flat (counted as neither).
      if (p.realizedPnL > 0) entry.wins++;
      else if (p.realizedPnL < 0) entry.losses++;
    });

    // Sized to the card: the 12 busiest symbols fit a 220px chart; beyond
    // that rows were being cut off at the bottom with no scroll.
    const symbols = Array.from(symbolMap.entries())
      .sort((a, b) => b[1].wins + b[1].losses - (a[1].wins + a[1].losses))
      .slice(0, 12)
      .map(([s]) => s)
      .reverse();
    const wins = symbols.map((s) => symbolMap.get(s)!.wins);
    const losses = symbols.map((s) => -symbolMap.get(s)!.losses);

    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'value', minInterval: 1 },
      yAxis: { type: 'category', data: symbols, axisLabel: { fontSize: 10 } },
      series: [
        { name: 'Wins', type: 'bar', stack: 'total', data: wins, itemStyle: { color: '#34C759' } },
        {
          name: 'Losses',
          type: 'bar',
          stack: 'total',
          data: losses,
          itemStyle: { color: '#FF3B30' },
        },
      ],
      grid: { left: 80, right: 20, bottom: 20, top: 20 },
    };
  });

  readonly holdDurationVsPnlChart = computed<EChartsOption>(() => {
    const positions = this.closedPositions();
    if (positions.length === 0) return this.emptyChartOption('No data');

    const data = positions
      .filter((p) => p.openedAt && p.closedAt)
      .map((p) => {
        const hours = (new Date(p.closedAt!).getTime() - new Date(p.openedAt).getTime()) / 3600000;
        return [parseFloat(hours.toFixed(1)), parseFloat(p.realizedPnL.toFixed(2))];
      });

    return {
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => `Duration: ${params.value[0]}h<br/>P&L: $${params.value[1]}`,
      },
      xAxis: { type: 'value', name: 'Duration (hours)', nameLocation: 'middle', nameGap: 30 },
      yAxis: { type: 'value', name: 'P&L ($)', nameGap: 14 },
      series: [
        {
          type: 'scatter',
          data,
          symbolSize: 8,
          itemStyle: {
            color: (params: any) => (params.value[1] >= 0 ? '#34C759' : '#FF3B30'),
          },
        },
      ],
      grid: { left: 60, right: 20, bottom: 50, top: 34 },
    };
  });

  readonly pnlBySessionChart = computed<EChartsOption>(() => {
    const positions = this.closedPositions();
    if (positions.length === 0) return this.emptyChartOption('No data');

    const sessions = ['Asian', 'London', 'New York', 'Overlap'];
    const sessionData: Record<string, { total: number; count: number }> = {};
    sessions.forEach((s) => (sessionData[s] = { total: 0, count: 0 }));

    positions.forEach((p) => {
      const hour = new Date(p.openedAt).getUTCHours();
      let session: string;
      if (hour >= 0 && hour < 8) session = 'Asian';
      else if (hour >= 8 && hour < 13) session = 'London';
      else if (hour >= 13 && hour < 17) session = 'New York';
      else session = 'Overlap';
      sessionData[session].total += p.realizedPnL;
      sessionData[session].count++;
    });

    const totals = sessions.map((s) => parseFloat(sessionData[s].total.toFixed(2)));
    const counts = sessions.map((s) => sessionData[s].count);

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const idx = params[0]?.dataIndex ?? 0;
          return `${sessions[idx]}<br/>P&L: $${totals[idx]}<br/>Trades: ${counts[idx]}`;
        },
      },
      xAxis: { type: 'category', data: sessions },
      yAxis: { type: 'value', name: 'P&L ($)', nameGap: 14 },
      series: [
        {
          type: 'bar',
          data: totals.map((v) => ({
            value: v,
            itemStyle: { color: v >= 0 ? '#34C759' : '#FF3B30' },
          })),
          barWidth: '50%',
        },
      ],
      grid: { left: 60, right: 20, bottom: 40, top: 34 },
    };
  });

  readonly rMultipleChart = computed<EChartsOption>(() => {
    const positions = this.closedPositions();
    if (positions.length === 0) return this.emptyChartOption('No data');

    // R-multiple = dimensionless price ratio (exit − entry)/(entry − SL),
    // direction-aware — the same unit-safe measure the table's R column uses
    // (rMultipleClosed). NOT realizedPnL/price-distance, which mixes currency
    // with price units and blows the distribution up to ±100,000R.
    const rValues = positions.map((p) => rMultipleClosed(p)).filter((r): r is number => r !== null);

    if (rValues.length === 0) return this.emptyChartOption('No SL data for R-calc');

    // Fixed R buckets with open tails. Ten equal bins between min and max put
    // ~95 % of trades into the first bar whenever one exit was measured against
    // a stop moved to within a pip of entry (+66R) — "−1.3R … 59.4R".
    const edges = [-Infinity, -2, -1, -0.5, 0, 0.5, 1, 2, 3, Infinity];
    const labels = ['<−2R', '−2…−1', '−1…−½', '−½…0', '0…½', '½…1', '1…2', '2…3', '>3R'];
    const bins = new Array(labels.length).fill(0) as number[];
    for (const v of rValues) {
      const i = edges.findIndex((lo, k) => v >= lo && v < edges[k + 1]);
      if (i >= 0) bins[i]++;
    }

    return {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: labels, axisLabel: { fontSize: 9, interval: 0 } },
      yAxis: { type: 'value', name: 'Count', nameGap: 14, minInterval: 1 },
      series: [
        {
          type: 'bar',
          data: bins.map((val, i) => ({
            value: val,
            itemStyle: { color: i < 4 ? '#FF3B30' : '#34C759' },
          })),
          barWidth: '80%',
        },
      ],
      grid: { left: 50, right: 20, bottom: 40, top: 34 },
    };
  });

  // ── Lifecycle ──

  ngOnInit(): void {
    this.loadSummaryData();

    // Fallback sweep only. Open positions update from `positionLifecycleEvent`
    // (see the realtime merge in the constructor); this timer exists to heal a
    // dropped push or a reconnect gap, not to drive the page. It was 15 s, which
    // meant the book was re-fetched four times a minute whether or not anything
    // had changed — and, because the table swapped in a skeleton each time, that
    // is what the operator saw as flicker.
    this.pollingInterval = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (this.activeTab() === 'open' && this.openTable) {
        this.openTable.loadData();
      }
      this.loadSummaryData();
    }, 60_000);
  }

  ngOnDestroy(): void {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  // ── Helpers ──

  // SOLE writer of the openPositions / closedPositions signals — the window
  // every KPI, chart, and chip count reads. Fetched INDEPENDENTLY of the paged
  // ag-grid tables so paginating a table can never reshape the headline
  // numbers (the previous design let both the tables and this method write the
  // same signals, so the last HTTP response won — flipping every KPI between
  // "current page" and "500-row window").
  //
  // Open and closed are fetched as SEPARATE status-filtered queries: a single
  // 500-row mixed pull could return 500 open positions and zero closed (or an
  // arbitrary truncation of closed), silently starving the win-rate / equity
  // curve. Closed is ordered by closedAt desc so the window is the most-recent
  // trades, not whatever the server's default sort yields.
  private loadSummaryData(): void {
    const scopedIds = this.accountScope.accountIds();
    const base = scopedIds.length > 0 ? { tradingAccountIds: Array.from(scopedIds) } : {};

    // A failed half must NOT read as "no positions" (that zeroes every KPI and the open book):
    // it resolves to null, the previous set is kept, and the error banner says so.
    const failures: string[] = [];
    const rows = (): OperatorFunction<
      { status?: boolean; message?: string | null; data?: { data?: PositionDto[] } | null },
      PositionDto[]
    > =>
      map((r) => {
        if (r?.status === false) throw new Error(r.message || 'the engine refused the request');
        return r?.data?.data ?? [];
      });
    let closedFailure: string | null = null;
    const recover = (label: string): OperatorFunction<PositionDto[], PositionDto[] | null> =>
      catchError((e: { error?: { message?: string }; message?: string }) => {
        const why = e?.error?.message ?? e?.message ?? 'request failed';
        failures.push(`${label}: ${why}`);
        if (label === 'closed') closedFailure = why;
        return of(null);
      });

    this.analyticsLoading.set(true);
    forkJoin({
      open: this.positionsService
        .list({
          currentPage: 1,
          itemCountPerPage: 500,
          filter: { ...base, status: 'Open', statuses: OPEN_POSITION_STATUSES },
        })
        .pipe(rows(), recover('open')),
      closed: this.positionsService
        .list({
          currentPage: 1,
          itemCountPerPage: 500,
          filter: { ...base, status: 'Closed' },
          sortBy: 'closedAt',
          sortDirection: 'desc',
        })
        .pipe(rows(), recover('closed')),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ open, closed }) => {
        // Defensive status re-filter: the status query filter may be a no-op on
        // older engine builds, so we still partition client-side.
        if (open)
          this.openPositions.set(open.filter((p) => p.status === 'Open' || p.status === 'Closing'));
        if (closed) this.closedPositions.set(closed.filter((p) => p.status === 'Closed'));
        if (open && closed) this.summaryEverLoaded.set(true);
        this.summaryError.set(failures.length ? failures.join('; ') : null);
        this.closedError.set(closedFailure);
        this.analyticsLoading.set(false);
      });
  }

  retrySummary(): void {
    this.loadSummaryData();
  }

  private emptyChartOption(text: string): EChartsOption {
    return {
      title: {
        text,
        left: 'center',
        top: 'center',
        textStyle: { color: '#8E8E93', fontSize: 14, fontWeight: 'normal' as const },
      },
    };
  }
}

// ── Module-level pure helpers ───────────────────────────────────────
// Pulled out of the class so AG Grid valueGetters can call them without
// binding `this`.

/**
 * False when the engine gave up recovering this close's realised P&L from
 * broker deal history: its `realizedPnL` 0.00 then means UNKNOWN, so it is
 * neither a win, a loss nor breakeven, and stays out of rate/ratio statistics.
 */
function pnlKnown(p: PositionDto): boolean {
  return !p.pnlUnreconciledAt;
}

function usd(v: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
}

/** A tooltip value as a number — a [time, value] point passes its value. */
function tooltipNumber(v: unknown): number {
  return Number(Array.isArray(v) ? v[v.length - 1] : v);
}

/** Shared time x-axis for the P&L-over-time charts (data as [ms, value] pairs). */
const TIME_AXIS = {
  type: 'time' as const,
  axisLabel: { fontSize: 9, color: '#8E8E93', hideOverlap: true },
  splitLine: { show: false },
};

/**
 * One display unit of the symbol, in price — core/instruments (the pip for FX: the engine's rule; a point off FX).
 * FX values are unchanged except USDNGN, now 0.01 as the engine and broker quote it (golden spec).
 */
function pipSizeFor(symbol: string | null): number {
  return distanceUnitOf(symbol);
}

/** Client-side page a fully-filtered+sorted array into the DataTable's PagedData shape. */
function pageOf(rows: PositionDto[], params: PagerRequest): PagedData<PositionDto> {
  const size = params.itemCountPerPage ?? 25;
  const page = Math.max(1, params.currentPage ?? 1);
  const start = (page - 1) * size;
  return {
    data: rows.slice(start, start + size),
    pager: {
      totalItemCount: rows.length,
      currentPage: page,
      itemCountPerPage: size,
      pageNo: Math.max(1, Math.ceil(rows.length / size)),
      pageSize: size,
      filter: null,
    },
  };
}

/** Value accessor per closed-table colId, for cross-window client sort. */
function closedSortAccessor(colId: string): ((p: PositionDto) => number | string) | null {
  switch (colId) {
    case 'wl':
    case 'realizedPnL':
      return (p) => p.realizedPnL;
    case 'symbol':
      return (p) => p.symbol ?? '';
    case 'direction':
      return (p) => p.direction ?? '';
    case 'averageEntryPrice':
      return (p) => p.averageEntryPrice;
    case 'currentPrice':
      return (p) => p.currentPrice ?? 0;
    case 'openLots':
      return (p) => p.openLots;
    case 'tradedLots':
      return (p) => p.tradedLots ?? p.openLots;
    case 'rMultipleClosed':
      return (p) => rMultipleClosed(p) ?? 0;
    case 'hold':
      return (p) =>
        p.openedAt && p.closedAt
          ? new Date(p.closedAt).getTime() - new Date(p.openedAt).getTime()
          : 0;
    case 'openedAt':
      return (p) => (p.openedAt ? new Date(p.openedAt).getTime() : 0);
    case 'closedAt':
      return (p) => (p.closedAt ? new Date(p.closedAt).getTime() : 0);
    default:
      return null;
  }
}

/**
 * Sort the closed window across ALL rows (not just the visible page) so
 * header-click sort behaves like the old server sort. Falls back to the
 * window's native order (closedAt desc) for unmapped columns / no sort.
 */
function sortClosedWindow(
  rows: PositionDto[],
  sortBy: string | undefined,
  dir: string | undefined,
): PositionDto[] {
  if (!sortBy) return rows;
  const acc = closedSortAccessor(sortBy);
  if (!acc) return rows;
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = acc(a);
    const vb = acc(b);
    if (va < vb) return -sign;
    if (va > vb) return sign;
    return 0;
  });
}

/**
 * P&L as a percentage of notional entry value. Uses unrealizedPnL for open
 * positions and realizedPnL for closed. Null when entry × lots is zero
 * (data corruption / missing fields).
 */
/** The theme makes .ag-cell a flex row, so text-align alone never moves a number right. */
const POS_NUM_CELL = { fontVariantNumeric: 'tabular-nums', justifyContent: 'flex-end' };

/** Right-aligned two-line grid cell; both arguments are HTML built from numbers. */
function posStack(top: string, bottom: string): string {
  return (
    `<div style="display:flex;flex-direction:column;justify-content:center;align-items:flex-end;` +
    `height:100%;width:100%;min-width:0;line-height:1.3;font-variant-numeric:tabular-nums;white-space:nowrap">` +
    `<span>${top}</span><span style="font-size:11px;color:var(--text-tertiary)">${bottom}</span></div>`
  );
}

function pnlPct(p: PositionDto | null | undefined): number | null {
  if (!p || p.currentPrice === null || p.averageEntryPrice === 0) return null;
  // Return on notional, direction-aware. Mathematically equals
  // unrealizedPnL / notional, but derived from the price move so it needs no
  // contract size or FX conversion (both cancel) — staying correct for JPY and
  // cross pairs where the raw P&L isn't in the account currency.
  const move =
    p.direction === 'Long'
      ? p.currentPrice - p.averageEntryPrice
      : p.averageEntryPrice - p.currentPrice;
  return (move / p.averageEntryPrice) * 100;
}

/**
 * R-multiple for an open position: (currentPrice − entry) / (entry − stopLoss),
 * direction-aware. Null when SL is not set or risk is zero.
 */
/**
 * The stop that defines 1R: the one the position OPENED with. The engine sends
 * `initialStopLoss` (not yet in the shared PositionDto type — see G1 shared
 * needs); `stopLoss` is where the stop sits NOW, after trailing, breakeven and
 * spread bumps, and measuring R against it made position 6547 (53-pip win,
 * 28.8-pip initial risk = +1.84R) read +66.19R off a stop 0.8 pips from entry.
 */
function riskStop(p: PositionDto): number | null {
  const initial = (p as PositionDto & { initialStopLoss?: number | null }).initialStopLoss;
  return initial ?? p.stopLoss;
}

function rMultiple(p: PositionDto | null | undefined): number | null {
  const stop = p ? riskStop(p) : null;
  if (!p || stop === null || p.currentPrice === null) return null;
  const risk = Math.abs(p.averageEntryPrice - stop);
  if (risk === 0) return null;
  const moveDir =
    p.direction === 'Long'
      ? p.currentPrice - p.averageEntryPrice
      : p.averageEntryPrice - p.currentPrice;
  return moveDir / risk;
}

/**
 * R-multiple for a closed position — the dimensionless price ratio
 * (exit − entry) / (entry − SL), direction-aware. For a closed position the
 * exit price lives on <c>currentPrice</c> (the last observed = close price;
 * see the Exit column + exitPrice mapping). Identical in shape to the open
 * <see cref="rMultiple"/>; kept as a named function for call-site clarity.
 *
 * The previous version divided realizedPnL (account currency) by
 * |entry − SL| × lots (price-units × lots) — mismatched units that produced
 * absurd values (e.g. +101,867R) and null-ed out any row whose lots read 0.
 * A true dollar-based R would need each symbol's contract/pip VALUE (not just
 * pip SIZE), which the UI can't reliably resolve; the price ratio is the
 * standard, unit-safe R and matches the live geometry the engine trades.
 */
function rMultipleClosed(p: PositionDto | null | undefined): number | null {
  const stop = p ? riskStop(p) : null;
  if (!p || stop === null || p.currentPrice === null) return null;
  const risk = Math.abs(p.averageEntryPrice - stop);
  if (risk === 0) return null;
  const move =
    p.direction === 'Long'
      ? p.currentPrice - p.averageEntryPrice
      : p.averageEntryPrice - p.currentPrice;
  return move / risk;
}

/**
 * Distance from the current price to the stop-loss in pips. Direction-aware:
 * positive = price has room to fall toward SL (long) or rise toward SL (short).
 * Negative would mean price has already crossed the SL — usually impossible
 * because the broker would have closed the position, but we surface it
 * honestly rather than absoluting it away.
 */
function pipsToSl(p: PositionDto | null | undefined): number | null {
  if (!p || p.stopLoss === null || p.currentPrice === null) return null;
  const pip = pipSizeFor(p.symbol);
  if (pip === 0) return null;
  const delta = p.direction === 'Long' ? p.currentPrice - p.stopLoss : p.stopLoss - p.currentPrice;
  return delta / pip;
}

function pipsToTp(p: PositionDto | null | undefined): number | null {
  if (!p || p.takeProfit === null || p.currentPrice === null) return null;
  const pip = pipSizeFor(p.symbol);
  if (pip === 0) return null;
  const delta =
    p.direction === 'Long' ? p.takeProfit - p.currentPrice : p.currentPrice - p.takeProfit;
  return delta / pip;
}

function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function formatHoldMs(ms: number): string {
  if (ms <= 0) return '—';
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  if (ms < 86_400_000) return `${(ms / 3_600_000).toFixed(1)}h`;
  return `${(ms / 86_400_000).toFixed(1)}d`;
}
