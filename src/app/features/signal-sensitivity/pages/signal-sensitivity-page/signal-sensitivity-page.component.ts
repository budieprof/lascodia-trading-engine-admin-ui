import { BackdropClickDirective } from '@shared/directives/click-boundary.directive';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  PF_SENSITIVITY_NO_LOSS,
  fmtProfitFactor,
  profitFactorTitle,
} from '@shared/utils/metric-format';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { catchError, of } from 'rxjs';
import { NgxEchartsDirective } from 'ngx-echarts';
import type { EChartsOption } from 'echarts';

import { SignalSensitivityService } from '@core/services/signal-sensitivity.service';
import { RiskProfilesService } from '@core/services/risk-profiles.service';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import { MarketDataService } from '@core/services/market-data.service';
import { LlmService } from '@core/services/llm.service';
import { ThemeService } from '@core/theme/theme.service';
import {
  AnalyzeSignalSensitivityResultDto,
  AnalyzeSignalSensitivitySignalDto,
  CandleDto,
  RiskProfileDto,
  SignalSensitivityHeatmapCellDto,
  SignalSensitivityPerSymbolBestDto,
  Timeframe,
} from '@core/api/api.types';
import type { components } from '@core/api/_generated/schema';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { MartingaleSimulatorComponent } from '@shared/components/martingale-simulator/martingale-simulator.component';
import { ladderTradesFromSensitivity } from '../../martingale-sensitivity';

type EngineSignalSource =
  components['schemas']['LascodiaTradingEngine_Domain_Enums_TradeSignalSource'];

// Every TradeSignalSource the engine can write, keyed off the generated API
// enum so a new engine source is a compile error here rather than a source the
// page silently cannot select. Before this the list was hand-written with four
// of the eight values: PatientTrader (21 of 23 EURUSD signals in a 30-day
// window on 2026-11-13) could not be analysed at all, and the window looked
// near-empty.
// Key order is the chip order on the page.
const SOURCE_SET: Record<EngineSignalSource, true> = {
  SpotAnalysis: true,
  PatientTrader: true,
  Strategy: true,
  Manual: true,
  SyntheticAnalyser: true,
  BaselineMomentum: true,
  BaselineMaCross: true,
  BaselineStrengthTilt: true,
};
const SOURCES = Object.keys(SOURCE_SET) as EngineSignalSource[];

// The operator works in WAT (West Africa Time = UTC+1, no DST). The custom
// From/To pickers are entered and displayed in WAT; the engine speaks UTC, so
// submit-time conversion appends the fixed offset and the range echo renders
// with it. Single source of truth for the offset in both forms.
const WAT_OFFSET_MINUTES = 60;
const WAT_OFFSET_ISO = '+01:00';

/**
 * Operator-facing text for a failed call. HttpClient's own message is
 * "Http failure response for <url>: 0 Unknown Error" — the URL and a status 0
 * say nothing to the operator. Prefer the engine envelope's message, name an
 * unreachable engine plainly, and fall back to the status.
 */
function describeError(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { message?: unknown } | null;
    if (body && typeof body.message === 'string' && body.message) return body.message;
    if (err.status === 0) return `${fallback} The engine could not be reached.`;
    return `${fallback} (HTTP ${err.status}${err.statusText ? ' ' + err.statusText : ''})`;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** `days: 0` is the "Custom range" sentinel — the From/To pickers become live. */
const CUSTOM_WINDOW_DAYS = 0;
const DEFAULT_WINDOW_DAYS = 30;
const WINDOW_OPTIONS = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
  { label: '180d', days: 180 },
  { label: 'Custom range', days: CUSTOM_WINDOW_DAYS },
];

/**
 * Signal Sensitivity Analysis page. Lets the operator replay historic
 * TradeSignal rows under hypothetical (TP, SL) multipliers and see how
 * win-rate / P&L move. The TP-sweep chart shows the win-rate response
 * curve across a span of TP shrink/widen values; the per-signal table
 * shows each replay's outcome for drill-in.
 *
 * Backend at POST /trade-signal/sensitivity-analysis.
 */
@Component({
  selector: 'app-signal-sensitivity-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackdropClickDirective,
    CurrencyPipe,
    DatePipe,
    DecimalPipe,
    FormsModule,
    NgxEchartsDirective,
    PageHeaderComponent,
    MartingaleSimulatorComponent,
    ModalA11yDirective,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Signal Sensitivity Analysis"
        subtitle="Replay historic signals against actual subsequent candles under hypothetical TP/SL multipliers"
      />

      <form class="filter-card" (ngSubmit)="run()">
        <div class="filter-row">
          <label class="field">
            <span>
              Window
              @if (customRangeActive()) {
                <small class="muted">(custom range overrides)</small>
              }
            </span>
            <select [(ngModel)]="windowDays" name="windowDays">
              @for (w of windows; track w.days) {
                <option [ngValue]="w.days">{{ w.label }}</option>
              }
            </select>
          </label>
          <!-- From/To only take effect when Window = "Custom range"; keeping
               them disabled under a preset stops the two controls from looking
               like they both apply at once. -->
          <label class="field" [class.field--off]="!customWindowSelected()">
            <span> From <small class="muted">(WAT)</small> </span>
            <input
              type="datetime-local"
              [ngModel]="customFromDate()"
              (ngModelChange)="customFromDate.set($event)"
              name="customFromDate"
              [disabled]="!customWindowSelected()"
              [max]="customToDate() || nowWatDateTime()"
            />
          </label>
          <!-- A <div>, not a <label>: a label with no "for" activates its FIRST labelable
               descendant, which here was the "clear" button — clicking the word "To"
               wiped the custom range. Same reason for every multi-control field below
               (clicking "Direction" ticked Buy, "Symbols" removed the first chip). -->
          <div class="field" [class.field--off]="!customWindowSelected()">
            <span>
              <label for="ss-custom-to">To <small class="muted">(WAT)</small></label>
              @if (customRangeActive()) {
                <button
                  type="button"
                  class="link-button"
                  (click)="clearCustomRange()"
                  title="Clear custom range and use Window preset"
                >
                  clear
                </button>
              }
            </span>
            <input
              id="ss-custom-to"
              type="datetime-local"
              [ngModel]="customToDate()"
              (ngModelChange)="customToDate.set($event)"
              name="customToDate"
              [disabled]="!customWindowSelected()"
              [min]="customFromDate() || null"
              [max]="nowWatDateTime()"
            />
          </div>
          <div class="field field--wide">
            <span
              ><label for="ss-symbol-input">Symbols <small>(empty = all)</small></label></span
            >
            <div class="symbol-multiselect">
              <!-- Selected-chip tray -->
              @if (selectedSymbols().length > 0) {
                <div class="symbol-chips">
                  @for (s of selectedSymbols(); track s) {
                    <span class="symbol-chip">
                      {{ s }}
                      <button
                        type="button"
                        class="symbol-chip-remove"
                        (click)="removeSymbol(s)"
                        aria-label="Remove"
                      >
                        ×
                      </button>
                    </span>
                  }
                </div>
              }
              <!-- Native datalist autocomplete: free-text + browser-rendered
                   suggestion list of every loaded CurrencyPair symbol.
                   Enter or comma commits the typed value. -->
              <input
                id="ss-symbol-input"
                type="text"
                list="symbol-options"
                [placeholder]="
                  selectedSymbols().length === 0
                    ? 'pick or type — Enter / comma to add'
                    : 'add another…'
                "
                [(ngModel)]="symbolInput"
                name="symbolInput"
                (keydown.enter)="$event.preventDefault(); commitSymbolInput()"
                (keydown.comma)="$event.preventDefault(); commitSymbolInput()"
                (change)="commitSymbolInput()"
              />
              <datalist id="symbol-options">
                @for (sym of availableSymbols(); track sym) {
                  <option [value]="sym"></option>
                }
              </datalist>
            </div>
          </div>
          <div class="field" role="group" aria-labelledby="ss-direction-label">
            <span id="ss-direction-label">Direction</span>
            <div class="source-chips">
              @for (d of directionsAvail; track d) {
                <label class="chip-checkbox">
                  <input
                    type="checkbox"
                    [checked]="selectedDirections().includes(d)"
                    (change)="toggleDirection(d)"
                  />
                  {{ d }}
                </label>
              }
            </div>
          </div>
          <div class="field">
            <span id="ss-datasource-label">Data source</span>
            <!-- A segmented toggle: the lit segment is the current choice, so clicking it
                 again changes nothing. aria-pressed says which one is on. -->
            <div class="source-toggle" role="group" aria-labelledby="ss-datasource-label">
              <button
                type="button"
                class="ds-btn"
                [class.ds-btn--active]="dataSource() === 'signals'"
                [attr.aria-pressed]="dataSource() === 'signals'"
                (click)="setDataSource('signals')"
                title="Analyse trade signals (the default)"
              >
                Trade Signals
              </button>
              <button
                type="button"
                class="ds-btn"
                [class.ds-btn--active]="dataSource() === 'recs'"
                [attr.aria-pressed]="dataSource() === 'recs'"
                (click)="setDataSource('recs')"
                title="Analyse parked recs — includes Rejected / Expired recs that never became signals"
              >
                Parked Recs
              </button>
            </div>
          </div>
          @if (dataSource() === 'signals') {
            <div class="field field--span4" role="group" aria-labelledby="ss-sources-label">
              <span id="ss-sources-label">Sources</span>
              <div class="source-chips">
                @for (s of sourcesAvail; track s) {
                  <label class="chip-checkbox">
                    <input
                      type="checkbox"
                      [checked]="selectedSources().includes(s)"
                      (change)="toggleSource(s)"
                    />
                    {{ s }}
                  </label>
                }
              </div>
            </div>
          } @else {
            <div class="field field--span4" role="group" aria-labelledby="ss-recstates-label">
              <span id="ss-recstates-label"
                >Rec states <em class="hint-inline">(empty = all)</em></span
              >
              <div class="source-chips">
                @for (s of recStateOptions; track s) {
                  <label class="chip-checkbox">
                    <input
                      type="checkbox"
                      [checked]="selectedRecStates().includes(s)"
                      (change)="toggleRecState(s)"
                    />
                    {{ s }}
                  </label>
                }
              </div>
            </div>
          }
          <!-- Cohort filter, so it sits with the scope controls (the form is one 6-column grid). -->
          <label class="field">
            <span>Min confidence</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="100"
              [(ngModel)]="minConfidence"
              name="minConfidence"
              placeholder="0.70 or 70"
              title="Confidence floor for the cohort. Accepts 0–1 (fraction) or 1–100 (percent): 70 = 0.70."
            />
          </label>
        </div>
        <div class="filter-row">
          <label class="field">
            <span>TP Multiplier</span>
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="3"
              [(ngModel)]="tpMultiplier"
              name="tpMultiplier"
            />
          </label>
          <label class="field">
            <span>SL Multiplier</span>
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="3"
              [(ngModel)]="slMultiplier"
              name="slMultiplier"
            />
          </label>
          <label class="field field--wide">
            <span>TP Sweep (comma-separated)</span>
            <input
              type="text"
              [(ngModel)]="sweepInput"
              name="sweepInput"
              placeholder="0.5, 0.75, 1.0, 1.25, 1.5"
            />
          </label>
          <label class="field">
            <span>Early exit at adverse (R)</span>
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="0.95"
              [(ngModel)]="earlyExitAdverseR"
              name="earlyExitAdverseR"
              placeholder="off"
              title="Signal-level cut: close the first time adverse excursion reaches this fraction of the SL distance. Blank = off."
            />
          </label>
          <label class="field">
            <span>… unless MFE ≥ (R)</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="3"
              [(ngModel)]="earlyExitMfeGuardR"
              name="earlyExitMfeGuardR"
              placeholder="0.2"
              title="Went-green exemption: once the signal's favourable excursion has reached this many R, the early cut is disarmed. 0 = cut purely on adverse excursion."
            />
          </label>
          <label class="field field--check">
            <span>Auto direction bias</span>
            <span class="flip-row">
              <input
                type="checkbox"
                [(ngModel)]="autoDirectionBias"
                name="autoDirectionBias"
                title="Simulate the live DirectionBiasAutoWorker: block a direction when its rolling signal expectancy turns negative, unblock when it recovers (hysteresis + dwell). Blocked signals show as BiasBlocked with zero P&L but still feed the feedback window, like live ghosts."
              />
              <input
                type="number"
                step="1"
                min="4"
                max="168"
                [(ngModel)]="autoBiasLookbackHours"
                name="autoBiasLookbackHours"
                placeholder="24"
                [disabled]="!autoDirectionBias"
                title="Rolling expectancy lookback in hours (24 validated best on the 30-day replay). Other knobs use the live worker's defaults."
              />
              <span class="muted small">h</span>
            </span>
          </label>
          <label class="field field--check">
            <span>Thesis-flip exit</span>
            <span class="flip-row">
              <input
                type="checkbox"
                [(ngModel)]="exitOnOppositeSignal"
                name="exitOnOppositeSignal"
                title="Close a filled signal when a LATER signal on the same symbol is generated in the OPPOSITE direction — the analyser contradicting the open thesis."
              />
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                [(ngModel)]="oppositeSignalMinConfidence"
                name="oppositeSignalMinConfidence"
                placeholder="any conf"
                [disabled]="!exitOnOppositeSignal"
                title="Minimum confidence the opposite signal must carry. Blank/0 = any opposite signal triggers the exit."
              />
            </span>
          </label>
        </div>
        <div class="filter-row">
          <label class="field field--wide">
            <span>Risk Profile (optional — enables equity curve)</span>
            <select [(ngModel)]="riskProfileId" name="riskProfileId">
              <option [ngValue]="null">— Use signal SuggestedLotSize —</option>
              @for (rp of riskProfiles(); track rp.id) {
                <option [ngValue]="rp.id">
                  {{ rp.name || '#' + rp.id }} ({{ rp.maxRiskPerTradePct | number: '1.1-2' }}%
                  risk/trade)
                </option>
              }
            </select>
          </label>
          <label class="field">
            <span>Starting Balance</span>
            <input
              type="number"
              step="100"
              min="100"
              [(ngModel)]="startingBalance"
              name="startingBalance"
              [disabled]="riskProfileId() === null"
            />
          </label>
          <button type="submit" class="run-btn" [disabled]="loading()">
            {{ loading() ? 'Analysing…' : 'Analyse' }}
          </button>
        </div>
      </form>

      @if (errorMessage()) {
        <div class="status error">{{ errorMessage() }}</div>
      }

      @if (result() && autoRan()) {
        <div class="status hint auto-note">
          Showing the default analysis, run when the page opened: last {{ windowDays() }} days of
          the selected sources at TP × 1 / SL × 1. Change the filters and press <b>Analyse</b> to
          rerun.
        </div>
      }
      @if (result(); as r) {
        <section class="window-meta">
          {{ r.fromUtc | date: 'short' : watOffset }} →
          {{ r.toUtc | date: 'short' : watOffset }} WAT · {{ r.signalCount | number }} signals
          @if (r.symbol) {
            · {{ r.symbol }}
          }
          @if (r.sources.length) {
            · sources: {{ r.sources.join(', ') }}
          }
          · TP×{{ r.tpMultiplier | number: '1.2-2' }} · SL×{{ r.slMultiplier | number: '1.2-2' }}
        </section>

        <!-- ── KPI strip for the operator's chosen point ─────────────────── -->
        <section class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Win rate</div>
            <div
              class="kpi-value"
              [class.profit]="r.aggregate.winRatePct >= 50"
              [class.loss]="r.aggregate.winRatePct < 50"
            >
              {{ r.aggregate.winRatePct | number: '1.1-1' }}%
            </div>
            <div class="kpi-sub">{{ r.aggregate.winCount }} W / {{ r.aggregate.lossCount }} L</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Realized P&amp;L</div>
            <div
              class="kpi-value"
              [class.profit]="r.aggregate.realizedPnL > 0"
              [class.loss]="r.aggregate.realizedPnL < 0"
            >
              {{ r.aggregate.realizedPnL | currency: 'USD' }}
            </div>
            <div class="kpi-sub">
              from {{ r.aggregate.winCount + r.aggregate.lossCount }} closed
            </div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Unrealized P&amp;L</div>
            <div
              class="kpi-value"
              [class.profit]="r.aggregate.unrealizedPnL > 0"
              [class.loss]="r.aggregate.unrealizedPnL < 0"
            >
              {{ r.aggregate.unrealizedPnL | currency: 'USD' }}
            </div>
            <div class="kpi-sub">from {{ r.aggregate.expiredCount }} open · mark-to-market</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Total P&amp;L</div>
            <div
              class="kpi-value"
              [class.profit]="r.aggregate.sumPnL > 0"
              [class.loss]="r.aggregate.sumPnL < 0"
            >
              {{ r.aggregate.sumPnL | currency: 'USD' }}
            </div>
            <div class="kpi-sub">realized + unrealized</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Profit factor</div>
            <div class="kpi-value" [title]="pfTitle(r.aggregate.profitFactor)">
              {{ pf(r.aggregate.profitFactor) }}
            </div>
            <div class="kpi-sub">
              avg W {{ r.aggregate.avgWinPnL | currency: 'USD' }} / avg L
              {{ r.aggregate.avgLossPnL | currency: 'USD' }}
            </div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Outcome mix</div>
            <div class="kpi-value">{{ r.aggregate.walkable | number }}</div>
            <div class="kpi-sub">
              {{ r.aggregate.hitTpCount }} TP / {{ r.aggregate.hitSlCount }} SL /
              {{ r.aggregate.expiredCount }} open
              @if (r.aggregate.earlyExitCount > 0) {
                · {{ r.aggregate.earlyExitCount }} early-exit
              }
              @if (r.aggregate.biasBlockedCount > 0) {
                · {{ r.aggregate.biasBlockedCount }} bias-blocked
              }
              @if (r.aggregate.entryNotReachedCount > 0) {
                · {{ r.aggregate.entryNotReachedCount }} unfilled
              }
              @if (r.aggregate.noCandlesCount > 0) {
                · {{ r.aggregate.noCandlesCount }} no-data
              }
            </div>
          </div>
        </section>

        <!-- ── Optimal per-symbol scenario + Equity curve (2-up grid) ── -->
        <div class="optimal-and-equity-grid">
          @if (optimalAggregate(); as opt) {
            <section class="kpi-grid kpi-grid--optimal">
              <div class="optimal-banner">
                <div class="optimal-banner-title">Optimal per-symbol scenario</div>
                <div class="optimal-banner-sub">
                  Each of {{ opt.symbolCount }} symbol(s) at its own best (TP×, SL×) from the
                  heatmap
                </div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Win rate</div>
                <div
                  class="kpi-value"
                  [class.profit]="opt.winRatePct >= 50"
                  [class.loss]="opt.winRatePct < 50"
                >
                  {{ opt.winRatePct | number: '1.1-1' }}%
                </div>
                <div class="kpi-sub">{{ opt.winCount }} W / {{ opt.lossCount }} L</div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Realized P&amp;L</div>
                <div
                  class="kpi-value"
                  [class.profit]="opt.realizedPnL > 0"
                  [class.loss]="opt.realizedPnL < 0"
                >
                  {{ opt.realizedPnL | currency: 'USD' }}
                </div>
                <div class="kpi-sub">from {{ opt.winCount + opt.lossCount }} closed</div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Unrealized P&amp;L</div>
                <div
                  class="kpi-value"
                  [class.profit]="opt.unrealizedPnL > 0"
                  [class.loss]="opt.unrealizedPnL < 0"
                >
                  {{ opt.unrealizedPnL | currency: 'USD' }}
                </div>
                <div class="kpi-sub">from {{ opt.expiredCount }} open · mark-to-market</div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Total P&amp;L</div>
                <div
                  class="kpi-value"
                  [class.profit]="opt.sumPnL > 0"
                  [class.loss]="opt.sumPnL < 0"
                >
                  {{ opt.sumPnL | currency: 'USD' }}
                </div>
                <div class="kpi-sub">realized + unrealized</div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Profit factor</div>
                <div class="kpi-value" [title]="pfTitle(opt.profitFactor)">
                  {{ pf(opt.profitFactor) }}
                </div>
                <div class="kpi-sub">
                  avg W {{ opt.avgWinPnL | currency: 'USD' }} / avg L
                  {{ opt.avgLossPnL | currency: 'USD' }}
                </div>
              </div>
              <div class="kpi kpi--optimal">
                <div class="kpi-label">Outcome mix</div>
                <div class="kpi-value">{{ opt.walkable | number }}</div>
                <div class="kpi-sub">
                  {{ opt.hitTpCount }} TP / {{ opt.hitSlCount }} SL / {{ opt.expiredCount }} open
                  @if (opt.entryNotReachedCount > 0) {
                    · {{ opt.entryNotReachedCount }} unfilled
                  }
                  @if (opt.noCandlesCount > 0) {
                    · {{ opt.noCandlesCount }} no-data
                  }
                </div>
              </div>
            </section>
          }

          <!-- ── Equity-curve KPIs + sparkline (when RiskProfile mode is on) ── -->
          @if (r.riskProfileId !== null && r.riskProfileId !== undefined) {
            <section class="equity-card">
              <header class="equity-header">
                <h2>
                  Equity curve
                  <small>
                    · {{ r.riskProfileName }} · starting {{ r.startingBalance | currency: 'USD' }} ·
                    realized only
                  </small>
                </h2>
                <div class="equity-kpis">
                  <div class="equity-kpi">
                    <span class="equity-kpi-label">Final balance</span>
                    <span
                      class="equity-kpi-value"
                      [class.profit]="(r.finalBalance ?? 0) > (r.startingBalance ?? 0)"
                      [class.loss]="(r.finalBalance ?? 0) < (r.startingBalance ?? 0)"
                    >
                      {{ r.finalBalance | currency: 'USD' }}
                    </span>
                  </div>
                  <div class="equity-kpi">
                    <span class="equity-kpi-label">Floating equity</span>
                    <span
                      class="equity-kpi-value"
                      [class.profit]="
                        (r.finalBalance ?? 0) + r.aggregate.unrealizedPnL > (r.startingBalance ?? 0)
                      "
                      [class.loss]="
                        (r.finalBalance ?? 0) + r.aggregate.unrealizedPnL < (r.startingBalance ?? 0)
                      "
                    >
                      {{ (r.finalBalance ?? 0) + r.aggregate.unrealizedPnL | currency: 'USD' }}
                    </span>
                    <small class="equity-kpi-hint">
                      incl. {{ r.aggregate.unrealizedPnL | currency: 'USD' }} unrealized
                    </small>
                  </div>
                  <div class="equity-kpi">
                    <span class="equity-kpi-label">Return</span>
                    <span
                      class="equity-kpi-value"
                      [class.profit]="(r.returnPct ?? 0) > 0"
                      [class.loss]="(r.returnPct ?? 0) < 0"
                    >
                      {{ r.returnPct | number: '1.2-2' }}%
                    </span>
                  </div>
                  <div class="equity-kpi">
                    <span class="equity-kpi-label">Max drawdown</span>
                    <span class="equity-kpi-value loss">
                      {{ r.maxDrawdown | currency: 'USD' }}
                      <small>({{ r.maxDrawdownPct | number: '1.2-2' }}%)</small>
                    </span>
                  </div>
                </div>
              </header>
              <svg
                class="equity-spark"
                [attr.viewBox]="equityViewBox()"
                preserveAspectRatio="none"
                aria-label="Equity curve"
              >
                <polyline class="equity-baseline" [attr.points]="equityBaselinePoints()" />
                <polyline class="equity-line" [attr.points]="equityLinePoints()" />
              </svg>
            </section>
          }
        </div>
        <!-- /.optimal-and-equity-grid -->

        <!-- ── Cohort breakdowns (symbol / direction / source) ──────────── -->
        <section class="breakdown-grid">
          <article class="breakdown-card">
            <header class="breakdown-header">
              <h2>
                By symbol <small>({{ r.breakdownsBySymbol.length }} pairs)</small>
              </h2>
            </header>
            <div class="table-scroll">
              <table class="breakdown-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th class="num">N</th>
                    <th class="num">Win%</th>
                    <th class="num">TP</th>
                    <th class="num">SL</th>
                    <th class="num">Open</th>
                    <th class="num">Realized</th>
                    <th class="num">Unrealized</th>
                    <th class="num">PF</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of r.breakdownsBySymbol; track row.key) {
                    <tr>
                      <td class="key">{{ row.key }}</td>
                      <td class="num">{{ row.aggregate.walkable | number }}</td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.winRatePct >= 50"
                        [class.loss]="row.aggregate.winRatePct < 50"
                      >
                        {{ row.aggregate.winRatePct | number: '1.0-1' }}
                      </td>
                      <td class="num">{{ row.aggregate.hitTpCount | number }}</td>
                      <td class="num">{{ row.aggregate.hitSlCount | number }}</td>
                      <td class="num">{{ row.aggregate.expiredCount | number }}</td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.realizedPnL > 0"
                        [class.loss]="row.aggregate.realizedPnL < 0"
                      >
                        {{ row.aggregate.realizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.unrealizedPnL > 0"
                        [class.loss]="row.aggregate.unrealizedPnL < 0"
                      >
                        {{ row.aggregate.unrealizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td class="num" [title]="pfTitle(row.aggregate.profitFactor)">
                        {{ pf(row.aggregate.profitFactor) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </article>

          <article class="breakdown-card">
            <header class="breakdown-header">
              <h2>By direction</h2>
            </header>
            <div class="table-scroll">
              <table class="breakdown-table">
                <thead>
                  <tr>
                    <th>Side</th>
                    <th class="num">N</th>
                    <th class="num">Win%</th>
                    <th class="num">Realized</th>
                    <th class="num">Unrealized</th>
                    <th class="num">PF</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of r.breakdownsByDirection; track row.key) {
                    <tr>
                      <td class="key">{{ row.key }}</td>
                      <td class="num">{{ row.aggregate.walkable | number }}</td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.winRatePct >= 50"
                        [class.loss]="row.aggregate.winRatePct < 50"
                      >
                        {{ row.aggregate.winRatePct | number: '1.0-1' }}
                      </td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.realizedPnL > 0"
                        [class.loss]="row.aggregate.realizedPnL < 0"
                      >
                        {{ row.aggregate.realizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.unrealizedPnL > 0"
                        [class.loss]="row.aggregate.unrealizedPnL < 0"
                      >
                        {{ row.aggregate.unrealizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td class="num" [title]="pfTitle(row.aggregate.profitFactor)">
                        {{ pf(row.aggregate.profitFactor) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </article>

          <article class="breakdown-card">
            <header class="breakdown-header">
              <h2>By source</h2>
            </header>
            <div class="table-scroll">
              <table class="breakdown-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th class="num">N</th>
                    <th class="num">Win%</th>
                    <th class="num">Realized</th>
                    <th class="num">Unrealized</th>
                    <th class="num">PF</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of r.breakdownsBySource; track row.key) {
                    <tr>
                      <td class="key">{{ row.key }}</td>
                      <td class="num">{{ row.aggregate.walkable | number }}</td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.winRatePct >= 50"
                        [class.loss]="row.aggregate.winRatePct < 50"
                      >
                        {{ row.aggregate.winRatePct | number: '1.0-1' }}
                      </td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.realizedPnL > 0"
                        [class.loss]="row.aggregate.realizedPnL < 0"
                      >
                        {{ row.aggregate.realizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td
                        class="num"
                        [class.profit]="row.aggregate.unrealizedPnL > 0"
                        [class.loss]="row.aggregate.unrealizedPnL < 0"
                      >
                        {{ row.aggregate.unrealizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                      </td>
                      <td class="num" [title]="pfTitle(row.aggregate.profitFactor)">
                        {{ pf(row.aggregate.profitFactor) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </article>
        </section>

        <!-- ── 2D TP × SL heatmap + Daily breakdown (2-up grid) ───────────── -->
        <div class="sweep-and-daily-grid">
          <section class="heatmap-card">
            <header class="heatmap-header">
              <h2>
                TP × SL sweep <small>· cell colour = {{ heatmapMetricLabel() }}</small>
              </h2>
              <div class="heatmap-controls">
                <label class="heatmap-control">
                  <span>Colour by</span>
                  <select [ngModel]="heatmapMetric()" (ngModelChange)="heatmapMetric.set($event)">
                    <option value="realizedPnL">Realized P&amp;L</option>
                    <option value="sumPnL">Total P&amp;L</option>
                    <option value="winRatePct">Win rate %</option>
                    <option value="profitFactor">Profit factor</option>
                    <option value="expectancy">Expectancy / signal</option>
                  </select>
                </label>
              </div>
            </header>
            <div
              echarts
              [options]="heatmapOptions()"
              [theme]="echartsTheme()"
              [autoResize]="true"
              class="heatmap-chart"
            ></div>
            <p class="heatmap-hint">
              Operator-selected cell is highlighted. Cell tooltip shows full KPI set; click a cell
              to see the heatmap diverge around it (lighter = neutral, deeper colour = better/worse
              than the active cell).
            </p>
          </section>

          <!-- ── Daily P&L + win-count bar chart ────────────────────────── -->
          <section class="daily-breakdown-card">
            <header class="heatmap-header">
              <h2>
                Daily breakdown <small>· net P&amp;L, win-count and loss-count per day</small>
              </h2>
            </header>
            @if (dailyChartOptions(); as opts) {
              <div
                echarts
                [options]="opts"
                [theme]="echartsTheme()"
                [autoResize]="true"
                class="daily-chart"
              ></div>
            } @else {
              <div class="daily-chart daily-chart--empty">No closed signals in the result yet.</div>
            }
            <p class="heatmap-hint">
              Bars bucketed by signal <code>GeneratedAt</code> (UTC day). Left axis = net P&amp;L $;
              right axis = count of <em>HitTP</em> wins (blue) and <em>HitSL</em> losses (orange).
            </p>
          </section>
        </div>
        <!-- /.sweep-and-daily-grid -->

        <!-- ── Martingale simulation ──────────────────────────────────────
             Sits directly after the equity view because it is a SIZING overlay
             on the same replayed signals: it consumes the result above and
             re-simulates whenever the TP/SL multipliers change. -->
        <app-martingale-simulator [trades]="mgTrades()" />

        <!-- ── Distributions + streaks + risk metrics ─────────────────────── -->
        <section class="analytics-grid">
          <article class="analytics-card">
            <header class="analytics-header">
              <h2>Hold-time distribution</h2>
              <small>Time from signal fire → exit (or expiry)</small>
            </header>
            <table class="dist-table">
              <thead>
                <tr>
                  <th>Bucket</th>
                  <th>Bar</th>
                  <th class="num">Count</th>
                  <th class="num">Win%</th>
                  <th class="num">TP</th>
                  <th class="num">SL</th>
                  <th class="num">Open</th>
                  <th class="num">Avg P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                @for (b of r.holdTimeBuckets; track b.label) {
                  <tr>
                    <td>{{ b.label }}</td>
                    <td class="bar-cell">
                      <div
                        class="dist-bar"
                        [style.width.%]="distPct(b.count, maxHoldCount())"
                      ></div>
                    </td>
                    <td class="num">{{ b.count | number }}</td>
                    <td
                      class="num"
                      [class.profit]="b.winRatePct >= 50"
                      [class.loss]="b.winRatePct < 50 && b.hitTpCount + b.hitSlCount > 0"
                    >
                      {{ b.winRatePct | number: '1.0-1' }}
                    </td>
                    <td class="num">{{ b.hitTpCount | number }}</td>
                    <td class="num">{{ b.hitSlCount | number }}</td>
                    <td class="num">{{ b.expiredCount | number }}</td>
                    <td class="num" [class.profit]="b.avgPnL > 0" [class.loss]="b.avgPnL < 0">
                      {{ b.avgPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </article>

          <article class="analytics-card">
            <header class="analytics-header">
              <h2>R-multiple distribution</h2>
              <small>P&amp;L normalised by SL-risk per signal</small>
            </header>
            <table class="dist-table">
              <thead>
                <tr>
                  <th>Bucket</th>
                  <th>Bar</th>
                  <th class="num">Count</th>
                  <th class="num">% of total</th>
                </tr>
              </thead>
              <tbody>
                @for (b of r.rMultipleBuckets; track b.label) {
                  <tr>
                    <td>{{ b.label }}</td>
                    <td class="bar-cell">
                      <div
                        class="dist-bar"
                        [class.dist-bar--loss]="(b.maxR ?? 0) <= 0"
                        [class.dist-bar--profit]="(b.minR ?? 0) >= 0"
                        [style.width.%]="distPct(b.count, maxRCount())"
                      ></div>
                    </td>
                    <td class="num">{{ b.count | number }}</td>
                    <td class="num">{{ rBucketPct(b.count) | number: '1.0-1' }}%</td>
                  </tr>
                }
              </tbody>
            </table>
          </article>

          <article class="analytics-card">
            <header class="analytics-header">
              <h2>Streaks &amp; risk metrics</h2>
              <small>Resolved signals only · chronological</small>
            </header>
            <div class="metric-grid">
              <div class="metric">
                <span class="metric-label">Max win streak</span>
                <span class="metric-value profit">{{ r.streaks.maxWinStreak }}</span>
              </div>
              <div class="metric">
                <span class="metric-label">Max loss streak</span>
                <span class="metric-value loss">{{ r.streaks.maxLossStreak }}</span>
              </div>
              <div class="metric">
                <span class="metric-label">Current streak</span>
                <span
                  class="metric-value"
                  [class.profit]="r.streaks.currentStreakType === 'Win'"
                  [class.loss]="r.streaks.currentStreakType === 'Loss'"
                >
                  {{
                    r.streaks.currentStreakType === 'None'
                      ? '—'
                      : r.streaks.currentStreakLength + ' ' + r.streaks.currentStreakType
                  }}
                </span>
              </div>
              <div class="metric">
                <span class="metric-label">Expectancy / signal</span>
                <span
                  class="metric-value"
                  [class.profit]="r.riskMetrics.expectancy > 0"
                  [class.loss]="r.riskMetrics.expectancy < 0"
                >
                  {{ r.riskMetrics.expectancy | currency: 'USD' }}
                </span>
              </div>
              <div class="metric">
                <span class="metric-label">Payoff ratio</span>
                <span class="metric-value">{{ r.riskMetrics.payoffRatio | number: '1.2-2' }}</span>
              </div>
              <div class="metric">
                <span class="metric-label">Sharpe proxy</span>
                <span
                  class="metric-value"
                  [class.profit]="r.riskMetrics.sharpeProxy > 0"
                  [class.loss]="r.riskMetrics.sharpeProxy < 0"
                >
                  {{ r.riskMetrics.sharpeProxy | number: '1.3-3' }}
                </span>
              </div>
            </div>
            <p class="metric-hint">
              Expectancy = (winRate × avgWin) − (lossRate × |avgLoss|). Payoff = avgWin / |avgLoss|.
              Sharpe proxy is mean / stddev of realized per-signal P&amp;L; requires RiskProfile
              mode to be meaningful.
            </p>
          </article>
        </section>

        <!-- ── Per-signal table ────────────────────────────────────────────── -->
        <section class="signals-card">
          <h2>
            Per-signal outcomes
            <small>
              showing {{ visibleSignals().length }} of {{ r.signals.length }} streamed ({{
                r.signalCount
              }}
              walked total)
            </small>
          </h2>
          <div class="table-scroll">
            <table class="signal-table">
              <thead>
                <tr>
                  <th>Id</th>
                  <th>Time</th>
                  <th>Symbol</th>
                  <th>Source</th>
                  <th>Dir</th>
                  <th class="num" title="LLM/strategy confidence persisted on the signal">Conf</th>
                  <th class="num">Entry</th>
                  <th class="num">SL</th>
                  <th class="num">TP</th>
                  <th>Outcome</th>
                  <th class="num">Exit</th>
                  <th
                    class="num"
                    title="Hours between signal GeneratedAt and the resolving TP / SL hit (— for unresolved outcomes)"
                  >
                    Resolve&nbsp;(h)
                  </th>
                  <th class="num">P&amp;L</th>
                  @if (mgTradeMap()) {
                    <th
                      class="num"
                      title="Stake the ladder placed on this trade, % of equity at the time"
                    >
                      MTG&nbsp;stake
                    </th>
                    <th
                      class="num"
                      title="Ladder depth when this trade was placed (0 = base stake)"
                    >
                      MTG&nbsp;depth
                    </th>
                    <th class="num" title="Simulated P&L of this trade under the ladder's sizing">
                      MTG&nbsp;P&amp;L
                    </th>
                    @if (mgCumulative()) {
                      <th
                        class="num"
                        title="Running P&L since the start of the run, in fill order — the ladder's cumulative result at this point"
                      >
                        MTG&nbsp;cum&nbsp;P&amp;L
                      </th>
                      <th
                        class="num"
                        title="Account balance after this trade under the ladder. The bracketed figure is what flat sizing had at the same point."
                      >
                        MTG&nbsp;equity
                      </th>
                    }
                  }
                </tr>
              </thead>
              <tbody>
                @for (s of visibleSignals(); track s.signalId) {
                  <tr
                    class="signal-row"
                    [attr.id]="'sig-row-' + s.signalId"
                    [class.row--win]="s.outcome === 'HitTP'"
                    [class.row--loss]="s.outcome === 'HitSL'"
                    [class.row--flash]="flashSignalId() === s.signalId"
                    (click)="openSignalChart(s)"
                    [attr.title]="'Click to view chart'"
                  >
                    <td>{{ s.signalId }}</td>
                    <td>{{ s.generatedAt | date: 'short' }}</td>
                    <td>{{ s.symbol }}</td>
                    <td>{{ s.source }}</td>
                    <td>{{ s.direction }}</td>
                    <td class="num">{{ s.confidence | number: '1.2-2' }}</td>
                    <td class="num">{{ s.entryPrice | number: '1.5-5' }}</td>
                    <td class="num">{{ s.originalSL | number: '1.5-5' }}</td>
                    <td class="num">{{ s.originalTP | number: '1.5-5' }}</td>
                    <td>
                      <span
                        class="outcome-chip"
                        [class.chip--tp]="s.outcome === 'HitTP'"
                        [class.chip--sl]="s.outcome === 'HitSL'"
                        [class.chip--early]="s.outcome === 'EarlyExit'"
                        [class.chip--blocked]="s.outcome === 'BiasBlocked'"
                        [class.chip--exp]="s.outcome === 'Open'"
                        [class.chip--unfilled]="s.outcome === 'EntryNotReached'"
                      >
                        {{ s.outcome }}
                      </span>
                    </td>
                    <td class="num">
                      {{ s.exitPrice !== null ? (s.exitPrice | number: '1.5-5') : '—' }}
                    </td>
                    <td class="num">{{ resolveHours(s) }}</td>
                    <td
                      class="num"
                      [class.profit]="s.scenarioPnL > 0"
                      [class.loss]="s.scenarioPnL < 0"
                    >
                      {{ s.scenarioPnL | currency: 'USD' }}
                    </td>
                    @if (mgTradeMap(); as mg) {
                      @if (mg.get(s.signalId); as t) {
                        <td class="num">{{ t.stakePct | number: '1.2-2' }}%</td>
                        <td class="num" [class.loss]="t.depth > 0">{{ t.depth }}</td>
                        <td class="num" [class.profit]="t.pnl > 0" [class.loss]="t.pnl < 0">
                          {{ t.pnl | currency: 'USD' }}
                        </td>
                        @if (mgCumulative()) {
                          <td class="num" [class.profit]="t.cumPnl > 0" [class.loss]="t.cumPnl < 0">
                            {{ t.cumPnl | currency: 'USD' }}
                          </td>
                          <td class="num">
                            {{ t.equity | currency: 'USD' : 'symbol' : '1.0-0' }}
                            <small class="mtg-flat"
                              >({{
                                t.baselineEquity | currency: 'USD' : 'symbol' : '1.0-0'
                              }})</small
                            >
                          </td>
                        }
                      } @else {
                        @if (mgSkipReasons()?.get(s.signalId); as skip) {
                          @if (skip.reason === 'overlap') {
                            <td
                              class="num"
                              [attr.colspan]="mgCumulative() ? 5 : 3"
                              [title]="
                                'Filled while signal #' +
                                skip.blockedBySignalId +
                                ' still held the position (until ' +
                                (skip.blockedUntil | date: 'MMM d, HH:mm' : 'UTC') +
                                ' UTC). Under the one-position-per-symbol rule this trade would never have been placed.'
                              "
                            >
                              <button
                                type="button"
                                class="blocker-link"
                                (click)="
                                  $event.stopPropagation(); revealSignal(skip.blockedBySignalId!)
                                "
                              >
                                — overlap: blocked by #{{ skip.blockedBySignalId }} —
                              </button>
                            </td>
                          } @else {
                            <td
                              class="num"
                              [attr.colspan]="mgCumulative() ? 5 : 3"
                              title="Never filled — no risk was taken."
                            >
                              — unfilled —
                            </td>
                          }
                        } @else {
                          <td
                            class="num"
                            [attr.colspan]="mgCumulative() ? 5 : 3"
                            title="Falls after the point where the ladder broke — the simulation stops there."
                          >
                            — after break —
                          </td>
                        }
                      }
                    }
                  </tr>
                }
              </tbody>
            </table>
            @if (canLoadMoreSignals()) {
              <div
                id="per-signal-load-more-sentinel"
                class="per-signal-load-more"
                role="status"
                aria-live="polite"
              >
                Loading more signals…
              </div>
            }
          </div>
        </section>
      } @else if (loading()) {
        <div class="status">Analysing…</div>
      } @else {
        <div class="status hint">
          Pick filters + multipliers, then press <b>Analyse</b>. The query replays each matching
          signal against actual candles between its <code>GeneratedAt</code> and
          <code>ExpiresAt</code>, applying your TP/SL multipliers to compute the outcome.
          <br />
          <!-- The simulator consumes the result, so it cannot exist before one does — say so
               here, where an operator looking for its Enable toggle will actually be reading. -->
          The <b>Martingale simulation</b> panel (with its Enable toggle) appears below the results
          after you run an analysis — it replays those same signals as a per-symbol recovery ladder,
          so it needs a result to exist first.
        </div>
      }

      <!-- ── Per-symbol shrinkage auto-config dialog ────────────────────── -->
      @if (autoConfigPicks().length > 0) {
        <div class="modal-scrim" (appBackdropClick)="cancelAutoConfig()">
          <div
            class="modal-card autoconfig-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ss-autoconfig-title"
            appModalA11y
            (dismiss)="cancelAutoConfig()"
          >
            <header class="modal-header">
              <div>
                <h2 id="ss-autoconfig-title">Apply per-symbol shrinkage overrides</h2>
                <p class="modal-sub">
                  For each symbol below, the (TP×, SL×) cell with the highest realised P&amp;L is
                  picked from the heatmap. Confirm to write
                  <code>Llm:SpotAnalysisTakeProfitShrinkagePerSymbol:SYMBOL</code> +
                  <code>Llm:SpotAnalysisStopLossShrinkagePerSymbol:SYMBOL</code> rows to
                  EngineConfig, then hot-reload the live LlmOptions so the overrides take effect
                  immediately — no engine restart needed.
                </p>
              </div>
              <button
                type="button"
                class="modal-close"
                (click)="cancelAutoConfig()"
                aria-label="Close"
              >
                ×
              </button>
            </header>
            <div class="modal-body">
              <div class="table-scroll">
                <table class="autoconfig-table">
                  <thead>
                    <tr>
                      <th class="check-col"></th>
                      <th>Symbol</th>
                      <th class="num">Best TP×</th>
                      <th class="num">Best SL×</th>
                      <th class="num">Realized P&amp;L</th>
                      <th class="num">Win%</th>
                      <th class="num">Walkable</th>
                      <th class="num">PF</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of autoConfigPicks(); track p.symbol) {
                      <tr [class.row--excluded]="!isAutoConfigApplied(p.symbol)">
                        <td class="check-col">
                          <input
                            type="checkbox"
                            [checked]="isAutoConfigApplied(p.symbol)"
                            (change)="toggleAutoConfigSymbol(p.symbol)"
                            [attr.aria-label]="'Include ' + p.symbol"
                          />
                        </td>
                        <td class="key">{{ p.symbol }}</td>
                        <td class="num">{{ p.bestTpMultiplier | number: '1.2-2' }}</td>
                        <td class="num">{{ p.bestSlMultiplier | number: '1.2-2' }}</td>
                        <td
                          class="num"
                          [class.profit]="p.realizedPnL > 0"
                          [class.loss]="p.realizedPnL < 0"
                        >
                          {{ p.realizedPnL | currency: 'USD' : 'symbol' : '1.0-0' }}
                        </td>
                        <td class="num">{{ p.winRatePct | number: '1.0-1' }}</td>
                        <td class="num">{{ p.walkable | number }}</td>
                        <td class="num" [title]="pfTitle(p.profitFactor)">
                          {{ pf(p.profitFactor) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (autoConfigMessage()) {
                <p
                  class="autoconfig-message"
                  [class.error]="autoConfigMessage()!.toLowerCase().includes('fail')"
                >
                  {{ autoConfigMessage() }}
                </p>
              }
            </div>
            <footer class="autoconfig-footer">
              <button
                type="button"
                class="btn-secondary"
                (click)="cancelAutoConfig()"
                [disabled]="autoConfigApplying()"
                data-autofocus
              >
                Cancel
              </button>
              <button
                type="button"
                class="run-btn"
                (click)="applyAutoConfig()"
                [disabled]="autoConfigApplying() || autoConfigSelectedCount() === 0"
              >
                {{
                  autoConfigApplying()
                    ? 'Applying…'
                    : 'Apply ' + autoConfigSelectedCount() + ' symbol(s)'
                }}
              </button>
            </footer>
          </div>
        </div>
      }

      <!-- ── Signal-chart modal ─────────────────────────────────────────── -->
      @if (selectedSignal(); as s) {
        <div class="modal-scrim" (appBackdropClick)="closeSignalChart()">
          <div
            class="modal-card"
            role="dialog"
            aria-modal="true"
            [attr.aria-label]="'Signal #' + s.signalId + ' chart'"
            appModalA11y
            (dismiss)="closeSignalChart()"
          >
            <header class="modal-header">
              <div>
                <h2>
                  Signal #{{ s.signalId }} · {{ s.symbol }} · {{ s.direction }}
                  <span
                    class="outcome-chip"
                    [class.chip--tp]="s.outcome === 'HitTP'"
                    [class.chip--sl]="s.outcome === 'HitSL'"
                    [class.chip--early]="s.outcome === 'EarlyExit'"
                    [class.chip--exp]="s.outcome === 'Open'"
                  >
                    {{ s.outcome }}
                  </span>
                </h2>
                <p class="modal-sub">
                  Triggered {{ s.triggeredAt | date: 'medium' }} · Generated
                  {{ s.generatedAt | date: 'medium' }} · {{ s.source }} · scenario P&amp;L
                  <strong [class.profit]="s.scenarioPnL > 0" [class.loss]="s.scenarioPnL < 0">
                    {{ s.scenarioPnL | currency: 'USD' }}
                  </strong>
                </p>
              </div>
              <div class="modal-header-right">
                <div class="tf-toolbar" role="group" aria-label="Timeframe">
                  @for (tf of chartTimeframes; track tf) {
                    <button
                      type="button"
                      class="tf-btn"
                      [class.tf-btn--active]="selectedTimeframe() === tf"
                      (click)="setChartTimeframe(tf)"
                    >
                      {{ tf }}
                    </button>
                  }
                </div>
                <button
                  type="button"
                  class="modal-close"
                  (click)="closeSignalChart()"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
            </header>
            <div class="modal-body">
              @if (chartLoading()) {
                <div class="status">Loading candles…</div>
              } @else if (chartError()) {
                <div class="status error">{{ chartError() }}</div>
              } @else if (chartOptions(); as opts) {
                <div
                  echarts
                  [options]="opts"
                  [theme]="echartsTheme()"
                  [autoResize]="true"
                  class="chart-instance"
                ></div>
                <div class="chart-legend">
                  <span class="legend-item">
                    <span class="dot dot--entry"></span>Entry
                    {{ s.entryPrice | number: '1.5-5' }}
                    @if (s.fillAt) {
                      <small>· filled {{ s.fillAt | date: 'short' }}</small>
                    }
                  </span>
                  <span class="legend-item"
                    ><span class="dot dot--tp"></span>Original TP
                    {{ s.originalTP | number: '1.5-5' }}</span
                  >
                  <span class="legend-item"
                    ><span class="dot dot--sl"></span>Original SL
                    {{ s.originalSL | number: '1.5-5' }}</span
                  >
                  @if (result()!.tpMultiplier !== 1 || result()!.slMultiplier !== 1) {
                    <span class="legend-item"
                      ><span class="dot dot--tp-scenario"></span>Scenario TP ×
                      {{ result()!.tpMultiplier }}</span
                    >
                    <span class="legend-item"
                      ><span class="dot dot--sl-scenario"></span>Scenario SL ×
                      {{ result()!.slMultiplier }}</span
                    >
                  }
                  @if (s.exitPrice !== null) {
                    <span class="legend-item">
                      <span class="dot dot--exit"></span>Exit {{ s.exitPrice | number: '1.5-5' }} @
                      {{ s.exitAt | date: 'short' }}
                    </span>
                  }
                </div>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styleUrl: './signal-sensitivity-page.modals.scss',
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      /* The form is ONE 6-column grid (rows are display: contents) so every control
         lines up: scope · cohort · what-if knobs · sizing + Analyse. */
      .filter-card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        padding: var(--space-4);
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: var(--space-3) var(--space-4);
        align-items: end;
      }
      .filter-row {
        display: contents;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        font-size: var(--text-sm);
        min-width: 0;
      }
      .field--span4 {
        grid-column: span 4;
      }
      @media (max-width: 1100px) {
        .filter-card {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .field--span4 {
          grid-column: 1 / -1;
        }
      }
      .field--off {
        opacity: 0.55;
      }
      .field--off input {
        cursor: not-allowed;
      }
      .field > span {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-tertiary);
        font-weight: var(--font-semibold);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .flip-row {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 32px;
        text-transform: none;
        letter-spacing: normal;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .field .flip-row input[type='number'] {
        flex: 1;
        width: auto;
        min-width: 0;
      }
      .field--wide {
        grid-column: span 2;
      }
      .field .muted {
        opacity: 0.55;
        text-transform: none;
        font-weight: 400;
        margin-left: 0.25rem;
      }
      .link-button {
        background: transparent;
        border: none;
        padding: 0;
        margin-left: 0.45rem;
        cursor: pointer;
        text-decoration: underline;
        font-size: 0.7rem;
        color: var(--accent, #4a8cff);
        text-transform: none;
        letter-spacing: 0;
        font-weight: 500;
      }
      .link-button:hover {
        text-decoration: none;
      }
      /* Text-like inputs only: the same padding + 100px min-width on a checkbox
         stretched each Buy / Sell / source chip into a wide pill with the box
         floating mid-pill and the label pushed to the far edge. */
      .field input:not([type='checkbox']),
      .field select {
        height: 32px;
        box-sizing: border-box;
        width: 100%;
        min-width: 0;
        padding: 0 10px;
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        font-family: inherit;
      }
      .field input[type='checkbox'] {
        margin: 0;
        width: 14px;
        height: 14px;
        accent-color: var(--accent);
        cursor: pointer;
      }
      .field input:not([type='checkbox']):focus,
      .field select:focus {
        outline: none;
        border-color: var(--accent);
        background: var(--bg-primary);
        box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.15);
      }
      .source-chips {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        min-height: 32px;
        align-items: center;
      }
      /* Segmented pill (venue-page family). */
      .source-toggle {
        display: inline-flex;
        align-self: flex-start;
        gap: 2px;
        height: 32px;
        box-sizing: border-box;
        background: var(--bg-tertiary);
        padding: 3px;
        border-radius: var(--radius-full);
      }
      .ds-btn {
        padding: 0 12px;
        background: transparent;
        border: none;
        color: var(--text-secondary);
        font-family: inherit;
        font-size: var(--text-xs);
        font-weight: var(--font-medium, 500);
        cursor: pointer;
        border-radius: var(--radius-full);
        white-space: nowrap;
      }
      .ds-btn:hover {
        color: var(--text-primary);
      }
      .ds-btn--active {
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm);
      }
      .hint-inline {
        color: var(--text-tertiary);
        font-style: normal;
        font-size: 0.85em;
      }
      /* Toggle chips (venue-page family); lit while checked. */
      .chip-checkbox {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        box-sizing: border-box;
        padding: 0 12px;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        cursor: pointer;
        background: var(--bg-primary);
        color: var(--text-secondary);
        user-select: none;
        white-space: nowrap;
      }
      .chip-checkbox:hover {
        color: var(--text-primary);
      }
      .chip-checkbox:has(input:checked) {
        border-color: var(--accent);
        color: var(--accent);
        background: rgba(0, 113, 227, 0.08);
      }
      .symbol-multiselect {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        width: 100%;
      }
      .symbol-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
      }
      .symbol-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.25rem 0.4rem 0.25rem 0.65rem;
        border-radius: 9999px;
        font-size: 0.8rem;
        font-weight: 600;
        background: rgba(0, 113, 227, 0.15);
        color: var(--accent);
        font-variant-numeric: tabular-nums;
      }
      .symbol-chip-remove {
        background: transparent;
        border: none;
        color: inherit;
        font-size: 1rem;
        line-height: 1;
        padding: 0 0.25rem;
        cursor: pointer;
        border-radius: 9999px;
        opacity: 0.7;
      }
      .symbol-chip-remove:hover {
        opacity: 1;
        background: rgba(0, 113, 227, 0.25);
      }
      /* Primary action in the grid's last column, on the inputs' baseline. */
      .run-btn {
        grid-column: -2 / -1;
        height: 32px;
        background: var(--accent);
        color: #fff;
        border: none;
        padding: 0 var(--space-4);
        border-radius: var(--radius-full);
        cursor: pointer;
        font-family: inherit;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .run-btn:hover:not(:disabled) {
        background: var(--accent-hover, var(--accent));
      }
      .run-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .status {
        padding: 0.75rem;
        opacity: 0.8;
        font-size: 0.9rem;
      }
      .status.error {
        color: #f66;
      }
      .status.hint code {
        background: rgba(255, 255, 255, 0.06);
        padding: 0.05rem 0.3rem;
        border-radius: 3px;
      }
      .window-meta {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        font-variant-numeric: tabular-nums;
      }

      /* Six tiles = one even row (auto-fit left OUTCOME MIX orphaned on a second row);
         three-by-two where the row is narrow or shares its width with the equity card. */
      .kpi-grid {
        display: grid;
        gap: var(--space-3);
        grid-template-columns: repeat(6, minmax(0, 1fr));
      }
      @media (max-width: 1200px) {
        .kpi-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
      .optimal-and-equity-grid:has(.equity-card) .kpi-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .kpi-grid--optimal {
        padding: var(--space-3);
        border: 1px dashed rgba(0, 113, 227, 0.5);
        border-radius: var(--radius-md);
        background: rgba(0, 113, 227, 0.04);
      }
      .optimal-banner {
        grid-column: 1 / -1;
        display: flex;
        align-items: baseline;
        gap: 0.6rem;
        padding: 0 0.25rem;
      }
      .optimal-banner-title {
        font-size: var(--text-xs);
        font-weight: 700;
        color: var(--accent);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .optimal-banner-sub {
        font-size: 0.78rem;
        opacity: 0.7;
      }
      .kpi--optimal {
        background: var(--bg-primary);
      }
      /* Same chrome as the shared app-metric-card tile. */
      .kpi {
        position: relative;
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        padding: var(--space-3) var(--space-4) var(--space-3) calc(var(--space-4) + 2px);
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        overflow: hidden;
      }
      .kpi::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        width: 3px;
        background: var(--text-tertiary);
        opacity: 0.3;
      }
      .kpi:has(.kpi-value.profit)::before {
        background: var(--profit);
        opacity: 0.9;
      }
      .kpi:has(.kpi-value.loss)::before {
        background: var(--loss);
        opacity: 0.9;
      }
      .kpi-label {
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-bottom: var(--space-1);
      }
      .kpi-value {
        font-size: clamp(var(--text-lg), 1.5vw, 24px);
        font-weight: var(--font-semibold);
        letter-spacing: -0.01em;
        line-height: 1.2;
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }
      .kpi-sub {
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      /* .profit / .loss colours defined below (theme-aware). */

      .signals-card,
      .equity-card,
      .breakdown-card,
      .heatmap-card,
      .analytics-card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        padding: 0.75rem 1rem;
      }
      /* Board chrome (drift-report family) for the result cards: title strip over a
         full-bleed table / padded chart. The equity card keeps its padded layout. */
      .breakdown-card,
      .analytics-card,
      .heatmap-card,
      .daily-breakdown-card,
      .signals-card {
        padding: 0;
        overflow: hidden;
      }
      .breakdown-card > header,
      .analytics-card > header,
      .heatmap-card > header,
      .daily-breakdown-card > header,
      .signals-card > h2 {
        margin: 0;
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .heatmap-chart,
      .daily-chart {
        margin: var(--space-2) var(--space-3) 0;
        width: auto;
      }
      .heatmap-hint,
      .metric-hint {
        margin: 0;
        padding: var(--space-2) var(--space-4) var(--space-3);
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .analytics-card > .metric-grid {
        padding: var(--space-3) var(--space-4) 0;
        margin: 0;
      }
      .breakdown-table th,
      .dist-table th,
      .signal-table th {
        background: var(--bg-primary);
        color: var(--text-tertiary);
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .breakdown-table th:first-child,
      .breakdown-table td:first-child,
      .dist-table th:first-child,
      .dist-table td:first-child,
      .signal-table th:first-child,
      .signal-table td:first-child {
        padding-left: var(--space-4);
      }
      .breakdown-table th:last-child,
      .breakdown-table td:last-child,
      .dist-table th:last-child,
      .dist-table td:last-child,
      .signal-table th:last-child,
      .signal-table td:last-child {
        padding-right: var(--space-4);
      }
      .breakdown-table tbody tr:hover td,
      .dist-table tbody tr:hover td {
        background: var(--bg-primary);
      }
      .analytics-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr) minmax(0, 1fr);
        gap: 1rem;
      }
      @media (max-width: 1100px) {
        .analytics-grid {
          grid-template-columns: 1fr;
        }
      }
      .analytics-header h2 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: 600;
      }
      .analytics-header small {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
        display: block;
        margin-top: 2px;
      }
      .dist-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .dist-table th,
      .dist-table td {
        text-align: left;
        padding: 7px var(--space-2);
        border-bottom: 1px solid var(--border);
      }
      .dist-table tbody tr:last-child td {
        border-bottom: none;
      }
      .dist-table th.num,
      .dist-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .bar-cell {
        width: 35%;
        min-width: 80px;
      }
      .dist-bar {
        height: 8px;
        background: var(--accent);
        border-radius: 4px;
        opacity: 0.6;
      }
      .dist-bar--loss {
        background: #c4290a;
      }
      .dist-bar--profit {
        background: #1f8a3d;
      }
      .metric-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem 1rem;
        margin-top: 0.5rem;
      }
      .metric {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .metric-label {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-tertiary);
        font-weight: 600;
      }
      .metric-value {
        font-size: var(--text-lg);
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .heatmap-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 1rem;
        flex-wrap: wrap;
        margin-bottom: 0.5rem;
      }
      .heatmap-header h2 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: 600;
      }
      .heatmap-header h2 small {
        font-weight: 400;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .heatmap-controls {
        display: flex;
        gap: 0.75rem;
      }
      .heatmap-control {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .heatmap-control span {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-tertiary);
        font-weight: 600;
      }
      .heatmap-control select {
        height: 32px;
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        padding: 0 10px;
        font-size: var(--text-sm);
        font-family: inherit;
      }
      .heatmap-chart {
        width: 100%;
        height: 380px;
      }
      /* ── Sweep + daily-breakdown 2-up grid ───────────────────────── */
      .sweep-and-daily-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(520px, 100%), 1fr));
        gap: var(--space-4);
      }
      .sweep-and-daily-grid > * {
        min-width: 0;
      }
      /* ── Optimal-scenario + Equity-curve 2-up grid ───────────────── */
      .optimal-and-equity-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(520px, 100%), 1fr));
        gap: var(--space-4);
      }
      .optimal-and-equity-grid > * {
        min-width: 0;
      }
      .daily-breakdown-card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
      }
      .daily-chart {
        width: 100%;
        height: 380px;
      }
      .daily-chart--empty {
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text-tertiary, #888);
        font-size: 0.85rem;
      }
      /* minmax(0, …): a wide breakdown table scrolls inside its card instead of pushing the
         third card past the page edge. */
      .breakdown-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--space-4);
        align-items: start;
      }
      /* By symbol gets the full row (nine columns, any number of pairs); direction and
         source share the row below — three-up clipped their Unrealized / PF columns. */
      .breakdown-grid > :first-child {
        grid-column: 1 / -1;
      }
      .breakdown-grid > * {
        min-width: 0;
        overflow-x: auto;
      }
      @media (max-width: 1100px) {
        .breakdown-grid {
          grid-template-columns: 1fr;
        }
      }
      .breakdown-header h2 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: 600;
      }
      .breakdown-header h2 small {
        font-weight: 400;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        margin-left: 0.35rem;
      }
      .breakdown-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .breakdown-table th,
      .breakdown-table td {
        text-align: left;
        padding: 8px var(--space-2);
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .breakdown-table th.num,
      .breakdown-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .breakdown-table td.key {
        font-weight: 600;
      }
      .breakdown-table tbody tr:last-child td {
        border-bottom: none;
      }
      .equity-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 1rem;
        flex-wrap: wrap;
        margin-bottom: 0.75rem;
      }
      .equity-header h2 {
        margin: 0;
        font-size: 1rem;
        font-weight: 600;
      }
      .equity-header h2 small {
        font-weight: 400;
        opacity: 0.7;
        margin-left: 0.5rem;
      }
      .equity-kpis {
        display: flex;
        gap: 1.5rem;
        flex-wrap: wrap;
      }
      .equity-kpi {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .equity-kpi-label {
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        opacity: 0.7;
        font-weight: 600;
      }
      .equity-kpi-value {
        font-size: 1.1rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .equity-kpi-value small {
        font-size: 0.75rem;
        opacity: 0.7;
        font-weight: 400;
        margin-left: 0.25rem;
      }
      .equity-kpi-hint {
        font-size: 0.7rem;
        opacity: 0.65;
        margin-top: 2px;
      }
      .equity-spark {
        width: 100%;
        height: 160px;
        display: block;
      }
      .equity-line {
        fill: none;
        stroke: var(--accent);
        stroke-width: 2;
        vector-effect: non-scaling-stroke;
      }
      .equity-baseline {
        fill: none;
        stroke: var(--text-tertiary);
        stroke-width: 1;
        stroke-dasharray: 4 4;
        vector-effect: non-scaling-stroke;
        opacity: 0.5;
      }
      .signals-card h2 {
        margin: 0 0 0.5rem 0;
        font-size: var(--text-base);
        font-weight: 600;
      }
      .signals-card small {
        font-weight: 400;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        margin-left: 0.5rem;
      }
      .table-scroll {
        overflow-x: auto;
        max-height: 60vh;
      }
      .signal-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .signal-table th,
      .signal-table td {
        padding: 7px var(--space-2);
        text-align: left;
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .signal-table th.num,
      .signal-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .signal-table tr.row--win td {
        background: rgba(48, 209, 88, 0.08);
      }
      .signal-table tr.row--loss td {
        background: rgba(255, 69, 58, 0.08);
      }
      .per-signal-load-more {
        padding: 0.6rem 0.8rem;
        text-align: center;
        font-size: 0.8rem;
        color: var(--text-tertiary, #888);
        border-top: 1px dashed var(--border);
      }

      .outcome-chip {
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 0.15rem 0.5rem;
        border-radius: 3px;
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-weight: 600;
      }
      .chip--tp {
        background: rgba(48, 209, 88, 0.18);
        color: #1f8a3d;
      }
      .chip--sl {
        background: rgba(255, 69, 58, 0.18);
        color: #c4290a;
      }
      .chip--early {
        background: rgba(255, 159, 10, 0.2);
        color: #9a5b00;
      }
      .chip--blocked {
        background: rgba(120, 120, 128, 0.16);
        color: #5b5b66;
      }
      .chip--exp {
        background: rgba(142, 142, 147, 0.18);
        color: var(--text-secondary);
      }
      .chip--unfilled {
        background: rgba(0, 113, 227, 0.15);
        color: #0071e3;
      }
      .profit {
        color: #1f8a3d;
      }
      .loss {
        color: #c4290a;
      }
      :host-context([data-theme='dark']) .chip--tp {
        color: #5dd47e;
      }
      :host-context([data-theme='dark']) .chip--sl {
        color: #ff8278;
      }
      :host-context([data-theme='dark']) .profit {
        color: #5dd47e;
      }
      :host-context([data-theme='dark']) .loss {
        color: #ff8278;
      }

      /* ── Signal row click affordance + chart modal ───────────────────── */
      .signal-table tr.signal-row {
        cursor: pointer;
        transition: background 0.1s ease;
      }
      /* Blocker-jump affordances: the reference in the MTG column is a real link, and the target
         row flashes so the eye lands on it after the smooth scroll. */
      .mtg-flat {
        opacity: 0.6;
        margin-left: 0.25rem;
      }
      .blocker-link {
        background: none;
        border: none;
        padding: 0;
        font: inherit;
        color: inherit;
        cursor: pointer;
        text-decoration: underline dotted;
      }
      .signal-row.row--flash {
        animation: sigFlash 2.4s ease-out;
      }
      @keyframes sigFlash {
        0%,
        60% {
          outline: 2px solid #0071e3;
          outline-offset: -2px;
        }
        100% {
          outline: 2px solid transparent;
        }
      }
      .signal-table tr.signal-row:hover td {
        background: var(--bg-tertiary);
      }
    `,
  ],
})
export class SignalSensitivityPageComponent implements OnInit {
  /** Profit factor: this analysis writes 999 for "no losing trades" — shown as "∞", never as a ratio. */
  protected readonly pf = (v: number | null | undefined): string =>
    fmtProfitFactor(v, 2, true, PF_SENSITIVITY_NO_LOSS);
  protected readonly pfTitle = (v: number | null | undefined): string =>
    profitFactorTitle(v, PF_SENSITIVITY_NO_LOSS);

  private readonly svc = inject(SignalSensitivityService);
  private readonly route = inject(ActivatedRoute);
  private readonly riskProfilesSvc = inject(RiskProfilesService);
  private readonly marketDataSvc = inject(MarketDataService);
  private readonly currencyPairsSvc = inject(CurrencyPairsService);
  private readonly llmSvc = inject(LlmService);
  private readonly themeSvc = inject(ThemeService);

  // ── Per-symbol shrinkage auto-config dialog ───────────────────────────
  // Opens after Analyse succeeds when the result includes at least one
  // PerSymbolBest row. The operator can uncheck rows or hit Cancel; Apply
  // posts each kept row as a pair of EngineConfig writes (TP + SL) under
  // Llm:SpotAnalysis*ShrinkagePerSymbol:SYMBOL. The engine reads these on
  // restart (see ISignalShrinkagePolicy resolution path).
  readonly autoConfigPicks = signal<SignalSensitivityPerSymbolBestDto[]>([]);
  /** Symbols the operator has chosen NOT to apply. Drives the checkbox state. */
  readonly autoConfigExcluded = signal<Set<string>>(new Set());
  readonly autoConfigApplying = signal(false);
  readonly autoConfigMessage = signal<string | null>(null);

  readonly sourcesAvail = SOURCES;
  readonly directionsAvail = ['Buy', 'Sell'] as const;
  readonly windows = WINDOW_OPTIONS;

  // ── Signal-chart modal state ───────────────────────────────────────────
  readonly selectedSignal = signal<AnalyzeSignalSensitivitySignalDto | null>(null);
  readonly chartLoading = signal(false);
  readonly chartError = signal<string | null>(null);
  readonly chartCandles = signal<CandleDto[]>([]);
  readonly echartsTheme = computed(() => (this.themeSvc.theme() === 'dark' ? 'dark' : ''));

  // Timeframe the operator picks from the chart toolbar. Default M5 because
  // the walker pins TP/SL touches to the smallest available timeframe bar,
  // so M5 candles render close to the exact bar the verdict was registered
  // on. M1 is included as the FINEST option: the walk itself runs on the
  // smallest timeframe present for the symbol (M1 when it exists), so when a
  // HITSL/HITTP verdict looks wrong against the M5 render, M1 shows the exact
  // wick the walker actually resolved on — the definitive check. H1 and above
  // hide intra-bar movement and make the exit dot look misaligned vs visible
  // price action; they stay one click away for macro context.
  readonly chartTimeframes: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
  readonly selectedTimeframe = signal<Timeframe>('M5');

  readonly windowDays = signal<number>(30);
  /**
   * Custom date-range overrides for the Window preset. When BOTH are set,
   * the analyse call uses them verbatim instead of `now − windowDays`.
   * The `datetime-local` inputs are entered in WAT (UTC+1); run() converts
   * them to the correct UTC instant before calling the API (see WAT_OFFSET_ISO).
   */
  readonly customFromDate = signal<string | null>(null);
  readonly customToDate = signal<string | null>(null);
  readonly customRangeActive = computed(() => !!this.customFromDate() && !!this.customToDate());
  /** True when the Window select is on "Custom range" — the only time From/To apply. */
  readonly customWindowSelected = computed(() => this.windowDays() === CUSTOM_WINDOW_DAYS);
  /** WAT (UTC+1) offset in the Angular `date` pipe's ±HHmm form, for the range echo. */
  readonly watOffset = '+0100';
  /** Symbols the operator has committed to filter on. Empty = all symbols. */
  readonly selectedSymbols = signal<string[]>([]);
  /** Live free-text input — committed to selectedSymbols on Enter / comma / blur. */
  readonly symbolInput = signal<string>('');
  /** Full list of tradable pair symbols loaded once at page init for the datalist. */
  readonly availableSymbols = signal<string[]>([]);
  readonly selectedSources = signal<string[]>(['SpotAnalysis']);
  readonly selectedDirections = signal<string[]>([]);
  /**
   * Data source for the walk: 'signals' = live TradeSignal rows (default),
   * 'recs' = PendingSignalRec (parked recs — includes Rejected/Expired that
   * never became signals). In 'recs' mode the "source" cohort groups by rec
   * State and the rec-state chips below filter the input set.
   */
  readonly dataSource = signal<'signals' | 'recs'>('signals');
  /** All parked-rec States for the recs-mode filter chips. */
  readonly recStateOptions = [
    'Parked',
    'Revalidating',
    'Approved',
    'Rejected',
    'Expired',
    'Canceled',
  ] as const;
  /** Selected rec States (empty = all states). */
  readonly selectedRecStates = signal<string[]>([]);
  readonly tpMultiplier = signal<number>(1.0);
  readonly slMultiplier = signal<number>(1.0);
  readonly sweepInput = signal<string>('0.5, 0.75, 1.0, 1.25, 1.5');
  /** Hours override for signal validity. null = use signal's persisted ExpiresAt. */
  /** Minimum signal confidence for cohort membership. null = no floor. Accepts 0–1 (fraction) or 1–100 (percent). */
  readonly minConfidence = signal<number | null>(null);
  /** Early-exit simulation: cut at this adverse excursion (R of SL distance). null = rule off. */
  readonly earlyExitAdverseR = signal<number | null>(null);
  /** Early-exit "went green" exemption: once MFE ≥ this (R), the cut is disarmed. */
  readonly earlyExitMfeGuardR = signal<number | null>(0.2);
  /** Auto direction-bias simulation (mirrors DirectionBiasAutoWorker). */
  readonly autoDirectionBias = signal<boolean>(false);
  /** Rolling-expectancy lookback for the auto-bias simulation, hours. */
  readonly autoBiasLookbackHours = signal<number | null>(24);
  /** Thesis-flip exit: close when a later opposite-direction signal appears on the symbol. */
  readonly exitOnOppositeSignal = signal<boolean>(false);
  /** Confidence floor for the opposite signal. null/0 = any. */
  readonly oppositeSignalMinConfidence = signal<number | null>(null);

  /** Normalises the min-confidence input to the 0–1 scale (70 → 0.70); null/0 → undefined (no floor). */
  private normalizedMinConfidence(): number | undefined {
    const raw = this.minConfidence();
    if (!raw || raw <= 0) return undefined;
    const asFraction = raw > 1 ? raw / 100 : raw;
    return Math.min(asFraction, 1);
  }
  readonly riskProfileId = signal<number | null>(null);
  readonly startingBalance = signal<number>(10000);

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly result = signal<AnalyzeSignalSensitivityResultDto | null>(null);
  /** True when the result on screen is the default analysis run on open, not one the operator asked for. */
  readonly autoRan = signal(false);

  /**
   * Handle on the martingale simulator so the per-signal table can show each trade's ladder
   * columns (stake, depth, simulated P&L). Reads the component's own computed state rather than
   * duplicating the simulation — one model, two views of it.
   */
  private readonly mgSim = viewChild(MartingaleSimulatorComponent);
  /** The replayed signals as ladder trades (re-derived whenever the TP/SL multipliers change). */
  protected readonly mgTrades = computed(() => ladderTradesFromSensitivity(this.result()));
  protected readonly mgTradeMap = computed(() => this.mgSim()?.tradeBySignalId() ?? null);
  protected readonly mgSkipReasons = computed(() => this.mgSim()?.skipReasonBySignalId() ?? null);
  /** Running-ledger columns are opt-in — the table is already wide. */
  protected readonly mgCumulative = computed(
    () => !!this.mgTradeMap() && !!this.mgSim()?.showCumulative(),
  );
  readonly riskProfiles = signal<RiskProfileDto[]>([]);

  /**
   * Lazy-load cursor for the per-signal outcomes table.  Starts at
   * PerSignalChunkSize; the IntersectionObserver below bumps it by
   * PerSignalChunkSize every time the sentinel scrolls into view.
   * Reset on every analyse run so a fresh response always starts at
   * the first chunk.
   */
  private static readonly PerSignalChunkSize = 100;
  readonly visibleSignalCount = signal<number>(SignalSensitivityPageComponent.PerSignalChunkSize);
  /** Row briefly highlighted after a blocker-link jump. */
  readonly flashSignalId = signal<number | null>(null);

  /**
   * Stream the table far enough to include the given signal, scroll to it and flash it. Exists
   * because the martingale panel can name a blocker that sits beyond the lazily-rendered chunk —
   * a reference the operator cannot follow is worse than none.
   */
  revealSignal(signalId: number): void {
    const r = this.result();
    if (!r?.signals?.length) return;
    const idx = r.signals.findIndex((x) => x.signalId === signalId);
    if (idx < 0) return;
    if (idx >= this.visibleSignalCount()) this.visibleSignalCount.set(idx + 10);
    // Let the new rows render before scrolling to one of them.
    setTimeout(() => {
      document
        .getElementById('sig-row-' + signalId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      this.flashSignalId.set(signalId);
      setTimeout(() => this.flashSignalId.set(null), 2400);
    }, 60);
  }

  readonly visibleSignals = computed(() => {
    const r = this.result();
    if (!r?.signals?.length) return [];
    return r.signals.slice(0, this.visibleSignalCount());
  });
  readonly canLoadMoreSignals = computed(() => {
    const r = this.result();
    if (!r?.signals?.length) return false;
    return this.visibleSignalCount() < r.signals.length;
  });
  private perSignalLoadMoreObserver: IntersectionObserver | null = null;

  /**
   * Rewires an IntersectionObserver on the per-signal table's sentinel
   * element every time the result signal changes.  When the sentinel
   * scrolls into view (with a 300 px lead so the next chunk renders
   * before the operator hits the bottom), bumps the visible count by
   * one chunk.  Reads result() inside the observer callback rather than
   * closing over `r` so a stale capture can't tick after the operator
   * re-analyses.
   */
  private readonly _wirePerSignalLoadMore = effect(() => {
    const r = this.result();
    // Tear down whatever the previous render set up.
    this.perSignalLoadMoreObserver?.disconnect();
    this.perSignalLoadMoreObserver = null;
    if (!r?.signals?.length) return;
    queueMicrotask(() => {
      const sentinel = document.getElementById('per-signal-load-more-sentinel');
      if (!sentinel) return;
      this.perSignalLoadMoreObserver = new IntersectionObserver(
        (entries) => {
          if (!entries[0]?.isIntersecting) return;
          const total = this.result()?.signals?.length ?? 0;
          this.visibleSignalCount.update((n) =>
            Math.min(n + SignalSensitivityPageComponent.PerSignalChunkSize, total),
          );
        },
        { rootMargin: '300px' },
      );
      this.perSignalLoadMoreObserver.observe(sentinel);
    });
  });

  /** Ensure the observer is disconnected if the component is destroyed. */
  private readonly _cleanupPerSignalObserver = inject(DestroyRef).onDestroy(() => {
    this.perSignalLoadMoreObserver?.disconnect();
    this.perSignalLoadMoreObserver = null;
  });

  /** Metric the operator wants the heatmap to colour by. */
  readonly heatmapMetric = signal<
    'realizedPnL' | 'sumPnL' | 'winRatePct' | 'profitFactor' | 'expectancy'
  >('realizedPnL');

  /**
   * Cohort KPIs in the "optimal per-symbol" scenario — each symbol uses
   * its own best (TP×, SL×) cell from the heatmap instead of a single
   * cohort-wide pair. Win-rate and profit-factor are re-derived from
   * summed wins/losses (averaging would be wrong). Returns null when
   * the cohort had no signals.
   */
  readonly optimalAggregate = computed(() => {
    const picks = this.result()?.perSymbolBest ?? [];
    if (!picks.length) return null;
    let realizedPnL = 0;
    let unrealizedPnL = 0;
    let winCount = 0;
    let lossCount = 0;
    let expiredCount = 0;
    let entryNotReachedCount = 0;
    let noCandlesCount = 0;
    let walkable = 0;
    let hitTpCount = 0;
    let hitSlCount = 0;
    let sumWinPnL = 0;
    let sumLossPnL = 0;
    for (const p of picks) {
      const a = p.aggregate;
      realizedPnL += a.realizedPnL ?? 0;
      unrealizedPnL += a.unrealizedPnL ?? 0;
      winCount += a.winCount ?? 0;
      lossCount += a.lossCount ?? 0;
      expiredCount += a.expiredCount ?? 0;
      entryNotReachedCount += a.entryNotReachedCount ?? 0;
      noCandlesCount += a.noCandlesCount ?? 0;
      walkable += a.walkable ?? 0;
      hitTpCount += a.hitTpCount ?? 0;
      hitSlCount += a.hitSlCount ?? 0;
      // avgWinPnL × winCount reconstructs sumWinPnL — the backend doesn't
      // ship the sums directly. Same for losses.
      sumWinPnL += (a.avgWinPnL ?? 0) * (a.winCount ?? 0);
      sumLossPnL += (a.avgLossPnL ?? 0) * (a.lossCount ?? 0);
    }
    const resolved = winCount + lossCount;
    const winRatePct = resolved > 0 ? (100 * winCount) / resolved : 0;
    const avgWinPnL = winCount > 0 ? sumWinPnL / winCount : 0;
    const avgLossPnL = lossCount > 0 ? sumLossPnL / lossCount : 0;
    const profitFactor =
      sumLossPnL < 0 ? sumWinPnL / Math.abs(sumLossPnL) : sumWinPnL > 0 ? 999 : 0;
    return {
      realizedPnL,
      unrealizedPnL,
      sumPnL: realizedPnL + unrealizedPnL,
      winCount,
      lossCount,
      expiredCount,
      entryNotReachedCount,
      noCandlesCount,
      walkable,
      hitTpCount,
      hitSlCount,
      winRatePct,
      avgWinPnL,
      avgLossPnL,
      profitFactor,
      symbolCount: picks.length,
    };
  });

  /** SVG viewBox spanning the equity curve. Computed so the sparkline renders
   *  with consistent y-padding regardless of absolute balance magnitudes. */
  readonly equityViewBox = computed(() => {
    const pts = this.result()?.equityCurve ?? [];
    if (pts.length < 2) return '0 0 100 100';
    const xs = pts.map((_, i) => i);
    const ys = pts.map((p) => p.balance);
    const minY = Math.min(...ys, this.result()?.startingBalance ?? 0);
    const maxY = Math.max(...ys, this.result()?.startingBalance ?? 0);
    const pad = Math.max((maxY - minY) * 0.1, 1);
    const w = Math.max(xs.length - 1, 1);
    return `0 ${minY - pad} ${w} ${maxY - minY + 2 * pad}`;
  });

  /** Points string for the equity polyline. SVG y-axis is flipped — we render
   *  high balance UP, so we invert with maxY + (range - currentY). */
  readonly equityLinePoints = computed(() => {
    const r = this.result();
    if (!r || r.equityCurve.length < 2) return '';
    const ys = r.equityCurve.map((p) => p.balance);
    const minY = Math.min(...ys, r.startingBalance ?? 0);
    const maxY = Math.max(...ys, r.startingBalance ?? 0);
    const pad = Math.max((maxY - minY) * 0.1, 1);
    const flip = (y: number) => maxY + pad - (y - (minY - pad));
    return r.equityCurve.map((p, i) => `${i},${flip(p.balance)}`).join(' ');
  });

  /** Max bucket count across hold-time buckets — for percent-width sizing of bars. */
  readonly maxHoldCount = computed(() => {
    const buckets = this.result()?.holdTimeBuckets ?? [];
    return Math.max(1, ...buckets.map((b) => b.count));
  });

  /** Max bucket count across R-multiple buckets. */
  readonly maxRCount = computed(() => {
    const buckets = this.result()?.rMultipleBuckets ?? [];
    return Math.max(1, ...buckets.map((b) => b.count));
  });

  /**
   * Per-day rollup of the result's per-signal outcomes, bucketed by the
   * signal's GeneratedAt UTC date (YYYY-MM-DD).  Powers the "Daily
   * breakdown" bar chart beside the TP × SL heatmap.  Net P&L counts
   * every closed signal; wins count only HitTP outcomes.
   */
  readonly dailyBreakdown = computed(() => {
    const r = this.result();
    if (!r?.signals?.length)
      return [] as Array<{
        date: string;
        pnl: number;
        wins: number;
        losses: number;
        total: number;
      }>;
    const map = new Map<string, { pnl: number; wins: number; losses: number; total: number }>();
    for (const s of r.signals) {
      if (!s.generatedAt) continue;
      const date = s.generatedAt.slice(0, 10); // YYYY-MM-DD UTC
      const entry = map.get(date) ?? { pnl: 0, wins: 0, losses: 0, total: 0 };
      entry.pnl += s.scenarioPnL ?? 0;
      if (s.outcome === 'HitTP') entry.wins += 1;
      else if (s.outcome === 'HitSL') entry.losses += 1;
      entry.total += 1;
      map.set(date, entry);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, ...v }));
  });

  /**
   * ECharts options for the Daily breakdown bar chart.  Dual-axis:
   * P&L $ on the left (red/green by sign), Win count on the right
   * (blue).  Same height as the heatmap so the two cards sit aligned.
   */
  readonly dailyChartOptions = computed<EChartsOption | null>(() => {
    const days = this.dailyBreakdown();
    if (!days.length) return null;
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      // Legend below the plot: top-right it sat on the right axis' "W / L" name.
      legend: {
        data: ['Net P&L', 'Wins', 'Losses'],
        bottom: 0,
        left: 'center',
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { fontSize: 11 },
      },
      grid: { left: 56, right: 44, top: 34, bottom: 56 },
      xAxis: {
        type: 'category',
        data: days.map((d) => d.date),
        axisLabel: {
          fontSize: 10,
          // MM-DD on every label so the row stays readable
          formatter: (v: string) => (v.length >= 10 ? v.slice(5) : v),
        },
      },
      yAxis: [
        {
          type: 'value',
          name: 'P&L $',
          position: 'left',
          nameTextStyle: { fontSize: 10 },
          splitLine: { lineStyle: { type: 'dashed', opacity: 0.5 } },
          axisLabel: {
            fontSize: 10,
            formatter: (v: number) =>
              v >= 1000 || v <= -1000 ? `${(v / 1000).toFixed(1)}k` : v.toString(),
          },
        },
        {
          type: 'value',
          name: 'W / L',
          position: 'right',
          minInterval: 1,
          nameTextStyle: { fontSize: 10 },
          axisLabel: { fontSize: 10 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'Net P&L',
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 22,
          barGap: '15%',
          itemStyle: { color: '#34c759', borderRadius: [2, 2, 0, 0] },
          data: days.map((d) => ({
            value: Math.round(d.pnl * 100) / 100,
            itemStyle: { color: d.pnl >= 0 ? '#34c759' : '#ff3b30' },
          })),
        },
        {
          name: 'Wins',
          type: 'bar',
          yAxisIndex: 1,
          barMaxWidth: 14,
          data: days.map((d) => d.wins),
          itemStyle: { color: '#4a8cff', opacity: 0.85, borderRadius: [2, 2, 0, 0] },
        },
        {
          name: 'Losses',
          type: 'bar',
          yAxisIndex: 1,
          barMaxWidth: 14,
          data: days.map((d) => d.losses),
          // Orange, not red: the red net-P&L bars beside them read as the same series.
          itemStyle: { color: '#ff9500', opacity: 0.85, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  });

  /** Percent of the widest bar — used for inline distribution bars. */
  distPct(count: number, max: number): number {
    return max > 0 ? (count / max) * 100 : 0;
  }

  /** R-multiple bucket count as percentage of all R-classified signals. */
  rBucketPct(count: number): number {
    const total = (this.result()?.rMultipleBuckets ?? []).reduce((sum, b) => sum + b.count, 0);
    return total > 0 ? (count / total) * 100 : 0;
  }

  /** Human-readable label for the metric the heatmap is colouring by. */
  readonly heatmapMetricLabel = computed(() => {
    switch (this.heatmapMetric()) {
      case 'realizedPnL':
        return 'Realized P&L';
      case 'sumPnL':
        return 'Total P&L (Realized + Unrealized)';
      case 'winRatePct':
        return 'Win rate %';
      case 'profitFactor':
        return 'Profit factor';
      case 'expectancy':
        return 'Expectancy / signal';
    }
  });

  /** Extract the scalar value the heatmap should colour by for a given cell. */
  private heatmapCellValue(cell: SignalSensitivityHeatmapCellDto): number {
    const a = cell.aggregate;
    switch (this.heatmapMetric()) {
      case 'realizedPnL':
        return a.realizedPnL ?? 0;
      case 'sumPnL':
        return a.sumPnL ?? 0;
      case 'winRatePct':
        return a.winRatePct ?? 0;
      case 'profitFactor':
        // Cap at 5 for colouring — the backend returns 999 sentinel for
        // no-loss cohorts, which would saturate the scale.
        return Math.min(a.profitFactor ?? 0, 5);
      case 'expectancy': {
        const resolved = (a.winCount ?? 0) + (a.lossCount ?? 0);
        return resolved > 0 ? (a.realizedPnL ?? 0) / resolved : 0;
      }
    }
  }

  /** ECharts heatmap config. Diverging colour scale centred on zero so
   *  loss cells go red, profit cells go green. Active cell is marked. */
  readonly heatmapOptions = computed<EChartsOption | null>(() => {
    const r = this.result();
    if (!r || !r.heatmap?.length) return null;

    // ECharts heatmap wants [xIndex, yIndex, value] triples. We use SL as
    // x-axis and TP as y-axis (matches operator convention of plotting risk
    // horizontally).
    const slAxis = r.slSweepAxis ?? [];
    const tpAxis = r.tpSweepAxis ?? [];
    const slIdx = new Map(slAxis.map((v, i) => [v, i]));
    const tpIdx = new Map(tpAxis.map((v, i) => [v, i]));

    const data = r.heatmap.map((c) => [
      slIdx.get(c.slMultiplier) ?? 0,
      tpIdx.get(c.tpMultiplier) ?? 0,
      this.heatmapCellValue(c),
    ]);
    const values = data.map((d) => d[2] as number);
    const minV = Math.min(...values, 0);
    const maxV = Math.max(...values, 0);
    const absMax = Math.max(Math.abs(minV), Math.abs(maxV), 1);

    // Highlight the operator's active cell with a markPoint.
    const activeSlIdx = slIdx.get(r.slMultiplier) ?? -1;
    const activeTpIdx = tpIdx.get(r.tpMultiplier) ?? -1;

    return <EChartsOption>{
      animation: false,
      tooltip: {
        position: 'top',
        formatter: (params: any) => {
          const [sx, ty] = params.value as [number, number, number];
          const cell = r.heatmap.find(
            (c) =>
              (slIdx.get(c.slMultiplier) ?? -1) === sx && (tpIdx.get(c.tpMultiplier) ?? -1) === ty,
          );
          if (!cell) return '';
          const a = cell.aggregate;
          const fmt = (n: number) => (n == null ? '—' : n.toFixed(2));
          const cur = (n: number) => (n == null ? '—' : '$' + n.toFixed(0));
          return `
            <b>TP×${cell.tpMultiplier} · SL×${cell.slMultiplier}</b><br/>
            Win rate: ${fmt(a.winRatePct)}% (${a.winCount}/${a.lossCount})<br/>
            Realized: ${cur(a.realizedPnL)}<br/>
            Unrealized: ${cur(a.unrealizedPnL)}<br/>
            Profit factor: ${this.pf(a.profitFactor)}<br/>
            Walkable: ${a.walkable} · Open: ${a.expiredCount}
          `;
        },
      },
      // Bottom room for the SL axis name AND the colour scale under it — at 60 the
      // scale's end labels sat on the axis labels and hid the "SL ×" name.
      grid: { left: 60, right: 30, top: 24, bottom: 92, containLabel: true },
      xAxis: {
        type: 'category',
        name: 'SL ×',
        nameLocation: 'middle',
        nameGap: 30,
        data: slAxis.map((v) => v.toString()),
        splitArea: { show: true },
      },
      yAxis: {
        type: 'category',
        name: 'TP ×',
        nameLocation: 'middle',
        nameGap: 40,
        data: tpAxis.map((v) => v.toString()),
        splitArea: { show: true },
      },
      visualMap: {
        min: -absMax,
        max: absMax,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemHeight: 160,
        itemWidth: 10,
        textStyle: { fontSize: 10 },
        // Diverging red-white-green palette (matches profit/loss conventions).
        inRange: { color: ['#c4290a', '#f1eee5', '#1f8a3d'] },
      },
      series: [
        {
          name: this.heatmapMetricLabel(),
          type: 'heatmap',
          data,
          label: {
            show: true,
            formatter: (params: any) => {
              const v = params.value[2] as number;
              if (this.heatmapMetric() === 'winRatePct') return v.toFixed(0) + '%';
              // The colour value is capped at 5; the label shows the cell's own profit factor ("∞" = no losses).
              if (this.heatmapMetric() === 'profitFactor')
                return this.pf(r.heatmap[params.dataIndex]?.aggregate.profitFactor ?? v);
              return Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : v.toFixed(0);
            },
            fontSize: 10,
          },
          emphasis: { itemStyle: { borderColor: '#000', borderWidth: 2 } },
          markPoint:
            activeSlIdx >= 0 && activeTpIdx >= 0
              ? {
                  symbol: 'pin',
                  symbolSize: 28,
                  itemStyle: { color: '#0071e3' },
                  label: {
                    show: true,
                    formatter: '★',
                    color: '#ffffff',
                    fontSize: 12,
                  },
                  data: [{ coord: [activeSlIdx, activeTpIdx] }],
                }
              : undefined,
        },
      ],
    };
  });

  /** Horizontal baseline at the starting-balance level (visual reference). */
  readonly equityBaselinePoints = computed(() => {
    const r = this.result();
    if (!r || r.equityCurve.length < 2 || r.startingBalance == null) return '';
    const ys = r.equityCurve.map((p) => p.balance);
    const minY = Math.min(...ys, r.startingBalance);
    const maxY = Math.max(...ys, r.startingBalance);
    const pad = Math.max((maxY - minY) * 0.1, 1);
    const flip = (y: number) => maxY + pad - (y - (minY - pad));
    const yBase = flip(r.startingBalance);
    return `0,${yBase} ${r.equityCurve.length - 1},${yBase}`;
  });

  ngOnInit() {
    // Deep-link from the Parked Recs cockpit: ?source=parked pre-selects the
    // parked-recs data source (optionally &recStates=Rejected,Expired) so the
    // operator lands ready to run the walk over recs.
    const qp = this.route.snapshot.queryParamMap;
    if (qp.get('source') === 'parked') {
      this.dataSource.set('recs');
      const states = qp.get('recStates');
      if (states) {
        const valid = new Set<string>(this.recStateOptions);
        this.selectedRecStates.set(
          states
            .split(',')
            .map((s) => s.trim())
            .filter((s) => valid.has(s)),
        );
      }
      const syms = qp.get('symbols');
      if (syms) {
        this.selectedSymbols.set(
          syms
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter((s) => s.length > 0),
        );
      }
    }

    // Load risk profiles for the dropdown — wide page size since the profile
    // catalogue is small (operator-curated). Failure is non-fatal: the
    // dropdown stays empty and the operator can still run sweep-only mode.
    this.riskProfilesSvc
      .list({ currentPage: 1, itemCountPerPage: 200 })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.status && res.data?.data) {
          this.riskProfiles.set(res.data.data);
        }
      });

    // Load the full active-pair catalogue for the Symbols multi-select
    // datalist. Same failure posture as risk profiles — if the call fails,
    // the operator can still free-type symbols (datalist autocomplete just
    // shows no suggestions). Page size is generous because the catalogue
    // is bounded (~20-50 pairs in practice).
    this.currencyPairsSvc
      .list({ currentPage: 1, itemCountPerPage: 500 })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.status && res.data?.data) {
          const symbols = res.data.data
            .filter((p) => p.isActive && !!p.symbol)
            .map((p) => p.symbol!.toUpperCase())
            .sort();
          this.availableSymbols.set(symbols);
        }
      });

    // Open on real figures: run the analysis once with the defaults (or the deep link's filters).
    // It is a read-only replay (~2 s for 30 days); the best-cell dialog stays closed for it.
    this.run({ auto: true });
  }

  toggleSource(s: string) {
    const current = this.selectedSources();
    this.selectedSources.set(
      current.includes(s) ? current.filter((x) => x !== s) : [...current, s],
    );
  }

  toggleDirection(d: string) {
    const current = this.selectedDirections();
    this.selectedDirections.set(
      current.includes(d) ? current.filter((x) => x !== d) : [...current, d],
    );
  }

  setDataSource(src: 'signals' | 'recs') {
    this.dataSource.set(src);
  }

  toggleRecState(s: string) {
    const current = this.selectedRecStates();
    this.selectedRecStates.set(
      current.includes(s) ? current.filter((x) => x !== s) : [...current, s],
    );
  }

  /**
   * Commit whatever's in the input box to the selected-chip list. Accepts
   * comma-separated lists too, so an operator can paste
   * "NZDUSD, USDCAD, USDJPY" and get three chips at once. Case-normalises
   * to upper and de-duplicates against already-selected entries.
   */
  commitSymbolInput() {
    const raw = this.symbolInput().trim();
    if (!raw) return;
    const tokens = raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.length > 0);
    if (tokens.length === 0) {
      this.symbolInput.set('');
      return;
    }
    const current = this.selectedSymbols();
    const merged = [...current];
    for (const t of tokens) if (!merged.includes(t)) merged.push(t);
    this.selectedSymbols.set(merged);
    this.symbolInput.set('');
  }

  removeSymbol(symbol: string) {
    this.selectedSymbols.set(this.selectedSymbols().filter((s) => s !== symbol));
  }

  /**
   * Now formatted as a `YYYY-MM-DDTHH:mm` string in WAT (West Africa Time,
   * UTC+1, no DST).  Used to cap the From/To max attribute (can't pick a
   * future moment).  The picker is operated in WAT (its raw value is
   * interpreted as WAT at submit time, see run()), so the cap is WAT too.
   * WAT wall-clock = UTC + 1h; add the offset then read UTC components.
   */
  nowWatDateTime(): string {
    const d = new Date(Date.now() + WAT_OFFSET_MINUTES * 60_000);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return (
      `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
      `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
    );
  }

  /** Reset both custom-range inputs back to null so the Window preset re-applies. */
  clearCustomRange(): void {
    this.customFromDate.set(null);
    this.customToDate.set(null);
  }

  /**
   * Hours between the signal's GeneratedAt and the resolving TP / SL hit.
   * Returns '—' for outcomes that don't represent a TP/SL resolution
   * (Open, EntryNotReached, NoCandles) since "time to resolution" is
   * only meaningful when the position actually closed at a barrier.
   * Renders to one decimal place.
   */
  resolveHours(s: AnalyzeSignalSensitivitySignalDto): string {
    if (s.outcome !== 'HitTP' && s.outcome !== 'HitSL') return '—';
    if (!s.exitAt || !s.generatedAt) return '—';
    const exitMs = new Date(s.exitAt).getTime();
    const genMs = new Date(s.generatedAt).getTime();
    if (!Number.isFinite(exitMs) || !Number.isFinite(genMs)) return '—';
    const hours = (exitMs - genMs) / 3_600_000;
    if (hours < 0) return '—';
    return hours.toFixed(1);
  }

  /** `auto` = the default analysis the page runs on open: no best-cell dialog pops up. */
  run(opts: { auto?: boolean } = {}) {
    if (this.loading()) return;
    this.autoRan.set(!!opts.auto);
    this.loading.set(true);
    this.errorMessage.set(null);

    // Custom range overrides the Window preset when BOTH timestamps are
    // set.  `datetime-local` inputs produce `YYYY-MM-DDTHH:mm` strings
    // with no zone suffix; the operator enters them in WAT (West Africa
    // Time, UTC+1, no DST).  Append ':00+01:00' so the parser reads the
    // value as WAT and yields the correct UTC instant — picking "14:30"
    // means 14:30 WAT = 13:30 UTC.  The API still receives UTC (toISOString).
    const now = new Date();
    let fromUtc: Date;
    let toUtc: Date;
    const cf = this.customFromDate();
    const ct = this.customToDate();
    if (this.customWindowSelected() && cf && ct) {
      fromUtc = new Date(cf + ':00' + WAT_OFFSET_ISO);
      toUtc = new Date(ct + ':00' + WAT_OFFSET_ISO);
    } else {
      // "Custom range" with an incomplete picker pair falls back to the default
      // preset rather than a zero-length window (fromUtc === now → no signals).
      const days = this.customWindowSelected() ? DEFAULT_WINDOW_DAYS : this.windowDays();
      toUtc = now;
      fromUtc = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    }

    const sweep = this.sweepInput()
      .split(',')
      .map((v) => parseFloat(v.trim()))
      .filter((n) => !isNaN(n) && n > 0);

    const riskProfileId = this.riskProfileId();
    const startingBalance = riskProfileId !== null ? this.startingBalance() : undefined;

    // If the operator left text in the input box without committing it (no
    // Enter / comma / blur), flush it into the selected list first so we
    // don't silently drop their last symbol.
    if (this.symbolInput().trim().length > 0) this.commitSymbolInput();
    const symbolList = this.selectedSymbols();

    const recsMode = this.dataSource() === 'recs';
    this.svc
      .analyze({
        // Parked-recs mode sources rows from PendingSignalRec; the TradeSignal
        // `sources` filter doesn't apply there (rec State is the cohort).
        analyzePendingRecs: recsMode || undefined,
        recStates:
          recsMode && this.selectedRecStates().length ? this.selectedRecStates() : undefined,
        sources: !recsMode && this.selectedSources().length ? this.selectedSources() : undefined,
        symbols: symbolList.length ? symbolList : undefined,
        directions: this.selectedDirections().length ? this.selectedDirections() : undefined,
        fromUtc: fromUtc.toISOString(),
        toUtc: toUtc.toISOString(),
        tpMultiplier: this.tpMultiplier(),
        slMultiplier: this.slMultiplier(),
        tpSweepValues: sweep.length ? sweep : undefined,
        // 0 = no cap; the engine clamps to its hard ceiling (10k).  The
        // client renders in 100-row chunks via IntersectionObserver below,
        // so the full payload streams up but the DOM stays cheap.
        signalDetailCap: 0,
        riskProfileId: riskProfileId ?? undefined,
        startingBalance,
        // Confidence floor for cohort membership. Empty/0 → omit (no floor).
        // Percent-scale input normalises client-side too (70 → 0.70) so the
        // request reads unambiguously in logs; the server applies the same rule.
        minConfidence: this.normalizedMinConfidence(),
        // Signal-level early-exit simulation. Blank threshold → rule off.
        earlyExitAdverseR:
          this.earlyExitAdverseR() && this.earlyExitAdverseR()! > 0
            ? this.earlyExitAdverseR()!
            : undefined,
        earlyExitMfeGuardR:
          this.earlyExitAdverseR() && this.earlyExitAdverseR()! > 0
            ? Math.max(this.earlyExitMfeGuardR() ?? 0, 0)
            : undefined,
        // Auto direction-bias simulation (worker-parity defaults except lookback).
        autoDirectionBias: this.autoDirectionBias() || undefined,
        autoBiasLookbackHours:
          this.autoDirectionBias() && (this.autoBiasLookbackHours() ?? 0) >= 4
            ? Math.trunc(this.autoBiasLookbackHours()!)
            : undefined,
        // Thesis-flip exit: analyser contradiction closes the signal.
        exitOnOppositeSignal: this.exitOnOppositeSignal() || undefined,
        oppositeSignalMinConfidence:
          this.exitOnOppositeSignal() && (this.oppositeSignalMinConfidence() ?? 0) > 0
            ? this.oppositeSignalMinConfidence()!
            : undefined,
      })
      .pipe(
        catchError((err) => {
          this.errorMessage.set(describeError(err, 'Sensitivity query failed.'));
          return of(null);
        }),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (res?.status && res.data) {
          // Reset the lazy-load cursor BEFORE setting the result so the
          // effect that wires the observer sees a fresh count + new data.
          this.visibleSignalCount.set(SignalSensitivityPageComponent.PerSignalChunkSize);
          this.result.set(res.data);
          // Surface the per-symbol best-cell picks for confirmation. The
          // dialog stays closed when the cohort had no signals (the picks
          // array is empty in that case).
          if (!opts.auto) this.openAutoConfigDialog(res.data.perSymbolBest ?? []);
        } else if (res && !res.status)
          this.errorMessage.set(res.message ?? 'Query returned failure.');
      });
  }

  // ── Per-symbol shrinkage auto-config ─────────────────────────────────

  /**
   * Open the auto-config confirmation dialog. Pre-selects every symbol
   * that produced at least one walkable signal in the cohort — symbols
   * with zero walkable rows still appear (with the checkbox unchecked
   * by default) so the operator can opt them in if they want.
   */
  openAutoConfigDialog(picks: SignalSensitivityPerSymbolBestDto[]) {
    if (!picks.length) {
      this.autoConfigPicks.set([]);
      this.autoConfigExcluded.set(new Set());
      return;
    }
    this.autoConfigPicks.set(picks);
    this.autoConfigMessage.set(null);
    // Default-exclude any symbol with zero walkable signals — the "best"
    // cell for those is arbitrary (all zero P&L). The operator can re-tick
    // them in the dialog if they want to write the row anyway.
    const excluded = new Set(picks.filter((p) => p.walkable === 0).map((p) => p.symbol));
    this.autoConfigExcluded.set(excluded);
  }

  isAutoConfigApplied(symbol: string): boolean {
    return !this.autoConfigExcluded().has(symbol);
  }

  toggleAutoConfigSymbol(symbol: string) {
    const current = new Set(this.autoConfigExcluded());
    if (current.has(symbol)) current.delete(symbol);
    else current.add(symbol);
    this.autoConfigExcluded.set(current);
  }

  /** How many of the picked rows are currently selected to write. */
  readonly autoConfigSelectedCount = computed(
    () => this.autoConfigPicks().filter((p) => !this.autoConfigExcluded().has(p.symbol)).length,
  );

  /** Close the dialog without writing. Picks stay accessible via a future re-open. */
  cancelAutoConfig() {
    // Closing mid-write would hide the outcome of a live-config change.
    if (this.autoConfigApplying()) return;
    this.autoConfigPicks.set([]);
    this.autoConfigExcluded.set(new Set());
    this.autoConfigMessage.set(null);
  }

  /**
   * Persist the selected per-symbol shrinkage picks. The server writes the
   * raw heatmap multipliers verbatim as the new live shrinkage values for
   * each picked symbol — because the sensitivity walker is decoupled from
   * the live shrinkage policy, the multiplier IS the value live trading
   * should use to match the picked scenario.
   *
   * Re-clicking Analyse after Apply produces the SAME KPIs because the
   * walker doesn't read live shrinkage; it walks original × form-multiplier.
   * No form reset needed.
   */
  applyAutoConfig() {
    if (this.autoConfigApplying()) return;
    const picks = this.autoConfigPicks().filter((p) => !this.autoConfigExcluded().has(p.symbol));
    if (!picks.length) return;
    const payload = picks.map((p) => ({
      symbol: p.symbol,
      pickedTpMultiplier: p.bestTpMultiplier,
      pickedSlMultiplier: p.bestSlMultiplier,
    }));
    this.autoConfigApplying.set(true);
    this.autoConfigMessage.set(null);
    this.llmSvc
      .applyPerSymbolShrinkage(payload)
      .pipe(
        catchError((err) => {
          this.autoConfigMessage.set(describeError(err, 'Apply failed.'));
          return of(null);
        }),
      )
      .subscribe((res) => {
        this.autoConfigApplying.set(false);
        if (!res) return;
        if (res.status && res.data) {
          const clamped = res.data.rows.filter((r) => r.tpClamped).length;
          const clampNote = clamped > 0 ? ` (${clamped} TP capped at 1.0)` : '';
          this.autoConfigMessage.set(
            `Applied ${res.data.rows.length} symbol(s)${clampNote} — live shrinkage updated.`,
          );
          setTimeout(() => this.cancelAutoConfig(), 2500);
        } else if (!res.status) {
          this.autoConfigMessage.set(res.message ?? 'Apply failed.');
        }
      });
  }

  /**
   * Open the chart modal for a signal. Default timeframe is M5 so the
   * exit dot lands on the exact bar that registered the TP/SL touch
   * (matches the walker's smallest-timeframe pinning). The operator can
   * switch granularity from the chart toolbar; M5 may be empty for very
   * old signals predating M5 ingest, in which case H1 is the fallback.
   */
  openSignalChart(s: AnalyzeSignalSensitivitySignalDto) {
    this.selectedSignal.set(s);
    this.selectedTimeframe.set('M5');
    this.reloadChart();
  }

  setChartTimeframe(tf: Timeframe) {
    if (this.selectedTimeframe() === tf) return;
    this.selectedTimeframe.set(tf);
    if (this.selectedSignal()) this.reloadChart();
  }

  /**
   * Fetch candles for the current signal + timeframe. Window is dynamic:
   * we aim for ~150 bars total at the chosen timeframe, biased toward
   * pre-context (so the "Signal fired" marker isn't pinned to the right
   * edge). The window also expands to cover the signal's full lifespan
   * (GeneratedAt → ExpiresAt) plus 2× duration of post-expiry drift.
   */
  private reloadChart() {
    const s = this.selectedSignal();
    if (!s) return;

    this.chartCandles.set([]);
    this.chartError.set(null);
    this.chartLoading.set(true);

    const tf = this.selectedTimeframe();
    const tfMin = this.timeframeMinutes(tf);
    const generated = new Date(s.generatedAt);
    const generatedMs = generated.getTime();
    const nowMs = Date.now();

    // End-of-interest for the window: the resolving exit when the walk
    // resolved (still-Open outcomes carry the last-marked candle as exitAt),
    // falling back to the fill-window expiry for unfilled rows — clamped to
    // "now" so the candle endpoint never sees a future-dated window.
    const exitMs = s.exitAt ? new Date(s.exitAt).getTime() : NaN;
    const endMs = Math.min(
      Number.isFinite(exitMs) && exitMs > generatedMs ? exitMs : new Date(s.expiresAt).getTime(),
      nowMs,
    );

    // Duration-scaled padding, capped at 30 days so even a long-lived
    // signal can't blow the window past what the endpoint accepts.
    const durationMin = Math.min(
      Math.max((endMs - generatedMs) / 60_000, tfMin), // floor: never zero
      30 * 24 * 60,
    );

    // Target ~75 bars before signal fire, 75 bars after resolution. Also
    // expand to whichever is wider: bar-count-driven or duration-driven.
    const preMin = Math.max(75 * tfMin, durationMin * 4);
    const postMin = Math.max(75 * tfMin, durationMin * 2);

    const from = new Date(generatedMs - preMin * 60_000);
    const to = new Date(Math.min(endMs + postMin * 60_000, nowMs));

    // Size the page to the full computed window (+ headroom), capped at 2000.
    // The candle endpoint has no server-side page-size clamp and orders
    // newest-first, so a fixed 500 would silently drop the OLDEST bars —
    // fine for coarse TFs, but on M1/M5 a multi-hour signal easily exceeds
    // 500 bars and would truncate the fill/exit region the operator is here
    // to inspect. Requesting the whole span keeps the verdict bar in view.
    const spanMin = (to.getTime() - from.getTime()) / 60_000;
    const expectedBars = Math.ceil(spanMin / tfMin);
    const pageSize = Math.min(Math.max(expectedBars + 50, 200), 2000);

    this.marketDataSvc
      .listCandles({
        currentPage: 1,
        itemCountPerPage: pageSize,
        sortBy: 'timestamp',
        sortDirection: 'asc',
        filter: {
          symbol: s.symbol,
          timeframe: tf,
          from: from.toISOString(),
          to: to.toISOString(),
        },
      })
      .pipe(
        catchError((err) => {
          this.chartError.set(describeError(err, 'Failed to load candles.'));
          return of(null);
        }),
      )
      .subscribe((res) => {
        this.chartLoading.set(false);
        if (res?.status && res.data?.data) {
          // Defensively sort ASC by timestamp — the API's sort safelist
          // may not honour 'timestamp' for the candle endpoint, in which
          // case the data lands in some other order (DESC observed live).
          // Without this, the X-axis renders right-to-left and the markPoint
          // exit coordinate misaligns with the candle category index.
          const sorted = [...res.data.data].sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
          );
          this.chartCandles.set(sorted);
          if (sorted.length === 0) {
            this.chartError.set(
              `No ${tf} candles in the window. Try a different timeframe — the signal may pre-date ${tf} candle ingest.`,
            );
          }
        }
      });
  }

  private timeframeMinutes(tf: Timeframe): number {
    switch (tf) {
      case 'M1':
        return 1;
      case 'M5':
        return 5;
      case 'M15':
        return 15;
      case 'H1':
        return 60;
      case 'H4':
        return 240;
      case 'D1':
        return 1440;
    }
  }

  closeSignalChart() {
    this.selectedSignal.set(null);
    this.chartCandles.set([]);
    this.chartError.set(null);
  }

  /**
   * ECharts candlestick options with horizontal markLines for entry / original
   * SL / original TP, and dashed lines for the scenario-multiplier SL/TP when
   * they differ from the originals. Marks the exit point with a scatter dot.
   */
  readonly chartOptions = computed<EChartsOption | null>(() => {
    const s = this.selectedSignal();
    const r = this.result();
    const candles = this.chartCandles();
    if (!s || !r || candles.length === 0) return null;

    const isLong = s.direction === 'Buy';
    const tpMul = r.tpMultiplier;
    const slMul = r.slMultiplier;
    // Walker is decoupled from the live shrinkage policy: scenario lines
    // sit at entry + (originalTP − entry) × tpMul (and the SL analogue),
    // matching the walker's hit-detection levels exactly.
    const scenarioTp = isLong
      ? s.entryPrice + (s.originalTP - s.entryPrice) * tpMul
      : s.entryPrice - (s.entryPrice - s.originalTP) * tpMul;
    const scenarioSl = isLong
      ? s.entryPrice - (s.entryPrice - s.originalSL) * slMul
      : s.entryPrice + (s.originalSL - s.entryPrice) * slMul;

    // ── Category-axis chart ──────────────────────────────────────────────
    // Was `type: 'time'` — that allocated linear space for pre-signal time
    // and weekend gaps, leaving large empty horizontal bands that made the
    // chart look broken when the candle window started after the time axis
    // origin. Switched to `type: 'category'` (same as the EA detail modal)
    // so candles render contiguously, weekend / no-data periods collapse
    // away, and the chart's drawn area always matches its data extent.
    //
    // Timestamps for markers (signal-fire, exit, mark areas) snap to the
    // nearest candle index via idxAt(ms). The minor cost: a signal that
    // fires at 9:32 maps to the 9:00 H1 bar rather than rendering at the
    // sub-bar offset a time axis could express. That's an acceptable
    // tradeoff for the visual cleanup; tooltips still carry the exact
    // timestamps for precision.
    const signalMs = new Date(s.generatedAt).getTime();
    const exitMs = s.exitAt ? new Date(s.exitAt).getTime() : 0;
    const candleMs = candles.map((c) => new Date(c.timestamp).getTime());

    // Map a wall-clock timestamp to the index of the candle that covers it
    // (i.e. the last candle whose timestamp is ≤ the query ms). Falls back
    // to bounds when the timestamp is outside the candle window.
    const idxAt = (ms: number): number => {
      if (candleMs.length === 0) return 0;
      if (ms <= candleMs[0]) return 0;
      if (ms >= candleMs[candleMs.length - 1]) return candleMs.length - 1;
      let idx = 0;
      for (let i = 0; i < candleMs.length; i++) {
        if (candleMs[i] <= ms) idx = i;
        else break;
      }
      return idx;
    };

    const categories = candles.map((c) => c.timestamp);
    const lastIdx = candles.length - 1;
    const signalIdx = idxAt(signalMs);
    const exitIdx = exitMs > 0 ? idxAt(exitMs) : -1;
    const fillIdx = s.fillAt ? idxAt(new Date(s.fillAt).getTime()) : -1;

    // Candlestick data on a CATEGORY axis is [open, close, low, high]; the
    // x position is implicit (the index into `categories`).
    const candleData: [number, number, number, number][] = candles.map((c) => [
      c.open,
      c.close,
      c.low,
      c.high,
    ]);

    // Decimal precision: match the price's natural scale (4-digit JPY pairs,
    // 5-digit majors).
    const pricePrecision = s.entryPrice > 50 ? 3 : 5;
    const fmt = (n: number) => n.toFixed(pricePrecision);

    // HH:mm clock format for the vertical timing labels.
    const formatClockTime = (iso: string) => {
      const d = new Date(iso);
      return `${d.getHours().toString().padStart(2, '0')}:${d
        .getMinutes()
        .toString()
        .padStart(2, '0')}`;
    };

    // Exit colour from outcome.
    const exitColour =
      s.outcome === 'HitTP' ? '#1f8a3d' : s.outcome === 'HitSL' ? '#c4290a' : '#0071e3';

    // Filled bands from signal-fire onwards (TP zone above/below entry, SL
    // zone on the other side). On a category axis xAxis values are indices
    // into `categories`.
    const markAreaData: any[][] = [
      [
        {
          yAxis: s.entryPrice,
          xAxis: signalIdx,
          itemStyle: { color: 'rgba(31, 138, 61, 0.12)' },
          name: 'TP zone',
        },
        { yAxis: s.originalTP, xAxis: lastIdx },
      ],
      [
        {
          yAxis: s.entryPrice,
          xAxis: signalIdx,
          itemStyle: { color: 'rgba(196, 41, 10, 0.12)' },
          name: 'SL zone',
        },
        { yAxis: s.originalSL, xAxis: lastIdx },
      ],
    ];

    // Markers at (categoryIndex, price) coordinates:
    //   * Entry dot at the FILL bar index. Black to match the Entry line.
    //   * Exit dot at the exit bar index with outcome colour.
    const markPointData: any[] = [];
    if (fillIdx >= 0) {
      markPointData.push({
        coord: [fillIdx, s.entryPrice],
        symbol: 'circle',
        symbolSize: 10,
        itemStyle: { color: '#000000', borderColor: '#ffffff', borderWidth: 2 },
        label: { show: false },
      });
    }
    if (exitIdx >= 0 && s.exitPrice !== null) {
      markPointData.push({
        coord: [exitIdx, s.exitPrice],
        symbol: 'circle',
        symbolSize: 10,
        itemStyle: { color: exitColour, borderColor: '#ffffff', borderWidth: 2 },
        label: { show: false },
      });
    }

    // Y-axis bounds with 15% padding so reference lines that sit outside the
    // candle range still render with margin.
    const lows = candles.map((c) => c.low);
    const highs = candles.map((c) => c.high);
    const allYs = [
      ...lows,
      ...highs,
      s.entryPrice,
      s.originalTP,
      s.originalSL,
      scenarioTp,
      scenarioSl,
      s.exitPrice ?? s.entryPrice,
    ];
    const yMin = Math.min(...allYs);
    const yMax = Math.max(...allYs);
    const yPad = (yMax - yMin) * 0.15;

    // Reference price lines (Entry/TP/SL/scenario/Exit). On a category
    // axis, each two-point line is [signalIdx, y] → [lastIdx, y] using
    // category-index x coords. The line is invisible before signalIdx
    // because there's no data point in that range.
    const flat = (y: number): [number, number][] => [
      [signalIdx, y],
      [lastIdx, y],
    ];
    const lineSeries: any[] = [
      {
        name: 'Entry',
        type: 'line',
        data: flat(s.entryPrice),
        symbol: 'none',
        lineStyle: { color: '#000000', width: 2.5, type: 'solid' },
        tooltip: { show: false },
        z: 10,
        endLabel: {
          show: true,
          formatter: `ENTRY ${fmt(s.entryPrice)}`,
          backgroundColor: '#000000',
          color: '#ffffff',
          padding: [3, 7],
          borderRadius: 3,
          fontWeight: 'bold',
          fontSize: 11,
        },
      },
      {
        name: 'TP',
        type: 'line',
        data: flat(s.originalTP),
        symbol: 'none',
        lineStyle: { color: '#1f8a3d', width: 2.5, type: 'solid' },
        tooltip: { show: false },
        z: 10,
        endLabel: {
          show: true,
          formatter: `TP ${fmt(s.originalTP)}`,
          backgroundColor: '#1f8a3d',
          color: '#ffffff',
          padding: [3, 7],
          borderRadius: 3,
          fontWeight: 'bold',
          fontSize: 11,
        },
      },
      {
        name: 'SL',
        type: 'line',
        data: flat(s.originalSL),
        symbol: 'none',
        lineStyle: { color: '#c4290a', width: 2.5, type: 'solid' },
        tooltip: { show: false },
        z: 10,
        endLabel: {
          show: true,
          formatter: `SL ${fmt(s.originalSL)}`,
          backgroundColor: '#c4290a',
          color: '#ffffff',
          padding: [3, 7],
          borderRadius: 3,
          fontWeight: 'bold',
          fontSize: 11,
        },
      },
    ];

    if (tpMul !== 1 || slMul !== 1) {
      lineSeries.push(
        {
          name: `TP×${tpMul}`,
          type: 'line',
          data: flat(scenarioTp),
          symbol: 'none',
          lineStyle: { color: '#1f8a3d', width: 2, type: 'dashed' },
          tooltip: { show: false },
          z: 9,
          endLabel: {
            show: true,
            formatter: `TP×${tpMul} ${fmt(scenarioTp)}`,
            backgroundColor: '#1f8a3d',
            color: '#ffffff',
            padding: [2, 6],
            borderRadius: 3,
            fontSize: 10,
            offset: [0, 18],
          },
        },
        {
          name: `SL×${slMul}`,
          type: 'line',
          data: flat(scenarioSl),
          symbol: 'none',
          lineStyle: { color: '#c4290a', width: 2, type: 'dashed' },
          tooltip: { show: false },
          z: 9,
          endLabel: {
            show: true,
            formatter: `SL×${slMul} ${fmt(scenarioSl)}`,
            backgroundColor: '#c4290a',
            color: '#ffffff',
            padding: [2, 6],
            borderRadius: 3,
            fontSize: 10,
            offset: [0, 18],
          },
        },
      );
    }

    if (s.exitPrice !== null) {
      lineSeries.push({
        name: 'Exit',
        type: 'line',
        data: flat(s.exitPrice),
        symbol: 'none',
        lineStyle: { color: exitColour, width: 2, type: 'solid' },
        tooltip: { show: false },
        z: 11,
        endLabel: {
          show: true,
          formatter: `EXIT ${fmt(s.exitPrice)}`,
          backgroundColor: exitColour,
          color: '#ffffff',
          padding: [3, 7],
          borderRadius: 3,
          fontWeight: 'bold',
          fontSize: 11,
        },
      });
    }

    // Default zoom: ~24 bars of pre-signal context to chart end. Category-
    // axis dataZoom uses category indices (start/end), not ms.
    const focusStartIdx = Math.max(0, signalIdx - 24);

    return <EChartsOption>{
      animation: false,
      grid: { left: 70, right: 100, top: 32, bottom: 64 },
      xAxis: {
        type: 'category',
        data: categories,
        boundaryGap: true,
        axisLabel: {
          hideOverlap: true,
          formatter: (val: string) => {
            const d = new Date(val);
            return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          },
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: 'value',
        scale: true,
        min: yMin - yPad,
        max: yMax + yPad,
        axisLabel: { formatter: (val: number) => val.toFixed(pricePrecision) },
        splitLine: { show: true },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (params: any) => {
          const arr = Array.isArray(params) ? params : [params];
          const candle = arr.find((p: any) => p.seriesType === 'candlestick');
          if (!candle?.data) return '';
          // On the category axis we recover the OHLC + ts via dataIndex —
          // the candlestick series no longer carries the timestamp in the
          // data tuple.
          const c = candles[candle.dataIndex];
          if (!c) return '';
          const d = new Date(c.timestamp);
          const label = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          return `<b>${label}</b><br/>O ${fmt(c.open)}<br/>H ${fmt(c.high)}<br/>L ${fmt(c.low)}<br/>C ${fmt(c.close)}`;
        },
      },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, startValue: focusStartIdx, endValue: lastIdx },
        {
          type: 'slider',
          xAxisIndex: 0,
          height: 24,
          bottom: 8,
          startValue: focusStartIdx,
          endValue: lastIdx,
        },
      ],
      series: [
        {
          type: 'candlestick',
          data: candleData,
          itemStyle: {
            color: '#1f8a3d', // bullish body fill
            color0: '#c4290a', // bearish body fill
            borderColor: '#1f8a3d',
            borderColor0: '#c4290a',
          },
          z: 5,
          markArea: {
            silent: true,
            z: 0,
            data: markAreaData,
          },
          markLine: {
            symbol: 'none',
            z: 12,
            // Vertical timing markers snapped to category indices — signal-
            // fire and exit are placed at the bar that covers each event's
            // timestamp. The exact wall-clock time is preserved in the
            // label so the resolution loss is informational only, not lost.
            data: [
              {
                xAxis: signalIdx,
                lineStyle: { color: '#0071e3', type: 'solid', width: 2, opacity: 0.9 },
                label: {
                  show: true,
                  formatter: `Signal fired ${formatClockTime(s.generatedAt)}`,
                  position: 'insideStartTop',
                  color: '#ffffff',
                  backgroundColor: '#0071e3',
                  padding: [3, 6],
                  borderRadius: 3,
                  fontWeight: 'bold',
                  fontSize: 11,
                },
              },
              ...(exitIdx >= 0 && s.exitAt
                ? [
                    {
                      xAxis: exitIdx,
                      lineStyle: {
                        color: exitColour,
                        type: 'dashed' as const,
                        width: 2,
                        opacity: 0.9,
                      },
                      label: {
                        show: true,
                        formatter: `Exit ${formatClockTime(s.exitAt)}`,
                        position: 'insideEndTop' as const,
                        color: '#ffffff',
                        backgroundColor: exitColour,
                        padding: [3, 6],
                        borderRadius: 3,
                        fontWeight: 'bold' as const,
                        fontSize: 11,
                      },
                    },
                  ]
                : []),
            ],
            silent: true,
            animation: false,
          },
          markPoint: {
            data: markPointData,
            z: 13,
            silent: true,
            animation: false,
          },
        },
        ...lineSeries,
      ],
    };
  });
}
