import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  OnInit,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators, FormsModule } from '@angular/forms';
import { catchError, map, Observable, of } from 'rxjs';
import type { ColDef } from 'ag-grid-community';
import type { EChartsOption } from 'echarts';

import { RiskProfilesService } from '@core/services/risk-profiles.service';
import { StrategiesService } from '@core/services/strategies.service';
import { PositionsService, OPEN_POSITION_STATUSES } from '@core/services/positions.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import {
  ConfigService,
  isQueuedForCoolingOff,
  type ConfigUpsertResponse,
} from '@core/services/config.service';
import { NotificationService } from '@core/notifications/notification.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import type {
  CreateRiskProfileRequest,
  EngineConfigDto,
  PagedData,
  PagerRequest,
  PositionDto,
  RiskProfileDto,
  StrategyDto,
  TradingAccountDto,
  UpdateRiskProfileRequest,
  UpsertConfigRequest,
} from '@core/api/api.types';

import { DataTableComponent } from '@shared/components/data-table/data-table.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TabsComponent, TabItem } from '@shared/components/ui/tabs/tabs.component';
import { MetricCardComponent } from '@shared/components/metric-card/metric-card.component';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import {
  FormFieldComponent,
  FormFieldControlDirective,
} from '@shared/components/form-field/form-field.component';
import { MfaHintComponent } from '@features/iam/shared/mfa-hint.component';
import { ConfigHistoryCardComponent } from '@features/strategies/components/config-history-card/config-history-card.component';
import { pagedOrThrow } from '@core/api/load-error';
import {
  LIMIT_LABEL,
  NO_LIMIT_PCT,
  PERCENT_LIMIT_FIELDS,
  type PercentLimitField,
  describeLimitPct,
  fieldIsNoLimit,
  invalidProfiles,
  isNoLimitPct,
  limitProblems,
  limitValueToSend,
  percentLimitError,
} from '../../risk-profile-limits';

@Component({
  selector: 'app-risk-profiles-page',
  standalone: true,
  imports: [
    ConfigHistoryCardComponent,
    DataTableComponent,
    PageHeaderComponent,
    ConfirmDialogComponent,
    TabsComponent,
    ReactiveFormsModule,
    FormsModule,
    FormFieldComponent,
    FormFieldControlDirective,
    MetricCardComponent,
    ChartCardComponent,
    DecimalPipe,
    MfaHintComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-page-header title="Risk Profiles" subtitle="Per-strategy sizing and drawdown limits">
        <button type="button" class="btn btn-primary" (click)="openCreate()">New Profile</button>
      </app-page-header>

      <ui-tabs [tabs]="tabs" [(activeTab)]="activeTab">
        @if (activeTab() === 'profiles') {
          @if (editing()) {
            <form class="panel" [formGroup]="form" (ngSubmit)="submit()">
              <div class="panel-head">
                <h3>
                  {{ editing()?.id ? 'Edit Risk Profile #' + editing()!.id : 'New Risk Profile' }}
                </h3>
                <button type="button" class="close" (click)="cancel()" aria-label="Close">
                  &times;
                </button>
              </div>
              @if (editingProblems().length > 0) {
                <div class="rp-invalid-banner" role="alert" data-testid="rp-edit-problems">
                  <strong>The engine refuses every account on this profile.</strong>
                  Tier 2 rejects its signals as "Invalid account risk limits" until these are fixed:
                  <ul>
                    @for (p of editingProblems(); track p) {
                      <li class="mono">{{ p }}</li>
                    }
                  </ul>
                </div>
              }
              <div class="panel-body">
                <app-form-field label="Name" [required]="true" [control]="form.controls.name">
                  <input
                    appFormFieldControl
                    formControlName="name"
                    placeholder="e.g. Conservative"
                  />
                </app-form-field>
                <app-form-field
                  label="Max Lot / Trade"
                  [required]="true"
                  [control]="form.controls.maxLotSizePerTrade"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxLotSizePerTrade"
                    type="number"
                    step="0.01"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max Open Positions"
                  [required]="true"
                  [control]="form.controls.maxOpenPositions"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxOpenPositions"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max Daily Trades"
                  [required]="true"
                  [control]="form.controls.maxDailyTrades"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxDailyTrades"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Daily Drawdown %"
                  [required]="true"
                  hint="100 or more = no limit"
                  [control]="form.controls.maxDailyDrawdownPct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxDailyDrawdownPct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                  <label class="rp-nolimit-toggle">
                    <input
                      type="checkbox"
                      formControlName="maxDailyDrawdownNoLimit"
                      [attr.data-testid]="'nolimit-maxDailyDrawdownPct'"
                    />
                    No limit
                  </label>
                </app-form-field>
                <app-form-field
                  label="Total Drawdown %"
                  [required]="true"
                  hint="100 or more = no limit"
                  [control]="form.controls.maxTotalDrawdownPct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxTotalDrawdownPct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                  <label class="rp-nolimit-toggle">
                    <input
                      type="checkbox"
                      formControlName="maxTotalDrawdownNoLimit"
                      [attr.data-testid]="'nolimit-maxTotalDrawdownPct'"
                    />
                    No limit
                  </label>
                </app-form-field>
                <app-form-field
                  label="Risk / Trade %"
                  [required]="true"
                  hint="100 or more = no limit"
                  [control]="form.controls.maxRiskPerTradePct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxRiskPerTradePct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                  <label class="rp-nolimit-toggle">
                    <input
                      type="checkbox"
                      formControlName="maxRiskPerTradeNoLimit"
                      [attr.data-testid]="'nolimit-maxRiskPerTradePct'"
                    />
                    No limit
                  </label>
                </app-form-field>
                <app-form-field
                  label="Max Symbol Exposure %"
                  [required]="true"
                  [control]="form.controls.maxSymbolExposurePct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxSymbolExposurePct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <!--
                  Recovery ENTRY/EXIT thresholds are deliberately absent. They are not a
                  per-profile concern: recovery mode is computed fleet-wide from
                  RiskCheckerOptions.ReducedDrawdownPct (10%) / HaltedDrawdownPct (20%),
                  and the same predicate governs exit, so no separate exit threshold
                  exists. The per-profile columns that used to render here were read by
                  no decision path — editing them changed nothing.
                -->
                <app-form-field
                  label="Recovery Lot Multiplier"
                  [required]="true"
                  [control]="form.controls.recoveryLotSizeMultiplier"
                >
                  <input
                    appFormFieldControl
                    formControlName="recoveryLotSizeMultiplier"
                    type="number"
                    step="0.05"
                    min="0"
                  />
                </app-form-field>
                <div class="field checkbox">
                  <label>
                    <input formControlName="isDefault" type="checkbox" />
                    <span>Set as default profile</span>
                  </label>
                </div>

                <div class="section-divider">Signal protection</div>
                <div class="field checkbox">
                  <label>
                    <input formControlName="requireStopLoss" type="checkbox" />
                    <span>Require stop-loss on every signal</span>
                  </label>
                </div>
                <div class="field checkbox">
                  <label>
                    <input formControlName="requireTakeProfit" type="checkbox" />
                    <span>Require take-profit on every signal</span>
                  </label>
                </div>
                <app-form-field
                  label="Min SL distance (pips)"
                  hint="0 disables. Stops tighter than this are likely eaten by spread/slippage."
                  [control]="form.controls.minStopLossDistancePips"
                >
                  <input
                    appFormFieldControl
                    formControlName="minStopLossDistancePips"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Min TP distance (pips)"
                  hint="0 disables. Targets closer than this are eaten by spread/commission."
                  [control]="form.controls.minTakeProfitDistancePips"
                >
                  <input
                    appFormFieldControl
                    formControlName="minTakeProfitDistancePips"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Min risk-reward ratio"
                  hint="0 disables. Calculated as |TP-Entry| / |SL-Entry| when both are set."
                  [control]="form.controls.minRiskRewardRatio"
                >
                  <input
                    appFormFieldControl
                    formControlName="minRiskRewardRatio"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>

                <div class="section-divider">Tier-2 exposure &amp; position limits</div>
                <app-form-field
                  label="Max total exposure %"
                  hint="0 = no limit. Aggregate open exposure across all symbols."
                  [control]="form.controls.maxTotalExposurePct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxTotalExposurePct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max absolute risk / trade"
                  hint="0 = no limit. Hard currency cap on per-trade risk."
                  [control]="form.controls.maxAbsoluteRiskPerTrade"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxAbsoluteRiskPerTrade"
                    type="number"
                    step="0.01"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max positions / symbol"
                  hint="0 = no limit. Caps concurrent positions on a single symbol."
                  [control]="form.controls.maxPositionsPerSymbol"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxPositionsPerSymbol"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max correlated positions"
                  hint="0 = no limit. Caps positions on correlated instruments."
                  [control]="form.controls.maxCorrelatedPositions"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxCorrelatedPositions"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max consecutive losses"
                  hint="0 = no limit. Pauses trading after this many losses in a row."
                  [control]="form.controls.maxConsecutiveLosses"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxConsecutiveLosses"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Weekend-gap risk multiplier"
                  hint="0 = no adjustment. Scales sizing to hedge weekend gap risk."
                  [control]="form.controls.weekendGapRiskMultiplier"
                >
                  <input
                    appFormFieldControl
                    formControlName="weekendGapRiskMultiplier"
                    type="number"
                    step="0.05"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Min equity floor"
                  hint="0 = no floor. Halts new entries when equity drops below this."
                  [control]="form.controls.minEquityFloor"
                >
                  <input
                    appFormFieldControl
                    formControlName="minEquityFloor"
                    type="number"
                    step="0.01"
                    min="0"
                  />
                </app-form-field>

                <div class="section-divider">Per-account Tier-2 gates (was global)</div>
                <app-form-field
                  label="Max same-direction currency legs"
                  hint="Max same-direction currency legs (0 = no cap)"
                  [control]="form.controls.maxSameDirectionCurrencyLegs"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxSameDirectionCurrencyLegs"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Correlation threshold"
                  hint="Correlation coefficient [0..1] for grouping (default 0.75)"
                  [control]="form.controls.correlationThreshold"
                >
                  <input
                    appFormFieldControl
                    formControlName="correlationThreshold"
                    type="number"
                    step="0.01"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Min margin level %"
                  hint="Min margin level % to allow new orders (0 = no gate)"
                  [control]="form.controls.minMarginLevelPct"
                >
                  <input
                    appFormFieldControl
                    formControlName="minMarginLevelPct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Stop-out buffer multiplier"
                  hint="Broker stop-out buffer × (default 2.0)"
                  [control]="form.controls.stopOutBufferMultiplier"
                >
                  <input
                    appFormFieldControl
                    formControlName="stopOutBufferMultiplier"
                    type="number"
                    step="0.05"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max spread (pips)"
                  hint="Max spread in pips (0 = no cap)"
                  [control]="form.controls.maxSpreadPips"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxSpreadPips"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Consecutive-loss cooldown (min)"
                  hint="Cooldown after consecutive losses, min (0 = off)"
                  [control]="form.controls.consecutiveLossCooldownMinutes"
                >
                  <input
                    appFormFieldControl
                    formControlName="consecutiveLossCooldownMinutes"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Weekend-gap window (hours)"
                  hint="Weekend/holiday gap window, hours (default 4)"
                  [control]="form.controls.weekendGapWindowHours"
                >
                  <input
                    appFormFieldControl
                    formControlName="weekendGapWindowHours"
                    type="number"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Slippage buffer multiplier"
                  hint="Slippage buffer × for risk sizing (default 1.02)"
                  [control]="form.controls.slippageBufferMultiplier"
                >
                  <input
                    appFormFieldControl
                    formControlName="slippageBufferMultiplier"
                    type="number"
                    step="0.01"
                    min="0"
                  />
                </app-form-field>
                <app-form-field
                  label="Max portfolio VaR95 %"
                  hint="Max portfolio VaR95 as % of equity (higher = looser; e.g. 5)"
                  [control]="form.controls.maxVaR95Pct"
                >
                  <input
                    appFormFieldControl
                    formControlName="maxVaR95Pct"
                    type="number"
                    step="0.1"
                    min="0"
                  />
                </app-form-field>

                <div class="section-divider">Governance</div>
                <app-form-field
                  label="Reason (required to loosen a risk-sensitive field)"
                  hint="Lowering Min risk-reward ratio or raising Max lot size / Max risk-per-trade are governed changes. Supply a reason and they apply immediately as a break-glass (audit-flagged). Tightening or unchanged values need no reason."
                  [control]="form.controls.reason"
                >
                  <textarea
                    appFormFieldControl
                    formControlName="reason"
                    rows="2"
                    placeholder="e.g. Unrestricted demo profile — disabling the R:R floor for account 22 testing."
                  ></textarea>
                </app-form-field>
                <!-- Loosening is risk.loosen, a step-up key (catalog v2): offer the second factor
                     before the save rather than after a refusal. -->
                <app-mfa-hint [permission]="P.RiskLoosen" />

                <div class="actions">
                  @if (editing()?.id) {
                    <button
                      type="button"
                      class="btn btn-destructive"
                      (click)="showDeleteDialog.set(true)"
                      [disabled]="busy()"
                    >
                      Delete
                    </button>
                  }
                  <button
                    type="button"
                    class="btn btn-secondary"
                    (click)="cancel()"
                    [disabled]="busy()"
                  >
                    Cancel
                  </button>
                  <button type="submit" class="btn btn-primary" [disabled]="busy() || form.invalid">
                    @if (busy()) {
                      <span class="spin"></span>
                    } @else {
                      Save
                    }
                  </button>
                </div>
              </div>
            </form>
          }

          <!-- 8-tile KPI strip (4 × 2) — fleet-wide risk roll-ups. Labels stay short; the
               qualifier ("bounded profiles only", "of N") rides in the caption. -->
          <div class="rp-kpis">
            <app-metric-card
              label="Profiles"
              [value]="rpStats().total"
              format="number"
              dotColor="#0071E3"
              [caption]="
                rpStats().unlimited > 0
                  ? rpStats().unlimited + ' with unlimited limits'
                  : 'all limits bounded'
              "
            />
            <app-metric-card
              label="Tightest total DD"
              [value]="rpStats().minTotalDD"
              format="percent"
              dotColor="#34C759"
              caption="strictest lifetime cap"
            />
            <app-metric-card
              label="Loosest total DD"
              [value]="rpStats().maxTotalDD"
              format="percent"
              dotColor="#FF3B30"
              [caption]="
                rpStats().unlimited > 0
                  ? 'bounded only · ' + rpStats().unlimited + ' unlimited'
                  : 'widest lifetime cap'
              "
            />
            <app-metric-card
              label="Avg risk / trade"
              [value]="rpStats().avgRiskPerTrade"
              format="percent"
              dotColor="#FF9500"
              caption="bounded profiles"
            />
            <app-metric-card
              label="Avg max positions"
              [value]="rpStats().avgMaxPositions"
              format="number"
              dotColor="#AF52DE"
              caption="bounded profiles"
            />
            <app-metric-card
              label="SL required"
              [value]="rpStats().requireSL"
              format="number"
              [dotColor]="rpStats().requireSL === rpStats().total ? '#34C759' : '#FF9500'"
              [caption]="'of ' + rpStats().total + ' profiles'"
            />
            <app-metric-card
              label="TP required"
              [value]="rpStats().requireTP"
              format="number"
              [dotColor]="rpStats().requireTP === rpStats().total ? '#34C759' : '#FF9500'"
              [caption]="'of ' + rpStats().total + ' profiles'"
            />
            <app-metric-card
              label="Min R:R set"
              [value]="rpStats().withMinRR"
              format="number"
              dotColor="#5AC8FA"
              [caption]="'of ' + rpStats().total + ' profiles'"
            />
          </div>

          <!-- Comparison charts -->
          <div class="rp-charts">
            <app-chart-card
              title="Drawdown limits by profile"
              [subtitle]="
                'Daily vs total cap' +
                (rpStats().unlimited > 0 ? ' · ' + rpStats().unlimited + ' unlimited omitted' : '')
              "
              [options]="drawdownChartOptions()"
              height="280px"
            />
            <app-chart-card
              title="Sizing limits by profile"
              subtitle="One panel per limit, each on its own scale · grey = unlimited"
              [options]="sizingChartOptions()"
              height="280px"
            />
          </div>

          <!-- Protection guards — the signal-validation flags per profile. The sizing and
               drawdown figures live in the table below; each figure is shown once. -->
          @if (profilesSample().length > 0) {
            <section class="rp-matrix">
              <header class="rp-matrix-head">
                <h3>Protection guards</h3>
                <span class="muted">Checks a signal must pass under each profile</span>
              </header>
              <div class="rp-matrix-scroll">
                <table class="rp-matrix-table rp-guards">
                  <thead>
                    <tr>
                      <th>Profile</th>
                      <th class="center">Stop loss</th>
                      <th class="center">Take profit</th>
                      <th class="num" title="Minimum stop-loss distance">Min SL</th>
                      <th class="num" title="Minimum take-profit distance">Min TP</th>
                      <th class="num">Min R:R</th>
                      <th
                        class="num"
                        title="Lot-size multiplier applied while recovering from drawdown"
                      >
                        Recovery lots
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of profilesSample(); track p.id) {
                      <tr>
                        <td>
                          <span class="rp-name" [title]="p.name ?? ''">{{ p.name }}</span>
                          @if (p.isDefault) {
                            <span class="rp-pill default">Default</span>
                          }
                        </td>
                        <td class="center">
                          <span class="rp-pill" [class.on]="p.requireStopLoss">
                            {{ p.requireStopLoss ? '✓ Required' : 'Optional' }}
                          </span>
                        </td>
                        <td class="center">
                          <span class="rp-pill" [class.on]="p.requireTakeProfit">
                            {{ p.requireTakeProfit ? '✓ Required' : 'Optional' }}
                          </span>
                        </td>
                        <td class="num" [class.dim]="p.minStopLossDistancePips <= 0">
                          {{
                            p.minStopLossDistancePips > 0
                              ? p.minStopLossDistancePips + ' pips'
                              : '—'
                          }}
                        </td>
                        <td class="num" [class.dim]="p.minTakeProfitDistancePips <= 0">
                          {{
                            p.minTakeProfitDistancePips > 0
                              ? p.minTakeProfitDistancePips + ' pips'
                              : '—'
                          }}
                        </td>
                        <td class="num" [class.dim]="p.minRiskRewardRatio <= 0">
                          {{ p.minRiskRewardRatio > 0 ? p.minRiskRewardRatio.toFixed(2) : '—' }}
                        </td>
                        <td class="num">{{ p.recoveryLotSizeMultiplier.toFixed(2) }}×</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }

          @if (invalid().length > 0) {
            <div class="rp-invalid-banner" role="alert" data-testid="rp-invalid-banner">
              <strong
                >{{ invalid().length }} risk profile{{
                  invalid().length === 1 ? ' is' : 's are'
                }}
                invalid.</strong
              >
              Tier 2 refuses every signal to the accounts on
              {{ invalid().length === 1 ? 'it' : 'them' }}, and the engine raises the
              <span class="mono">risk-profile-invalid</span> alert (High) until fixed. A percentage
              limit of 100 or more means no limit; zero or less is invalid.
              <ul>
                @for (p of invalid(); track p.id) {
                  <li>
                    <strong>{{ p.name }}</strong> (#{{ p.id }}):
                    <span class="mono">{{ p.problems.join('; ') }}</span>
                  </li>
                }
              </ul>
            </div>
          }

          <header class="rp-section-head">
            <h3>Sizing &amp; drawdown limits</h3>
            <span class="muted">Click a profile to edit it</span>
          </header>
          <app-data-table
            #table
            [columnDefs]="columns"
            [fetchData]="fetchData"
            (rowClick)="openEdit($event)"
          />
        }

        @if (activeTab() === 'monitor') {
          <!-- 8-card portfolio-risk KPI strip -->
          <div class="rp-kpis">
            <app-metric-card
              label="Profiles in use"
              [value]="monitorKpis().profilesInUse"
              format="number"
              dotColor="#0071E3"
            />
            <app-metric-card
              label="Profiles unused"
              [value]="monitorKpis().profilesUnused"
              format="number"
              dotColor="#8E8E93"
            />
            <app-metric-card
              label="Active accounts on a profile"
              [value]="monitorKpis().accountsBound"
              format="number"
              [dotColor]="monitorKpis().accountsUnbound > 0 ? '#FF9500' : '#34C759'"
            />
            <app-metric-card
              label="Strategies with own profile"
              [value]="monitorKpis().strategiesBound"
              format="number"
              dotColor="#8E8E93"
            />
            <app-metric-card
              label="Open positions"
              [value]="monitorKpis().openPositions"
              format="number"
              dotColor="#5AC8FA"
            />
            <app-metric-card
              label="Long positions"
              [value]="monitorKpis().longPositions"
              format="number"
              dotColor="#34C759"
            />
            <app-metric-card
              label="Short positions"
              [value]="monitorKpis().shortPositions"
              format="number"
              dotColor="#FF3B30"
            />
            <app-metric-card
              label="Unrealized P&L"
              [value]="monitorKpis().totalUnrealized"
              format="currency"
              [colorByValue]="true"
              dotColor="#30D158"
            />
          </div>

          <!-- 2-col chart row: positions by symbol + profile binding donut -->
          <div class="rp-charts">
            <app-chart-card
              title="Open positions by symbol"
              [subtitle]="
                monitorPositions().length === 0
                  ? 'No open positions across the fleet right now'
                  : 'Total open lots aggregated per symbol — concentration risk view'
              "
              [options]="positionsBySymbolOptions()"
              height="280px"
            />
            <app-chart-card
              title="Account → profile binding"
              subtitle="Which profile governs each active account — the profile every trade on it is sized and checked against"
              [options]="profileBindingDonutOptions()"
              height="280px"
            />
          </div>

          <!-- Per-profile utilization board -->
          <section class="rp-matrix">
            <header class="rp-matrix-head">
              <h3>Profile utilization</h3>
              <span class="muted">
                Active accounts and strategies per profile · "Used" = governs at least one active
                account or strategy
              </span>
            </header>
            @if (profileUtilization().length > 0) {
              <table class="rp-matrix-table">
                <thead>
                  <tr>
                    <th>Profile</th>
                    <th class="num">Accounts</th>
                    <th class="num">Strategies</th>
                    <th class="num">Active</th>
                    <th class="num">Open positions*</th>
                    <th class="num">Risk/trade</th>
                    <th class="num">Daily DD cap</th>
                    <th class="num">Total DD cap</th>
                    <th>Usage</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of profileUtilization(); track row.id) {
                    <tr>
                      <td class="mono">
                        {{ row.name }}
                        @if (row.isDefault) {
                          <span class="rp-pill default" style="margin-left:6px">Default</span>
                        }
                      </td>
                      <td class="num mono" [title]="row.accountIds">{{ row.accounts }}</td>
                      <td class="num mono">{{ row.strategies }}</td>
                      <td class="num mono">{{ row.activeStrategies }}</td>
                      <td class="num mono">{{ row.openPositions }}</td>
                      <td class="num mono">
                        @if (noLimit(row.maxRiskPerTradePct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxRiskPerTradePct) }}
                        }
                      </td>
                      <td class="num mono">
                        @if (noLimit(row.maxDailyDrawdownPct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxDailyDrawdownPct) }}
                        }
                      </td>
                      <td class="num mono">
                        @if (noLimit(row.maxTotalDrawdownPct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxTotalDrawdownPct) }}
                        }
                      </td>
                      <td>
                        <span class="rp-pill" [class.on]="row.used">
                          {{ row.used ? 'Used' : 'Unused' }}
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
              <p class="footnote">
                * Open-position counts are fleet-wide because positions don't carry a strategy
                attribution in the API yet — when that lands, this column resolves to per-profile
                exposure.
              </p>
            } @else {
              <p class="muted" style="padding: var(--space-4)">Loading risk profiles…</p>
            }
          </section>

          <!-- Strategy ↔ profile assignment table. Orphans (no profile) are
               identical rows — three amber pills each — so they collapse into
               one summary line with an expander instead of 50 repeats. -->
          <section class="rp-matrix">
            <header class="rp-matrix-head">
              <h3>Strategy assignment</h3>
              <span class="muted">
                {{ boundAssignmentRows().length }} with their own profile ·
                {{ orphanAssignmentRows().length }} inheriting · precedence account → strategy →
                default
              </span>
            </header>
            @if (assignmentRows().length > 0) {
              <table class="rp-matrix-table">
                <thead>
                  <tr>
                    <th>Strategy</th>
                    <th>Symbol</th>
                    <th>Status</th>
                    <th>Risk profile</th>
                    <th class="num">Risk/trade</th>
                    <th class="num">Max pos</th>
                    <th class="num">Daily DD</th>
                    <th class="num">Total DD</th>
                    <th>Health</th>
                  </tr>
                </thead>
                <tbody>
                  @if (orphanAssignmentRows().length > 0) {
                    <tr class="rp-orphan-summary">
                      <td colspan="3">
                        <button
                          type="button"
                          class="rp-expander"
                          (click)="showOrphans.set(!showOrphans())"
                          [attr.aria-expanded]="showOrphans()"
                        >
                          {{ showOrphans() ? '▾' : '▸' }}
                          {{ orphanAssignmentRows().length }} strateg{{
                            orphanAssignmentRows().length === 1 ? 'y' : 'ies'
                          }}
                          without their own profile
                        </button>
                        <span class="muted">{{ orphanStatusSummary() }}</span>
                      </td>
                      <!-- Not "Orphan · Unguarded": a strategy without a profile trades under
                           the account's profile (or the default) — precedence account →
                           strategy → default — so it is never unguarded. -->
                      <td colspan="5" class="muted">
                        Inherit the trading account's profile ({{ inheritedProfileSummary() }})
                      </td>
                      <td><span class="rp-pill">Inherits</span></td>
                    </tr>
                    @if (showOrphans()) {
                      @for (row of orphanAssignmentRows(); track row.strategyId) {
                        <tr class="rp-orphan-row">
                          <td class="mono">{{ row.strategyName }}</td>
                          <td class="mono">{{ row.symbol ?? '—' }}</td>
                          <td>
                            <span
                              class="rp-pill"
                              [class.on]="row.status === 'Active'"
                              [class.warn]="row.status === 'Paused'"
                            >
                              {{ row.status }}
                            </span>
                          </td>
                          <td colspan="6" class="muted">
                            No own profile — the trading account's profile applies
                          </td>
                        </tr>
                      }
                    }
                  }
                  @for (row of boundAssignmentRows(); track row.strategyId) {
                    <tr>
                      <td class="mono">{{ row.strategyName }}</td>
                      <td class="mono">{{ row.symbol ?? '—' }}</td>
                      <td>
                        <span
                          class="rp-pill"
                          [class.on]="row.status === 'Active'"
                          [class.warn]="row.status === 'Paused'"
                        >
                          {{ row.status }}
                        </span>
                      </td>
                      <td class="mono">{{ row.profileName }}</td>
                      <td class="num mono">
                        @if (noLimit(row.maxRiskPerTradePct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxRiskPerTradePct) }}
                        }
                      </td>
                      <td class="num mono">{{ fmtCount(row.maxOpenPositions) }}</td>
                      <td class="num mono">
                        @if (noLimit(row.maxDailyDrawdownPct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxDailyDrawdownPct) }}
                        }
                      </td>
                      <td class="num mono">
                        @if (noLimit(row.maxTotalDrawdownPct)) {
                          <span class="rp-pill nolimit">No limit</span>
                        } @else {
                          {{ fmtPct(row.maxTotalDrawdownPct) }}
                        }
                      </td>
                      <td>
                        <span class="rp-pill" [class.on]="row.guarded" [class.warn]="!row.guarded">
                          {{ row.guarded ? 'Guarded' : 'Unguarded' }}
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="muted" style="padding: var(--space-4)">Loading strategies…</p>
            }
          </section>

          <!-- Open positions feed — live exposure list -->
          <section class="rp-matrix">
            <header class="rp-matrix-head">
              <h3>Open positions</h3>
              <span class="muted"> Live exposure — sorted by absolute unrealized P&L </span>
            </header>
            @if (sortedOpenPositions().length > 0) {
              <table class="rp-matrix-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Direction</th>
                    <th class="num">Lots</th>
                    <th class="num">Entry</th>
                    <th class="num">Current</th>
                    <th class="num">Unrealized P&L</th>
                    <th class="num">SL</th>
                    <th class="num">TP</th>
                    <th>Opened</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of sortedOpenPositions(); track p.id) {
                    <tr>
                      <td class="mono">{{ p.symbol }}</td>
                      <td
                        class="mono"
                        [class.profit]="String(p.direction) === 'Long'"
                        [class.loss]="String(p.direction) === 'Short'"
                      >
                        {{ p.direction }}
                      </td>
                      <td class="num mono">{{ p.openLots | number: '1.2-2' }}</td>
                      <td class="num mono">{{ p.averageEntryPrice | number: '1.5-5' }}</td>
                      <td class="num mono">
                        {{ p.currentPrice !== null ? (p.currentPrice | number: '1.5-5') : '—' }}
                      </td>
                      <td
                        class="num mono"
                        [class.profit]="p.unrealizedPnL > 0"
                        [class.loss]="p.unrealizedPnL < 0"
                      >
                        {{ p.unrealizedPnL >= 0 ? '+' : '' }}{{ p.unrealizedPnL | number: '1.2-2' }}
                      </td>
                      <td class="num mono">
                        {{ p.stopLoss !== null ? (p.stopLoss | number: '1.5-5') : '—' }}
                      </td>
                      <td class="num mono">
                        {{ p.takeProfit !== null ? (p.takeProfit | number: '1.5-5') : '—' }}
                      </td>
                      <td class="mono">
                        {{ p.openedAt ? p.openedAt.slice(0, 16).replace('T', ' ') : '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="muted" style="padding: var(--space-4)">
                No open positions across the fleet right now.
              </p>
            }
          </section>
        }

        @if (activeTab() === 'global') {
          <section class="rp-matrix">
            <header class="rp-matrix-head gt2-head">
              <div>
                <h3>Global Tier-2 Options</h3>
                <span class="muted">
                  Fleet-wide RiskCheckerOptions — applied to every account. Changes that loosen risk
                  are governed: supply a reason; saves go through as break-glass (immediate), and
                  the engine may still queue them for cooling-off.
                </span>
              </div>
              <div class="gt2-actions">
                <button
                  type="button"
                  class="btn btn-secondary"
                  (click)="reloadGlobalOptions()"
                  [disabled]="globalLoading()"
                >
                  Reload
                </button>
                <button
                  type="button"
                  class="btn btn-primary"
                  (click)="saveAllGlobalDirty()"
                  [disabled]="globalBulkSaving() || globalDirtyCount() === 0"
                >
                  @if (globalBulkSaving()) {
                    <span class="spin"></span>
                  } @else {
                    Save all ({{ globalDirtyCount() }})
                  }
                </button>
              </div>
            </header>

            <p class="gt2-note">
              Currency-leg, margin, spread, correlation, cooldown, weekend-gap, slippage/stop-out
              buffers and portfolio VaR are now PER-ACCOUNT — edit them on each risk profile above.
            </p>

            <div class="gt2-reason">
              <label for="gt2Reason">Reason (governance)</label>
              <input
                id="gt2Reason"
                class="input"
                type="text"
                placeholder="Why is this change being made? (recorded for risk-loosening audit)"
                [ngModel]="globalReason()"
                (ngModelChange)="globalReason.set($event)"
              />
            </div>

            @if (globalLoading()) {
              <p class="muted" style="padding: var(--space-4)">Loading global options…</p>
            } @else if (globalError()) {
              <p class="gt2-error" style="padding: var(--space-4)">
                {{ globalError() }} ·
                <button type="button" class="link-btn" (click)="reloadGlobalOptions()">
                  Retry
                </button>
              </p>
            } @else if (globalRows().length === 0) {
              <p class="muted" style="padding: var(--space-4)">No options to show.</p>
            } @else {
              <table class="rp-matrix-table gt2-table">
                <thead>
                  <tr>
                    <th>Option</th>
                    <th>Key</th>
                    <th>Type</th>
                    <th class="num">Value</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of globalRows(); track row.key) {
                    <tr [class.dirty-row]="row.editValue !== row.value">
                      <td class="mono">
                        {{ row.label }}
                        @if (!row.exists) {
                          <span class="rp-pill" style="margin-left:6px">default</span>
                        }
                      </td>
                      <td class="mono muted">{{ row.key }}</td>
                      <td>
                        <span class="type-badge">{{ row.dataType }}</span>
                      </td>
                      <td class="num">
                        <input
                          class="input gt2-input"
                          type="number"
                          [step]="row.dataType === 'Int' ? '1' : 'any'"
                          [ngModel]="row.editValue"
                          (ngModelChange)="onGlobalEdit(row, $event)"
                        />
                      </td>
                      <td class="num">
                        <div class="gt2-row-actions">
                          @if (row.editValue !== row.value) {
                            <button
                              type="button"
                              class="link-btn"
                              (click)="resetGlobalRow(row)"
                              [disabled]="row.saving"
                            >
                              Reset
                            </button>
                          }
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            (click)="saveGlobalRow(row)"
                            [disabled]="row.saving || row.editValue === row.value"
                          >
                            @if (row.saving) {
                              <span class="spin"></span>
                            } @else {
                              Save
                            }
                          </button>
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </section>
          <!-- What each fleet-wide option does and how it has been changed. -->
          <section class="tier2-guide">
            <h3>What these options do</h3>
            <dl>
              @for (g of tier2Guide; track g.key) {
                <div>
                  <dt>{{ g.label }}</dt>
                  <dd>{{ g.help }}</dd>
                </div>
              }
            </dl>
          </section>
          <app-config-history-card
            prefix="RiskCheckerOptions:"
            title="Tier-2 option changes"
            emptyText="None of these options has been changed through the console — each holds its seeded or default value."
          />
        }
      </ui-tabs>

      <app-confirm-dialog
        [open]="showDeleteDialog()"
        title="Delete Risk Profile"
        [message]="
          'Delete ' +
          (editing()?.name ?? 'this profile') +
          '? Strategies using it will lose their risk binding.'
        "
        confirmLabel="Delete"
        confirmVariant="destructive"
        [loading]="busy()"
        (confirm)="onDelete()"
        (cancelled)="showDeleteDialog.set(false)"
      />
    </div>
  `,
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
      }
      .btn {
        height: 36px;
        padding: 0 var(--space-4);
        border-radius: var(--radius-full);
        border: none;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .btn-primary {
        background: var(--accent);
        color: white;
      }
      .btn-primary:hover:not(:disabled) {
        background: var(--accent-hover);
      }
      .btn-secondary {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .btn-destructive {
        background: var(--loss);
        color: white;
        margin-right: auto;
      }
      .btn-destructive:hover:not(:disabled) {
        opacity: 0.9;
      }
      .panel {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-4) var(--space-5);
        border-bottom: 1px solid var(--border);
      }
      .panel-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .close {
        background: transparent;
        border: none;
        font-size: 20px;
        color: var(--text-secondary);
        cursor: pointer;
        width: 32px;
        height: 32px;
        border-radius: var(--radius-full);
      }
      .close:hover {
        background: var(--bg-tertiary);
      }
      .panel-body {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
        gap: var(--space-4);
        padding: var(--space-5);
      }
      .field {
        display: flex;
        flex-direction: column;
      }
      .field.checkbox {
        flex-direction: row;
        align-items: center;
        justify-content: flex-start;
      }
      .section-divider {
        margin-top: var(--space-3);
        padding-top: var(--space-3);
        border-top: 1px solid var(--border);
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .field.checkbox label {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        color: var(--text-primary);
        font-size: var(--text-sm);
      }
      .field label {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        margin-bottom: var(--space-1);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: var(--font-medium);
      }
      .input {
        height: 36px;
        padding: 0 var(--space-3);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        outline: none;
      }
      .input:focus {
        border-color: var(--accent);
      }
      .actions {
        grid-column: 1 / -1;
        display: flex;
        gap: var(--space-2);
        justify-content: flex-end;
        padding-top: var(--space-3);
        border-top: 1px solid var(--border);
        margin-top: var(--space-2);
      }
      .spin {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.3);
        border-top-color: white;
        border-radius: 50%;
        animation: spin 0.6s linear infinite;
      }

      /* Risk-profiles density additions */
      /* auto-fit wraps the tile row instead of squeezing eight tiles past the
         viewport; align-items:start keeps short tiles from stretching. */
      .rp-kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-3);
        margin-bottom: var(--space-4);
      }
      @media (max-width: 900px) {
        .rp-kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .rp-orphan-summary td {
        background: rgba(255, 149, 0, 0.06);
      }
      .rp-orphan-row td {
        color: var(--text-secondary);
      }
      .rp-expander {
        background: transparent;
        border: 0;
        padding: 0;
        margin-right: var(--space-2);
        font: inherit;
        font-weight: var(--font-semibold);
        color: var(--text-primary);
        cursor: pointer;
      }

      .rp-charts {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr);
        gap: var(--space-3);
        margin-bottom: var(--space-4);
      }
      @media (max-width: 1100px) {
        .rp-charts {
          grid-template-columns: 1fr;
        }
      }

      .rp-matrix {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
        margin-bottom: var(--space-4);
        box-shadow: var(--shadow-sm);
      }
      .rp-matrix-scroll {
        overflow-x: auto;
      }
      .rp-section-head {
        display: flex;
        align-items: baseline;
        gap: var(--space-3);
        margin: 0 0 var(--space-2);
      }
      .rp-section-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .rp-name {
        display: inline-block;
        max-width: 340px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        vertical-align: middle;
        font-weight: var(--font-semibold);
        margin-right: var(--space-2);
      }
      /* Form panel inside the tab — keep its own breathing room. */
      .panel {
        margin-bottom: var(--space-4);
      }
      .rp-matrix-head {
        display: flex;
        align-items: baseline;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .rp-matrix-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .rp-matrix-head .muted {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
      }
      .rp-matrix-table {
        width: 100%;
        border-collapse: collapse;
      }
      .rp-matrix-table th,
      .rp-matrix-table td {
        padding: 9px var(--space-3);
        text-align: left;
        border-bottom: 1px solid var(--border);
        font-size: var(--text-xs);
      }
      .rp-matrix-table.rp-guards th {
        white-space: nowrap;
      }
      .rp-matrix-table.rp-guards td {
        font-size: var(--text-sm);
        white-space: nowrap;
      }
      .rp-matrix-table th:first-child,
      .rp-matrix-table td:first-child {
        padding-left: var(--space-4);
      }
      .rp-matrix-table th:last-child,
      .rp-matrix-table td:last-child {
        padding-right: var(--space-4);
      }
      .rp-matrix-table tbody tr:hover td {
        background: var(--bg-primary);
      }
      .rp-matrix-table .center {
        text-align: center;
      }
      .rp-matrix-table td.dim {
        color: var(--text-tertiary);
      }
      .rp-matrix-table tbody tr:last-child td {
        border-bottom: none;
      }
      .rp-matrix-table th {
        background: var(--bg-primary);
        color: var(--text-tertiary);
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .rp-matrix-table th.num,
      .rp-matrix-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        width: 1%;
      }
      .rp-matrix-table .mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
      }
      .rp-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 1px 8px;
        min-width: 28px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-tertiary);
        font-size: 11px;
        line-height: 18px;
        vertical-align: middle;
        font-weight: var(--font-semibold);
      }
      .rp-pill.on {
        background: rgba(52, 199, 89, 0.14);
        color: var(--tone-green);
      }
      .rp-pill.warn {
        background: rgba(255, 149, 0, 0.14);
        color: var(--tone-amber);
      }
      .rp-pill.nolimit {
        background: rgba(142, 142, 147, 0.16);
        color: var(--text-secondary);
      }
      .rp-nolimit-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 4px;
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .rp-invalid-banner {
        margin: 0 0 var(--space-3);
        padding: var(--space-3) var(--space-4);
        border: 1px solid rgba(255, 59, 48, 0.35);
        background: rgba(255, 59, 48, 0.08);
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
      }
      .rp-invalid-banner ul {
        margin: 6px 0 0;
        padding-left: 18px;
      }
      .rp-pill.default {
        background: rgba(0, 113, 227, 0.12);
        color: var(--tone-blue);
      }
      .muted {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
      }
      .footnote {
        margin: var(--space-2) var(--space-4);
        font-size: 10.5px;
        color: var(--text-tertiary);
      }
      .rp-matrix-table .profit {
        color: var(--profit);
      }
      .rp-matrix-table .loss {
        color: var(--loss);
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      .tier2-guide {
        margin-top: var(--space-4);
        padding: var(--space-4) var(--space-5);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
      }
      .tier2-guide h3 {
        margin: 0 0 var(--space-2);
        font-size: var(--text-base);
      }
      .tier2-guide dl {
        margin: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
        gap: var(--space-3);
      }
      .tier2-guide dt {
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .tier2-guide dd {
        margin: 2px 0 0;
        font-size: var(--text-xs);
        color: var(--text-secondary);
        line-height: 1.45;
      }
      /* Global Tier-2 Options tab */
      .gt2-head {
        justify-content: space-between;
        align-items: flex-start;
      }
      .gt2-actions {
        display: flex;
        gap: var(--space-2);
        flex-shrink: 0;
      }
      .gt2-note {
        margin: 0;
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
        font-size: var(--text-xs);
        color: var(--text-secondary);
        background: rgba(0, 113, 227, 0.05);
      }
      .gt2-reason {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .gt2-reason label {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: var(--font-medium);
      }
      .gt2-table td {
        vertical-align: middle;
      }
      .gt2-input {
        height: 30px;
        width: 140px;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .gt2-row-actions {
        display: inline-flex;
        gap: var(--space-2);
        align-items: center;
        justify-content: flex-end;
      }
      .gt2-table tr.dirty-row td {
        background: rgba(255, 149, 0, 0.06);
      }
      .btn-sm {
        height: 28px;
        padding: 0 var(--space-3);
        font-size: var(--text-xs);
      }
      .link-btn {
        background: transparent;
        border: none;
        color: var(--accent);
        cursor: pointer;
        font-size: var(--text-xs);
        padding: 0;
      }
      .link-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .gt2-error {
        color: var(--loss);
        font-size: var(--text-sm);
      }
      .type-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: var(--radius-sm);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
    `,
  ],
})
export class RiskProfilesPageComponent implements OnInit {
  private readonly service = inject(RiskProfilesService);
  private readonly strategiesService = inject(StrategiesService);
  private readonly positionsService = inject(PositionsService);
  private readonly accountsService = inject(TradingAccountsService);
  private readonly configService = inject(ConfigService);
  private readonly notifications = inject(NotificationService);
  private readonly fb = inject(FormBuilder);

  protected readonly P = Permission;

  // Exposed for template `[class.profit]="String(...) === 'Long'"` checks.
  readonly String = String;

  constructor() {
    // Lazy-load monitor data the first time the user opens the Risk Monitor
    // tab. Refresh on every revisit is overkill — guarded by `monitorLoaded`.
    effect(() => {
      if (this.activeTab() === 'monitor') this.loadMonitorData();
    });
    // "No limit" toggles: the number input is disabled while checked and shows what is sent (100).
    const pairs: [
      PercentLimitField,
      'maxDailyDrawdownNoLimit' | 'maxTotalDrawdownNoLimit' | 'maxRiskPerTradeNoLimit',
    ][] = [
      ['maxDailyDrawdownPct', 'maxDailyDrawdownNoLimit'],
      ['maxTotalDrawdownPct', 'maxTotalDrawdownNoLimit'],
      ['maxRiskPerTradePct', 'maxRiskPerTradeNoLimit'],
    ];
    for (const [field, flag] of pairs) {
      this.form.controls[flag].valueChanges.subscribe((on) => this.applyNoLimit(field, on));
    }
    // Lazy-load the global Tier-2 option keys the first time the tab opens.
    effect(() => {
      if (this.activeTab() === 'global') this.loadGlobalOptions();
    });
  }

  @ViewChild('table') table?: DataTableComponent<RiskProfileDto>;

  readonly tabs: TabItem[] = [
    { label: 'Risk Profiles', value: 'profiles' },
    { label: 'Risk Monitor', value: 'monitor' },
    { label: 'Global Tier-2 Options', value: 'global' },
  ];
  readonly activeTab = signal('profiles');

  readonly editing = signal<RiskProfileDto | Partial<RiskProfileDto> | null>(null);
  readonly busy = signal(false);
  readonly showDeleteDialog = signal(false);

  // Analytics sample — separate from the paged data-table source so the KPI
  // strip + chart row stay stable as the user pages or filters the grid.
  readonly profilesSample = signal<RiskProfileDto[]>([]);

  /**
   * "Unrestricted" profiles carry sentinel limits (100000% drawdown, 1,000,000
   * positions). Those are "no limit", not a number, so they are rendered as
   * Unlimited and excluded from every average / min / max / chart, otherwise
   * the headline reads "Loosest total DD 100000%" and "Avg max positions 400,060".
   */
  isUnlimitedPct(v: number | null | undefined): boolean {
    return v != null && v >= 1000;
  }
  isUnlimitedCount(v: number | null | undefined): boolean {
    return v != null && v >= 100_000;
  }
  fmtPct(v: number | null | undefined, digits = 1): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return this.isUnlimitedPct(v) ? 'Unlimited' : `${v.toFixed(digits)}%`;
  }
  fmtCount(v: number | null | undefined): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return this.isUnlimitedCount(v) ? 'Unlimited' : new Intl.NumberFormat('en-US').format(v);
  }
  /**
   * Daily / total drawdown and risk per trade: 100 or more means "no limit" (engine RiskProfileLimits, 2026-12-16),
   * a lower threshold than the sentinel reading above.
   */
  noLimit(v: number | null | undefined): boolean {
    return isNoLimitPct(v);
  }
  fmtLimit(v: number | null | undefined): string {
    return describeLimitPct(v);
  }
  /** Profiles the engine reports unusable (`limitProblems`), for the banner over the grid. */
  readonly invalid = computed(() => invalidProfiles(this.profilesSample()));
  /** The engine's problems with the profile being edited (as stored, not as typed). */
  readonly editingProblems = computed(() => limitProblems(this.editing()));
  private avgOrNull(values: number[]): number | null {
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }

  rpStats = computed(() => {
    const rows = this.profilesSample();
    if (rows.length === 0) {
      return {
        total: 0,
        unlimited: 0,
        minTotalDD: null as number | null,
        maxTotalDD: null as number | null,
        avgRiskPerTrade: null as number | null,
        avgMaxPositions: null as number | null,
        requireSL: 0,
        requireTP: 0,
        withMinRR: 0,
      };
    }
    const totalDDs = rows.map((r) => r.maxTotalDrawdownPct).filter((v) => !this.noLimit(v));
    const risks = rows.map((r) => r.maxRiskPerTradePct).filter((v) => !this.noLimit(v));
    const positions = rows.map((r) => r.maxOpenPositions).filter((v) => !this.isUnlimitedCount(v));
    const avgRisk = this.avgOrNull(risks);
    const avgPos = this.avgOrNull(positions);
    return {
      total: rows.length,
      unlimited: rows.filter(
        (r) => this.noLimit(r.maxTotalDrawdownPct) || this.isUnlimitedCount(r.maxOpenPositions),
      ).length,
      minTotalDD: totalDDs.length > 0 ? +Math.min(...totalDDs).toFixed(2) : null,
      maxTotalDD: totalDDs.length > 0 ? +Math.max(...totalDDs).toFixed(2) : null,
      avgRiskPerTrade: avgRisk === null ? null : +avgRisk.toFixed(2),
      avgMaxPositions: avgPos === null ? null : +avgPos.toFixed(1),
      requireSL: rows.filter((r) => r.requireStopLoss).length,
      requireTP: rows.filter((r) => r.requireTakeProfit).length,
      withMinRR: rows.filter((r) => r.minRiskRewardRatio > 0).length,
    };
  });

  /**
   * Chart category label: the full name, de-duplicated with the id when two profiles share one.
   * The axis truncates it to its pixel width (with an ellipsis) instead of a fixed 18 characters.
   */
  private chartName(r: RiskProfileDto): string {
    const n = r.name ?? `#${r.id}`;
    const clash = this.profilesSample().filter((x) => (x.name ?? `#${x.id}`) === n).length > 1;
    return clash ? `${n} #${r.id}` : n;
  }

  /** Profiles with real (non-sentinel) limits — the only ones a bar chart can show. */
  readonly boundedProfiles = computed(() =>
    this.profilesSample().filter(
      (r) => !this.noLimit(r.maxTotalDrawdownPct) && !this.noLimit(r.maxDailyDrawdownPct),
    ),
  );

  drawdownChartOptions = computed<EChartsOption>(() => {
    const rows = this.boundedProfiles();
    if (rows.length === 0) return {};
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (v) => `${Number(v).toFixed(1)}%`,
      },
      legend: {
        top: 0,
        right: 0,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: 10, color: '#6E6E73' },
      },
      grid: { top: 30, right: 24, bottom: 24, left: 168 },
      xAxis: {
        type: 'value',
        // Headroom for the value labels; a fixed 0-100 axis squashed 3-20% caps into slivers.
        max: (v: { max: number }) => Math.ceil(v.max * 1.25),
        axisLabel: { fontSize: 10, color: '#6E6E73', formatter: '{value}%' },
        splitLine: { lineStyle: { color: 'rgba(127,127,127,0.12)' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => this.chartName(r)).reverse(),
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { fontSize: 11, color: '#6E6E73', width: 156, overflow: 'truncate' },
      },
      series: [
        {
          name: 'Daily DD',
          type: 'bar',
          data: rows.map((r) => +r.maxDailyDrawdownPct.toFixed(2)).reverse(),
          itemStyle: { color: '#34C759', borderRadius: [0, 4, 4, 0] },
          barWidth: 9,
          barGap: '20%',
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            color: '#6E6E73',
            formatter: '{c}%',
          },
        },
        {
          name: 'Total DD',
          type: 'bar',
          data: rows.map((r) => +r.maxTotalDrawdownPct.toFixed(2)).reverse(),
          itemStyle: { color: '#FF3B30', borderRadius: [0, 4, 4, 0] },
          barWidth: 9,
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            color: '#6E6E73',
            formatter: '{c}%',
          },
        },
      ],
    };
  });

  /**
   * Small multiples: one horizontal-bar panel per sizing limit, each on its own scale, sharing the
   * profile axis. The old single chart put % bars and lot / position lines on two y-axes under
   * diagonal truncated names. Sentinel ("unlimited") values draw as a full-width grey bar labelled
   * "Unlimited" so one 1,000,000-position profile cannot flatten every real value to the baseline.
   */
  sizingChartOptions = computed<EChartsOption>(() => {
    const rows = this.profilesSample();
    if (rows.length === 0) return {};
    const names = rows.map((r) => this.chartName(r));
    const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
    const panels: {
      title: string;
      color: string;
      value: (r: RiskProfileDto) => number;
      unlimited: (v: number) => boolean;
      fmt: (v: number) => string;
    }[] = [
      {
        title: 'Risk / trade',
        color: '#FF9500',
        value: (r) => r.maxRiskPerTradePct,
        unlimited: (v) => this.noLimit(v),
        fmt: (v) => `${nf.format(v)}%`,
      },
      {
        title: 'Symbol exposure',
        color: '#AF52DE',
        value: (r) => r.maxSymbolExposurePct,
        unlimited: (v) => this.isUnlimitedPct(v),
        fmt: (v) => `${nf.format(v)}%`,
      },
      {
        title: 'Max positions',
        color: '#0071E3',
        value: (r) => r.maxOpenPositions,
        unlimited: (v) => this.isUnlimitedCount(v),
        fmt: (v) => nf.format(v),
      },
      {
        title: 'Max lot',
        color: '#5AC8FA',
        value: (r) => r.maxLotSizePerTrade,
        unlimited: (v) => this.isUnlimitedCount(v),
        fmt: (v) => nf.format(v),
      },
    ];
    // Percent layout: a label column, then four equal panels with a gutter between them.
    const labelPct = 22;
    const gapPct = 2.5;
    const panelPct = (100 - labelPct - gapPct * 3 - 1) / 4;
    const leftOf = (i: number) => labelPct + i * (panelPct + gapPct);
    const text = '#6E6E73';
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: any) => {
          const panel = panels[p.seriesIndex];
          const raw = panel.value(rows[p.dataIndex]);
          const shown = panel.unlimited(raw) ? 'Unlimited' : panel.fmt(raw);
          return `<b>${rpEsc(rows[p.dataIndex].name ?? '')}</b><br/>${p.marker} ${panel.title}: ${shown}`;
        },
      },
      title: panels.map((panel, i) => ({
        text: panel.title,
        left: `${leftOf(i)}%`,
        top: 0,
        textStyle: { fontSize: 11, fontWeight: 600, color: text },
      })),
      grid: panels.map((_, i) => ({
        left: `${leftOf(i)}%`,
        width: `${panelPct}%`,
        top: 26,
        bottom: 6,
        containLabel: false,
      })),
      xAxis: panels.map((panel, i) => {
        const bounded = rows.map(panel.value).filter((v) => !panel.unlimited(v));
        const max = bounded.length > 0 ? Math.max(...bounded) : 1;
        return {
          type: 'value' as const,
          gridIndex: i,
          // Headroom for the value label printed after the longest bar.
          max: max > 0 ? max * 1.7 : 1,
          axisLabel: { show: false },
          axisTick: { show: false },
          axisLine: { show: false },
          splitLine: { show: false },
        };
      }),
      yAxis: panels.map((_, i) => ({
        type: 'category' as const,
        gridIndex: i,
        data: names,
        inverse: true,
        axisTick: { show: false },
        axisLine: { show: i === 0 ? false : true, lineStyle: { color: 'rgba(127,127,127,0.2)' } },
        axisLabel:
          i === 0
            ? { fontSize: 11, color: text, width: 150, overflow: 'truncate' as const }
            : { show: false },
      })),
      series: panels.map((panel, i) => {
        const bounded = rows.map(panel.value).filter((v) => !panel.unlimited(v));
        const max = bounded.length > 0 ? Math.max(...bounded) : 1;
        return {
          name: panel.title,
          type: 'bar' as const,
          xAxisIndex: i,
          yAxisIndex: i,
          barWidth: 12,
          // A 40-lot cap beside a 10,000-lot one still reads as a bar, not an empty row.
          barMinHeight: 3,
          data: rows.map((r) => {
            const v = panel.value(r);
            if (panel.unlimited(v)) {
              return {
                value: max * 1.7,
                itemStyle: { color: 'rgba(142,142,147,0.16)', borderRadius: [0, 4, 4, 0] },
                label: {
                  show: true,
                  position: 'insideLeft' as const,
                  formatter: panel.title === 'Risk / trade' ? 'No limit' : 'Unlimited',
                  fontSize: 10,
                  color: text,
                },
              };
            }
            return {
              value: v,
              itemStyle: { color: panel.color, borderRadius: [0, 4, 4, 0] },
              label: {
                show: true,
                position: 'right' as const,
                formatter: () => panel.fmt(v),
                fontSize: 10,
                color: text,
              },
            };
          }),
        };
      }),
    };
  });

  // Risk Monitor tab — lazy-loaded fleet snapshots.
  readonly monitorStrategies = signal<StrategyDto[]>([]);
  readonly monitorPositions = signal<PositionDto[]>([]);
  /**
   * Trading accounts. The account's profile is AUTHORITATIVE (engine resolution precedence account
   * → strategy → default) and every live account carries one, so a monitor that counted only
   * strategy bindings reported "Profiles in use 0 · 29 strategies orphaned · Unguarded" while
   * profile #4 was sizing every trade on five live accounts.
   */
  readonly monitorAccounts = signal<TradingAccountDto[]>([]);
  private monitorLoaded = false;

  private readonly activeAccounts = computed(() =>
    this.monitorAccounts().filter((a) => a.isActive),
  );
  private readonly defaultProfile = computed(
    () => this.profilesSample().find((p) => p.isDefault) ?? null,
  );
  /** Profile id governing each active account (null account binding → the default profile). */
  private readonly accountProfileIds = computed(() =>
    this.activeAccounts().map((a) => a.riskProfileId ?? this.defaultProfile()?.id ?? null),
  );

  /** "#4 on accounts 17, 23, 24 · default on 25" — what an unbound strategy actually trades under. */
  readonly inheritedProfileSummary = computed(() => {
    const names = new Map(this.profilesSample().map((p) => [p.id, p.name ?? `#${p.id}`]));
    const byProfile = new Map<string, number[]>();
    for (const a of this.activeAccounts()) {
      const label =
        a.riskProfileId != null
          ? (names.get(a.riskProfileId) ?? `#${a.riskProfileId}`)
          : `default (${this.defaultProfile()?.name ?? 'none set'})`;
      byProfile.set(label, [...(byProfile.get(label) ?? []), a.id]);
    }
    if (byProfile.size === 0) return 'no active accounts';
    return [...byProfile.entries()]
      .map(([label, ids]) => `${label} on #${ids.join(', #')}`)
      .join(' · ');
  });

  monitorKpis = computed(() => {
    const profiles = this.profilesSample();
    const strategies = this.monitorStrategies();
    const positions = this.monitorPositions();
    const profileIdsBound = new Set<number>(
      strategies.filter((s) => s.riskProfileId != null).map((s) => s.riskProfileId as number),
    );
    for (const id of this.accountProfileIds()) if (id != null) profileIdsBound.add(id);
    let longPositions = 0;
    let shortPositions = 0;
    let totalUnrealized = 0;
    for (const p of positions) {
      if (String(p.direction) === 'Long') longPositions++;
      else if (String(p.direction) === 'Short') shortPositions++;
      totalUnrealized += p.unrealizedPnL ?? 0;
    }
    const accountsBound = this.activeAccounts().filter((a) => a.riskProfileId != null).length;
    return {
      profilesInUse: profileIdsBound.size,
      profilesUnused: Math.max(0, profiles.length - profileIdsBound.size),
      accountsBound,
      accountsUnbound: this.activeAccounts().length - accountsBound,
      strategiesBound: strategies.filter((s) => s.riskProfileId != null).length,
      openPositions: positions.length,
      longPositions,
      shortPositions,
      totalUnrealized: +totalUnrealized.toFixed(2),
    };
  });

  positionsBySymbolOptions = computed<EChartsOption>(() => {
    const map: Record<string, number> = {};
    for (const p of this.monitorPositions()) {
      const k = p.symbol ?? 'unknown';
      map[k] = (map[k] ?? 0) + (p.openLots ?? 0);
    }
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return {};
    return {
      grid: { top: 10, right: 30, bottom: 30, left: 80 },
      xAxis: {
        type: 'value',
        axisLabel: { fontSize: 10, color: '#6E6E73' },
        splitLine: { lineStyle: { color: 'rgba(0,0,0,0.04)' } },
      },
      yAxis: {
        type: 'category',
        data: entries.map(([s]) => s).reverse(),
        axisLabel: { fontSize: 10, color: '#6E6E73' },
      },
      series: [
        {
          type: 'bar',
          data: entries
            .map(([, v]) => ({
              value: +v.toFixed(2),
              itemStyle: { color: '#0071E3', borderRadius: [0, 4, 4, 0] },
            }))
            .reverse(),
          barWidth: 14,
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            color: '#6E6E73',
            formatter: (p: any) => p.value.toFixed(2),
          },
        },
      ],
    };
  });

  profileBindingDonutOptions = computed<EChartsOption>(() => {
    const profiles = this.profilesSample();
    const accounts = this.activeAccounts();
    if (profiles.length === 0 || accounts.length === 0) return {};
    const counts: Record<number, number> = {};
    let orphans = 0;
    for (const a of accounts) {
      if (a.riskProfileId == null) orphans++;
      else counts[a.riskProfileId] = (counts[a.riskProfileId] ?? 0) + 1;
    }
    const palette = ['#0071E3', '#34C759', '#FF9500', '#AF52DE', '#5AC8FA', '#FF2D55', '#30D158'];
    const data: { name: string; value: number; itemStyle: { color: string } }[] = profiles.map(
      (p, i) => ({
        name: p.name ?? `#${p.id}`,
        value: counts[p.id] ?? 0,
        itemStyle: { color: palette[i % palette.length] },
      }),
    );
    if (orphans > 0) {
      // No account binding: the strategy's own profile, else the default, decides per trade.
      data.push({
        name: 'No account profile (strategy / default)',
        value: orphans,
        itemStyle: { color: '#8E8E93' },
      });
    }
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { bottom: 0, textStyle: { fontSize: 10, color: '#6E6E73' } },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          label: { show: false },
          data: data.filter((d) => d.value > 0),
        },
      ],
    };
  });

  profileUtilization = computed(() => {
    const strategies = this.monitorStrategies();
    const openPositionsTotal = this.monitorPositions().length;
    const accounts = this.activeAccounts();
    return this.profilesSample().map((p) => {
      const bound = strategies.filter((s) => s.riskProfileId === p.id);
      const onAccounts = accounts.filter((a) => a.riskProfileId === p.id);
      return {
        id: p.id,
        name: p.name ?? `#${p.id}`,
        isDefault: p.isDefault,
        accounts: onAccounts.length,
        accountIds:
          onAccounts.length > 0 ? `Accounts #${onAccounts.map((a) => a.id).join(', #')}` : '',
        used: onAccounts.length > 0 || bound.length > 0,
        strategies: bound.length,
        activeStrategies: bound.filter((s) => String(s.status) === 'Active').length,
        openPositions: openPositionsTotal, // fleet-wide until positions carry strategyId
        maxRiskPerTradePct: p.maxRiskPerTradePct,
        maxDailyDrawdownPct: p.maxDailyDrawdownPct,
        maxTotalDrawdownPct: p.maxTotalDrawdownPct,
      };
    });
  });

  assignmentRows = computed(() => {
    const profiles = this.profilesSample();
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    const rows = this.monitorStrategies().map((s) => {
      const profile = s.riskProfileId != null ? profileById.get(s.riskProfileId) : undefined;
      return {
        strategyId: s.id,
        strategyName: s.name ?? `Strategy #${s.id}`,
        symbol: s.symbol,
        status: String(s.status),
        profileName: profile?.name ?? null,
        maxRiskPerTradePct: profile?.maxRiskPerTradePct ?? null,
        maxOpenPositions: profile?.maxOpenPositions ?? null,
        maxDailyDrawdownPct: profile?.maxDailyDrawdownPct ?? null,
        maxTotalDrawdownPct: profile?.maxTotalDrawdownPct ?? null,
        guarded: !!profile && (profile.requireStopLoss || profile.requireTakeProfit),
      };
    });
    return rows.sort((a, b) => a.strategyName.localeCompare(b.strategyName));
  });

  readonly showOrphans = signal(false);
  readonly orphanAssignmentRows = computed(() =>
    this.assignmentRows().filter((r) => !r.profileName),
  );
  readonly boundAssignmentRows = computed(() =>
    this.assignmentRows().filter((r) => !!r.profileName),
  );
  /** "all Paused" / "12 Active · 38 Paused" for the collapsed orphan row. */
  readonly orphanStatusSummary = computed(() => {
    const counts = new Map<string, number>();
    for (const r of this.orphanAssignmentRows())
      counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    const parts = [...counts.entries()].map(([s, n]) => `${n} ${s}`);
    return counts.size === 1 ? `— all ${[...counts.keys()][0]}` : `— ${parts.join(' · ')}`;
  });

  sortedOpenPositions = computed(() =>
    [...this.monitorPositions()].sort(
      (a, b) => Math.abs(b.unrealizedPnL ?? 0) - Math.abs(a.unrealizedPnL ?? 0),
    ),
  );

  // ── Global Tier-2 Options (RiskCheckerOptions:*) ─────────────────
  // Curated, editable view over the global EngineConfig keys under the
  // `RiskCheckerOptions:` prefix. These are fleet-wide (not per-account) and
  // travel through the generic /config endpoint. Risk-loosening changes are
  // governed: each save carries an operator `reason` + `immediate:true`
  // break-glass so the engine either applies it now or queues it for
  // cooling-off (the returned message tells us which).
  /** Plain-language help for the Tier-2 options (from RiskCheckerOptions' own documentation). */
  readonly tier2Guide = [
    {
      key: 'clock',
      label: 'Clock-skew tolerance (s)',
      help: 'How many seconds past its expiry a signal still counts as valid, so a few seconds of engine/EA clock drift does not expire it. 0 disables.',
    },
    {
      key: 'ml',
      label: 'ML-disagreement min confidence',
      help: 'When the ML model disagrees with a signal’s direction, the signal must have at least this confidence or it is rejected.',
    },
    {
      key: 'drift',
      label: 'Max entry-price drift %',
      help: 'Legacy cap on how far price may have moved from the signal’s entry, as a fraction of price. 0 = off (the default since June 2026).',
    },
    {
      key: 'band',
      label: 'Entry tolerance band %',
      help: 'If the live price is within this distance of the entry, the order fires at market instead of waiting as a pending order. 0 disables.',
    },
    {
      key: 'tp',
      label: 'Entry tolerance TP frac',
      help: 'The same tolerance as a fraction of the planned move to take-profit, so it means the same on every instrument; falls back to the band when 0.',
    },
    {
      key: 'dd',
      label: 'Reduced / Halted drawdown %',
      help: 'Account drawdown at which drawdown recovery halves lot sizes (Reduced) or stops new trading (Halted). Halted must be above Reduced.',
    },
  ];

  readonly globalOptionSpecs: GlobalOptionSpec[] = [
    {
      label: 'Clock-skew tolerance (s)',
      key: 'RiskCheckerOptions:ClockSkewToleranceSeconds',
      dataType: 'Int',
      default: '5',
    },
    {
      label: 'ML-disagreement min confidence',
      key: 'RiskCheckerOptions:MLDisagreementMinConfidence',
      dataType: 'Decimal',
      default: '0.70',
    },
    {
      label: 'Max entry-price drift %',
      key: 'RiskCheckerOptions:MaxEntryPriceDriftPct',
      dataType: 'Decimal',
      default: '0',
    },
    {
      label: 'Entry tolerance band %',
      key: 'RiskCheckerOptions:EntryToleranceBandPct',
      dataType: 'Decimal',
      default: '0.0010',
    },
    {
      label: 'Entry tolerance TP frac',
      key: 'RiskCheckerOptions:EntryToleranceTpFrac',
      dataType: 'Decimal',
      default: '0.03',
    },
    {
      label: 'Reduced-mode drawdown %',
      key: 'RiskCheckerOptions:ReducedDrawdownPct',
      dataType: 'Decimal',
      default: '10',
    },
    {
      label: 'Halted-mode drawdown %',
      key: 'RiskCheckerOptions:HaltedDrawdownPct',
      dataType: 'Decimal',
      default: '20',
    },
  ];

  readonly globalRows = signal<GlobalOptionRow[]>([]);
  readonly globalLoading = signal(false);
  readonly globalError = signal<string | null>(null);
  readonly globalBulkSaving = signal(false);
  readonly globalReason = signal('');
  private globalLoaded = false;

  readonly globalDirtyCount = computed(
    () => this.globalRows().filter((r) => r.editValue !== r.value).length,
  );

  private loadGlobalOptions(force = false): void {
    if (this.globalLoaded && !force) return;
    this.globalLoaded = true;
    this.globalLoading.set(true);
    this.globalError.set(null);
    this.configService.getAll().subscribe({
      next: (res) => {
        this.globalLoading.set(false);
        if (!res.status) {
          this.globalError.set(res.message ?? 'Failed to load configuration');
          this.globalLoaded = false;
          return;
        }
        const byKey = new Map<string, EngineConfigDto>();
        for (const c of res.data ?? []) {
          if (c.key) byKey.set(c.key, c);
        }
        this.globalRows.set(
          this.globalOptionSpecs.map((spec) => {
            const existing = byKey.get(spec.key);
            const value = existing?.value ?? spec.default;
            return {
              ...spec,
              value,
              editValue: value,
              exists: existing != null,
              saving: false,
            };
          }),
        );
      },
      error: () => {
        this.globalLoading.set(false);
        this.globalLoaded = false;
        this.globalError.set('Failed to load configuration');
      },
    });
  }

  reloadGlobalOptions(): void {
    this.loadGlobalOptions(true);
  }

  /**
   * Coerces to a string before storing. The bound control is `<input type="number">`, and Angular's
   * number-input valueAccessor emits a NUMBER at runtime regardless of this parameter's declared
   * type — TypeScript cannot police what a template binding actually passes.
   *
   * Two things broke as a result. The server's UpsertEngineConfigCommand.Value is a string, so
   * System.Text.Json rejected the payload outright with
   * `The JSON value could not be converted to System.String` and the request 400'd before any
   * validation ran. And the dirty check `editValue !== value` compared a number against a string,
   * so a row stayed marked dirty even after being reset.
   */
  onGlobalEdit(row: GlobalOptionRow, value: string | number | null | undefined): void {
    row.editValue = value === null || value === undefined ? '' : String(value);
    this.globalRows.set([...this.globalRows()]);
  }

  resetGlobalRow(row: GlobalOptionRow): void {
    row.editValue = row.value;
    this.globalRows.set([...this.globalRows()]);
  }

  saveGlobalRow(row: GlobalOptionRow): void {
    if (row.editValue === row.value || row.saving) return;
    row.saving = true;
    this.globalRows.set([...this.globalRows()]);
    const reason = this.globalReason().trim();
    const request: UpsertConfigRequest = {
      key: row.key,
      value: row.editValue,
      dataType: row.dataType,
      reason: reason || null,
      // Break-glass is OPT-IN, keyed on the operator actually supplying a reason. Hardcoding
      // immediate:true made every save fail with "Reason is required when Immediate=true" the
      // moment the reason box was empty — including for tightening changes that never needed
      // break-glass at all. With it off, the server applies non-risk-sensitive changes directly
      // and still governs the ones that matter.
      immediate: reason.length > 0,
    };
    const submitted = row.editValue;
    this.configService.upsert(request).subscribe({
      next: (res) => {
        if (!res.status) {
          row.saving = false;
          this.notifications.error(res.message ?? `Failed to update "${row.label}"`);
          this.globalRows.set([...this.globalRows()]);
          return;
        }
        this.readBackGlobalRow(row, submitted, res).subscribe((applied) => {
          row.saving = false;
          if (applied) this.notifications.success(res.message ?? `"${row.label}" applied`);
          else this.notifications.info(res.message ?? `"${row.label}" queued for cooling-off`);
          this.globalRows.set([...this.globalRows()]);
        });
      },
      error: () => {
        row.saving = false;
        this.globalRows.set([...this.globalRows()]);
        this.notifications.error(`Failed to update "${row.label}"`);
      },
    });
  }

  saveAllGlobalDirty(): void {
    const dirty = this.globalRows().filter((r) => r.editValue !== r.value);
    if (dirty.length === 0 || this.globalBulkSaving()) return;
    this.globalBulkSaving.set(true);
    const reason = this.globalReason().trim();
    let remaining = dirty.length;
    let failures = 0;
    let queued = 0;
    let firstError: string | null = null;
    for (const row of dirty) {
      row.saving = true;
      const request: UpsertConfigRequest = {
        key: row.key,
        value: row.editValue,
        dataType: row.dataType,
        reason: reason || null,
        // Opt-in break-glass — see the note on the single-row save.
        immediate: reason.length > 0,
      };
      const submitted = row.editValue;
      this.configService.upsert(request).subscribe({
        next: (res) => {
          const done = () => {
            row.saving = false;
            remaining--;
            this.globalRows.set([...this.globalRows()]);
            if (remaining === 0) this.finishGlobalBulk(dirty.length, failures, firstError, queued);
          };
          if (!res.status) {
            failures++;
            // Keep the server's explanation. A bare "1 failed" gives the operator nothing to act
            // on — the reason a governed config write is refused IS the useful part.
            firstError ??= res.message ?? null;
            done();
            return;
          }
          this.readBackGlobalRow(row, submitted, res).subscribe((applied) => {
            if (!applied) queued++;
            done();
          });
        },
        error: (e: { message?: string }) => {
          row.saving = false;
          failures++;
          firstError ??= e?.message ?? null;
          remaining--;
          this.globalRows.set([...this.globalRows()]);
          if (remaining === 0) this.finishGlobalBulk(dirty.length, failures, firstError);
        },
      });
    }
  }

  private finishGlobalBulk(
    total: number,
    failures: number,
    firstError?: string | null,
    queued = 0,
  ): void {
    this.globalBulkSaving.set(false);
    const q = queued > 0 ? ` · ${queued} queued for cooling-off` : '';
    if (failures === 0) {
      const text = `Saved ${total - queued} of ${total} option${total === 1 ? '' : 's'}${q}`;
      if (queued > 0) this.notifications.info(text);
      else this.notifications.success(`Saved ${total} option${total === 1 ? '' : 's'}`);
    } else {
      const why = firstError ? ` — ${firstError}` : '';
      this.notifications.error(
        `Saved ${total - failures - queued} of ${total}${q} · ${failures} failed${why}`,
      );
    }
  }

  /**
   * After a successful upsert, read the key back. The upsert answers a row id (`ResponseData<long>`),
   * not the value, and a governed change can be queued for cooling-off instead of applied — the row
   * used to show the draft as live either way. Emits whether the change was applied: the engine's
   * own `outcome` decides when it reports one (since 2026-10-19), else whether the engine now holds
   * `submitted`. The row always shows the live value.
   */
  private readBackGlobalRow(
    row: GlobalOptionRow,
    submitted: string,
    res: ConfigUpsertResponse,
  ): Observable<boolean> {
    const queued = isQueuedForCoolingOff(res);
    const told = queued ? false : res.outcome ? true : null;
    return this.configService.getByKey(row.key).pipe(
      map((fresh) => {
        const v = fresh.data?.value ?? null;
        if (v !== null) {
          row.value = v;
          row.exists = true;
        }
        row.editValue = row.value;
        return told ?? v === submitted;
      }),
      catchError(() => {
        if (queued) return of(false);
        // Not re-readable: fall back to the envelope having said yes.
        row.value = submitted;
        row.editValue = submitted;
        row.exists = true;
        return of(true);
      }),
    );
  }

  ngOnInit(): void {
    this.loadProfilesSample();
  }

  private loadProfilesSample(): void {
    this.service.list({ currentPage: 1, itemCountPerPage: 100, filter: null }).subscribe({
      next: (res) => {
        if (res?.data?.data) this.profilesSample.set(res.data.data);
      },
    });
  }

  private loadMonitorData(): void {
    if (this.monitorLoaded) return;
    this.monitorLoaded = true;

    // Profiles already loaded on mount; only fetch the strategy + position
    // snapshots the monitor needs. Both calls are independent and forgiving.
    this.strategiesService.list({ currentPage: 1, itemCountPerPage: 200, filter: null }).subscribe({
      next: (res) => {
        this.monitorStrategies.set(res?.data?.data ?? []);
      },
      error: () => {
        this.monitorLoaded = false;
      },
    });

    this.accountsService.list({ currentPage: 1, itemCountPerPage: 500 }).subscribe({
      next: (res) => this.monitorAccounts.set(res?.data?.data ?? []),
      error: () => {
        this.monitorLoaded = false;
      },
    });

    this.positionsService
      .list({
        currentPage: 1,
        itemCountPerPage: 200,
        filter: { status: 'Open', statuses: OPEN_POSITION_STATUSES },
      })
      .subscribe({
        next: (res) => {
          this.monitorPositions.set(res?.data?.data ?? []);
        },
        error: () => {
          this.monitorLoaded = false;
        },
      });
  }

  readonly form = this.fb.nonNullable.group({
    name: ['', Validators.required],
    maxLotSizePerTrade: [1, [Validators.required, Validators.min(0)]],
    maxOpenPositions: [5, [Validators.required, Validators.min(0)]],
    maxDailyTrades: [20, [Validators.required, Validators.min(0)]],
    maxDailyDrawdownPct: [2.0, [Validators.required, Validators.min(0)]],
    maxTotalDrawdownPct: [10.0, [Validators.required, Validators.min(0)]],
    maxRiskPerTradePct: [1.0, [Validators.required, Validators.min(0)]],
    // "No limit" toggles (engine: 100 or more = no limit). Checked → the number is sent as 100.
    maxDailyDrawdownNoLimit: [false],
    maxTotalDrawdownNoLimit: [false],
    maxRiskPerTradeNoLimit: [false],
    maxSymbolExposurePct: [25.0, [Validators.required, Validators.min(0)]],
    recoveryLotSizeMultiplier: [0.5, [Validators.required, Validators.min(0)]],
    isDefault: [false],
    requireStopLoss: [true],
    requireTakeProfit: [true],
    minStopLossDistancePips: [0, [Validators.min(0)]],
    minTakeProfitDistancePips: [0, [Validators.min(0)]],
    minRiskRewardRatio: [0, [Validators.min(0)]],
    maxTotalExposurePct: [0, [Validators.min(0)]],
    maxAbsoluteRiskPerTrade: [0, [Validators.min(0)]],
    maxPositionsPerSymbol: [0, [Validators.min(0)]],
    maxConsecutiveLosses: [0, [Validators.min(0)]],
    weekendGapRiskMultiplier: [0, [Validators.min(0)]],
    maxCorrelatedPositions: [0, [Validators.min(0)]],
    minEquityFloor: [0, [Validators.min(0)]],
    maxSameDirectionCurrencyLegs: [3, [Validators.min(0)]],
    correlationThreshold: [0.75, [Validators.min(0)]],
    minMarginLevelPct: [150, [Validators.min(0)]],
    stopOutBufferMultiplier: [2.0, [Validators.min(0)]],
    maxSpreadPips: [0, [Validators.min(0)]],
    consecutiveLossCooldownMinutes: [60, [Validators.min(0)]],
    weekendGapWindowHours: [4, [Validators.min(0)]],
    slippageBufferMultiplier: [1.02, [Validators.min(0)]],
    maxVaR95Pct: [5, [Validators.min(0)]],
    // Governance reason — only sent to the engine; not a profile field.
    reason: [''],
  });

  /**
   * Every column has to fit the card at 1440px. The shared table sizes columns to fit but never
   * below their minWidth (88 by default) and wraps headers by default. The table now carries the
   * sizing + drawdown limits only — SL / TP / Min R:R / recovery multiplier live in the
   * Protection guards board above — so nine columns fit on one header line (wrapping is turned
   * off per column). The name column is wide enough for the current profile names; a longer one
   * is clipped with the full name as a tooltip.
   */
  readonly columns: ColDef<RiskProfileDto>[] = [
    {
      headerName: 'Name',
      field: 'name',
      flex: 1,
      minWidth: 325,
      tooltipField: 'name',
      wrapHeaderText: false,
      cellRenderer: (p: { value: string | null; data?: RiskProfileDto }) => {
        const name = rpEsc(p.value ?? (p.data ? `#${p.data.id}` : ''));
        const problems = limitProblems(p.data);
        const badge =
          (p.data?.isDefault
            ? ` <span style="background:rgba(0,113,227,0.12);color:var(--tone-blue);padding:0 8px;margin-left:6px;border-radius:999px;font-size:11px;font-weight:600;line-height:20px">Default</span>`
            : '') +
          (problems.length > 0
            ? ` <span data-testid="rp-invalid-badge" title="${rpEsc(problems.join('; '))}" style="background:rgba(255,59,48,0.14);color:var(--tone-red);padding:0 8px;margin-left:6px;border-radius:999px;font-size:11px;font-weight:600;line-height:20px">Invalid</span>`
            : '');
        // One block-level span that may shrink inside the flex cell (min-width:0), so a long name ends in "…".
        return (
          `<span style="display:block;flex:1 1 auto;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">` +
          `<span style="font-weight:600">${name}</span>${badge}</span>`
        );
      },
    },
    {
      headerName: 'Max lot',
      field: 'maxLotSizePerTrade',
      width: 90,
      wrapHeaderText: false,
      valueFormatter: (p) => (p.value as number)?.toFixed(2) ?? '-',
    },
    {
      headerName: 'Positions',
      headerTooltip: 'Max open positions',
      field: 'maxOpenPositions',
      width: 100,
      wrapHeaderText: false,
      valueFormatter: (p) => this.fmtCount(p.value as number | null),
    },
    {
      headerName: 'Trades / day',
      headerTooltip: 'Max trades per day',
      field: 'maxDailyTrades',
      width: 122,
      wrapHeaderText: false,
      valueFormatter: (p) => this.fmtCount(p.value as number | null),
    },
    {
      headerName: 'Risk / trade',
      field: 'maxRiskPerTradePct',
      width: 118,
      wrapHeaderText: false,
      headerTooltip: '100 or more = no limit',
      valueFormatter: (p) => this.fmtLimit(p.value as number | null),
      cellRenderer: (p: { value: number | null; data?: RiskProfileDto }) =>
        fieldIsNoLimit(p.data, 'maxRiskPerTradePct') ? NO_LIMIT_PILL : rpEsc(this.fmtPct(p.value)),
    },
    {
      headerName: 'Daily DD',
      field: 'maxDailyDrawdownPct',
      width: 100,
      wrapHeaderText: false,
      headerTooltip: '100 or more = no limit',
      valueFormatter: (p) => this.fmtLimit(p.value as number | null),
      cellRenderer: (p: { value: number | null; data?: RiskProfileDto }) =>
        fieldIsNoLimit(p.data, 'maxDailyDrawdownPct') ? NO_LIMIT_PILL : rpEsc(this.fmtPct(p.value)),
    },
    {
      headerName: 'Total DD',
      field: 'maxTotalDrawdownPct',
      width: 100,
      wrapHeaderText: false,
      headerTooltip: '100 or more = no limit',
      valueFormatter: (p) => this.fmtLimit(p.value as number | null),
      cellRenderer: (p: { value: number | null; data?: RiskProfileDto }) =>
        fieldIsNoLimit(p.data, 'maxTotalDrawdownPct') ? NO_LIMIT_PILL : rpEsc(this.fmtPct(p.value)),
    },
    {
      headerName: 'Per symbol',
      headerTooltip: 'Max exposure to any one symbol',
      field: 'maxSymbolExposurePct',
      width: 112,
      wrapHeaderText: false,
      valueFormatter: (p) => this.fmtPct(p.value as number | null),
    },
  ];

  readonly fetchData = (params: PagerRequest): Observable<PagedData<RiskProfileDto>> =>
    this.service.list(params).pipe(map((r) => pagedOrThrow(r)));

  openCreate(): void {
    this.form.reset({
      name: '',
      maxLotSizePerTrade: 1,
      maxOpenPositions: 5,
      maxDailyTrades: 20,
      maxDailyDrawdownPct: 2.0,
      maxTotalDrawdownPct: 10.0,
      maxRiskPerTradePct: 1.0,
      maxDailyDrawdownNoLimit: false,
      maxTotalDrawdownNoLimit: false,
      maxRiskPerTradeNoLimit: false,
      maxSymbolExposurePct: 25.0,
      recoveryLotSizeMultiplier: 0.5,
      isDefault: false,
      requireStopLoss: true,
      requireTakeProfit: true,
      minStopLossDistancePips: 0,
      minTakeProfitDistancePips: 0,
      minRiskRewardRatio: 0,
      maxTotalExposurePct: 0,
      maxAbsoluteRiskPerTrade: 0,
      maxPositionsPerSymbol: 0,
      maxConsecutiveLosses: 0,
      weekendGapRiskMultiplier: 0,
      maxCorrelatedPositions: 0,
      minEquityFloor: 0,
      maxSameDirectionCurrencyLegs: 3,
      correlationThreshold: 0.75,
      minMarginLevelPct: 150,
      stopOutBufferMultiplier: 2.0,
      maxSpreadPips: 0,
      consecutiveLossCooldownMinutes: 60,
      weekendGapWindowHours: 4,
      slippageBufferMultiplier: 1.02,
      maxVaR95Pct: 5,
      reason: '',
    });
    this.editing.set({});
  }

  openEdit(row: RiskProfileDto): void {
    this.form.reset({
      name: row.name ?? '',
      maxLotSizePerTrade: row.maxLotSizePerTrade,
      maxOpenPositions: row.maxOpenPositions,
      maxDailyTrades: row.maxDailyTrades,
      maxDailyDrawdownPct: row.maxDailyDrawdownPct,
      maxTotalDrawdownPct: row.maxTotalDrawdownPct,
      maxRiskPerTradePct: row.maxRiskPerTradePct,
      maxDailyDrawdownNoLimit: fieldIsNoLimit(row, 'maxDailyDrawdownPct'),
      maxTotalDrawdownNoLimit: fieldIsNoLimit(row, 'maxTotalDrawdownPct'),
      maxRiskPerTradeNoLimit: fieldIsNoLimit(row, 'maxRiskPerTradePct'),
      maxSymbolExposurePct: row.maxSymbolExposurePct,
      recoveryLotSizeMultiplier: row.recoveryLotSizeMultiplier,
      isDefault: row.isDefault,
      requireStopLoss: row.requireStopLoss,
      requireTakeProfit: row.requireTakeProfit,
      minStopLossDistancePips: row.minStopLossDistancePips,
      minTakeProfitDistancePips: row.minTakeProfitDistancePips,
      minRiskRewardRatio: row.minRiskRewardRatio,
      maxTotalExposurePct: row.maxTotalExposurePct ?? 0,
      maxAbsoluteRiskPerTrade: row.maxAbsoluteRiskPerTrade ?? 0,
      maxPositionsPerSymbol: row.maxPositionsPerSymbol ?? 0,
      maxConsecutiveLosses: row.maxConsecutiveLosses ?? 0,
      weekendGapRiskMultiplier: row.weekendGapRiskMultiplier ?? 0,
      maxCorrelatedPositions: row.maxCorrelatedPositions ?? 0,
      minEquityFloor: row.minEquityFloor ?? 0,
      maxSameDirectionCurrencyLegs: row.maxSameDirectionCurrencyLegs ?? 3,
      correlationThreshold: row.correlationThreshold ?? 0.75,
      minMarginLevelPct: row.minMarginLevelPct ?? 150,
      stopOutBufferMultiplier: row.stopOutBufferMultiplier ?? 2.0,
      maxSpreadPips: row.maxSpreadPips ?? 0,
      consecutiveLossCooldownMinutes: row.consecutiveLossCooldownMinutes ?? 60,
      weekendGapWindowHours: row.weekendGapWindowHours ?? 4,
      slippageBufferMultiplier: row.slippageBufferMultiplier ?? 1.02,
      maxVaR95Pct: row.maxVaR95Pct ?? 5,
      reason: '',
    });
    this.editing.set(row);
  }

  cancel(): void {
    this.editing.set(null);
  }

  private applyNoLimit(field: PercentLimitField, on: boolean): void {
    const ctl = this.form.controls[field];
    if (on) {
      if (!isNoLimitPct(ctl.value)) ctl.setValue(NO_LIMIT_PCT, { emitEvent: false });
      ctl.disable({ emitEvent: false });
    } else {
      if (isNoLimitPct(ctl.value)) ctl.setValue(null as unknown as number, { emitEvent: false });
      ctl.enable({ emitEvent: false });
    }
  }

  submit(): void {
    const v = this.form.getRawValue();
    const editing = this.editing();
    const noLimit: Record<PercentLimitField, boolean> = {
      maxDailyDrawdownPct: v.maxDailyDrawdownNoLimit,
      maxTotalDrawdownPct: v.maxTotalDrawdownNoLimit,
      maxRiskPerTradePct: v.maxRiskPerTradeNoLimit,
    };
    for (const f of PERCENT_LIMIT_FIELDS) {
      const problem = percentLimitError(noLimit[f], v[f]);
      if (problem) {
        this.notifications.error(`${LIMIT_LABEL[f]}: ${problem}`);
        return;
      }
    }
    this.busy.set(true);
    const payload = {
      name: v.name,
      maxLotSizePerTrade: v.maxLotSizePerTrade,
      maxDailyDrawdownPct: limitValueToSend(noLimit.maxDailyDrawdownPct, v.maxDailyDrawdownPct),
      maxTotalDrawdownPct: limitValueToSend(noLimit.maxTotalDrawdownPct, v.maxTotalDrawdownPct),
      maxOpenPositions: v.maxOpenPositions,
      maxDailyTrades: v.maxDailyTrades,
      maxRiskPerTradePct: limitValueToSend(noLimit.maxRiskPerTradePct, v.maxRiskPerTradePct),
      maxSymbolExposurePct: v.maxSymbolExposurePct,
      recoveryLotSizeMultiplier: v.recoveryLotSizeMultiplier,
      isDefault: v.isDefault,
      requireStopLoss: v.requireStopLoss,
      requireTakeProfit: v.requireTakeProfit,
      minStopLossDistancePips: v.minStopLossDistancePips,
      minTakeProfitDistancePips: v.minTakeProfitDistancePips,
      minRiskRewardRatio: v.minRiskRewardRatio,
      maxTotalExposurePct: v.maxTotalExposurePct,
      maxAbsoluteRiskPerTrade: v.maxAbsoluteRiskPerTrade,
      maxPositionsPerSymbol: v.maxPositionsPerSymbol,
      maxConsecutiveLosses: v.maxConsecutiveLosses,
      weekendGapRiskMultiplier: v.weekendGapRiskMultiplier,
      maxCorrelatedPositions: v.maxCorrelatedPositions,
      minEquityFloor: v.minEquityFloor,
      maxSameDirectionCurrencyLegs: v.maxSameDirectionCurrencyLegs,
      correlationThreshold: v.correlationThreshold,
      minMarginLevelPct: v.minMarginLevelPct,
      stopOutBufferMultiplier: v.stopOutBufferMultiplier,
      maxSpreadPips: v.maxSpreadPips,
      consecutiveLossCooldownMinutes: v.consecutiveLossCooldownMinutes,
      weekendGapWindowHours: v.weekendGapWindowHours,
      slippageBufferMultiplier: v.slippageBufferMultiplier,
      maxVaR95Pct: v.maxVaR95Pct,
      // Governance: a reason authorizes loosening a risk-sensitive field.
      // When present we break-glass (immediate) so the change applies now
      // rather than waiting out the cooling-off window. The engine ignores
      // both for tightening / unchanged saves.
      reason: v.reason?.trim() ? v.reason.trim() : null,
      immediate: !!v.reason?.trim(),
    };
    const op =
      editing && 'id' in editing && editing.id != null
        ? this.service.update(editing.id, payload as UpdateRiskProfileRequest)
        : this.service.create(payload as CreateRiskProfileRequest);
    op.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.status) {
          this.notifications.success(
            editing && 'id' in editing ? 'Profile updated' : 'Profile created',
          );
          this.editing.set(null);
          this.table?.loadData();
          this.loadProfilesSample();
        } else if (res.responseCode === AuthResponseCode.ApprovalPending) {
          // A two-person loosening (contract C3.3): the approval interceptor has said it was sent
          // for approval; the profile keeps its values until a second person approves.
          this.editing.set(null);
        } else {
          this.notifications.error(res.message ?? 'Save failed');
        }
      },
      error: () => this.busy.set(false),
    });
  }

  onDelete(): void {
    const editing = this.editing();
    if (!editing || !('id' in editing) || editing.id == null) return;
    this.busy.set(true);
    this.service.delete(editing.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.showDeleteDialog.set(false);
        if (res.status) {
          this.notifications.success('Profile deleted');
          this.editing.set(null);
          this.table?.loadData();
          this.loadProfilesSample();
        } else {
          this.notifications.error(res.message ?? 'Delete failed');
        }
      },
      error: () => {
        this.busy.set(false);
        this.showDeleteDialog.set(false);
      },
    });
  }
}

interface GlobalOptionSpec {
  label: string;
  key: string;
  dataType: 'Int' | 'Decimal';
  default: string;
}

interface GlobalOptionRow extends GlobalOptionSpec {
  /** Last known persisted (or default) value. */
  value: string;
  /** Bound to the input; dirty when it diverges from `value`. */
  editValue: string;
  /** Whether the key already exists in EngineConfig (vs showing the default). */
  exists: boolean;
  saving: boolean;
}

/** Grid cell for a percentage limit of 100 or more (engine: "no limit"). */
const NO_LIMIT_PILL =
  '<span data-testid="rp-nolimit" style="background:rgba(142,142,147,0.16);color:var(--text-secondary);padding:0 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:20px">No limit</span>';

/** Cell-renderer / tooltip strings go straight into innerHTML; profile names must be escaped. */
function rpEsc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
