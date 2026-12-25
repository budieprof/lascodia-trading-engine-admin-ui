import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  num,
  ofTotal,
  shortSha,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent, RiPagerComponent, RiStaleComponent } from '../../components/ri-kit';
import { RiLedgerWritesComponent } from '../../components/ri-ledger-writes/ri-ledger-writes.component';
import {
  freshnessLabel,
  freshnessTone,
  heatmapRows,
  monthKeys,
  monthWindow,
  parseSymbols,
  spentBy,
  type HeatCell,
  type HeatRow,
} from '../../model/ri-logic';
import { riRef, riRoute } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { enumWords, monthShort } from '../../model/ri-view-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiExposureApiService } from '../../services/ri-api.service';
import {
  OUTCOME_FAMILIES_V1,
  type FreshnessReport,
  type ResearchExposure,
  type ResearchTrialRegistration,
} from '../../types/ri.types';

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'] as const;
const PAGE = 50;

interface InstrumentState {
  symbol: string;
  state: PanelState<FreshnessReport>;
}

interface Drill {
  symbol: string;
  timeframe: string;
  family: string;
  month: string;
  cell: HeatCell;
}

/** `YYYY-MM` of a date (UTC). */
function monthOf(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The first instant of a `YYYY-MM` month (UTC), or of the month after it (`after`). */
export function monthStartIso(month: string, after = false): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + (after ? 1 : 0);
  if (mo < 0 || mo > 12) return null;
  return new Date(Date.UTC(y, mo, 1)).toISOString();
}

/** The state glyph: a non-colour cue beside the tone (U / D / S). */
export function stateGlyph(state: string): string {
  return state === 'Spent' ? 'S' : state === 'DevelopmentUsed' ? 'D' : 'U';
}

/** The exposure purpose as a kit state (Confirmation spends; Monitoring is passive). */
function purposeState(p: string): RkState {
  return p === 'Confirmation'
    ? { tone: 'bad', label: 'Confirmation', hint: 'Spends the history it touches.' }
    : p === 'Monitoring'
      ? { tone: 'neutral', label: 'Monitoring' }
      : { tone: 'info', label: p ? enumWords(p) : 'Not sent' };
}

/**
 * Freshness (plan FR-02/FR-03, §4.1; engine wave A1): how much unseen history is left, per instrument × outcome family ×
 * timeframe × calendar month — Untouched / Development used (n trials, own + inherited from overlapping families and
 * timeframes) / Spent (a confirmation, an evaluated holdout or the trial limit). One `GET freshness` per instrument; a cell
 * drills (side drawer) to the exposure rows charged to that exact family and month (who looked, for what purpose,
 * registered or not); "who spent what" lists the spenders; a registration is looked up by id with the rows declared
 * against it. The window and the registration live in the URL (`?symbols&from&to&tf&family&registration`). Live through
 * `researchFreshnessChanged`. Every look is charged automatically — nothing here waits for a person.
 */
@Component({
  selector: 'app-ri-freshness',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RiDocFactsComponent,
    RiLedgerWritesComponent,
    RiPagerComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .idle {
        margin: 6px 0 0;
        padding: 10px 12px;
        border: 1px dashed var(--rk-hairline-strong);
        border-radius: 8px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .idle strong {
        color: var(--text-primary);
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 12px;
        margin: 0;
      }
      .bar label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
        min-width: 0;
      }
      .bar input,
      .bar select {
        min-width: 0;
        max-width: 100%;
      }
      .bar .syms {
        width: min(100%, 14rem);
      }
      .problem {
        margin: 6px 0 0;
        color: var(--rk-tone-bad);
        font-size: 12.5px;
      }
      .live {
        min-height: 1.2em;
        margin: 0 0 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      td.wrap {
        min-width: 160px;
        overflow-wrap: anywhere;
      }
      /* Heatmap: compact cells and two-line month headers so 24 months fit at 1440 px. */
      .heat {
        border-collapse: separate;
        border-spacing: 2px;
        font-variant-numeric: tabular-nums;
      }
      .heat th[scope='row'] {
        position: sticky;
        left: 0;
        z-index: 1;
        background: var(--rk-surface);
        text-align: left;
        font-weight: 500;
        font-size: 12px;
        min-width: 9rem;
        max-width: 14rem;
        white-space: normal;
        overflow-wrap: anywhere;
        padding: 2px 8px 2px 0;
      }
      .heat th.corner {
        position: sticky;
        left: 0;
        z-index: 2;
        background: var(--rk-surface);
        text-align: left;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .heat thead th.m {
        padding: 0 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.1;
        text-align: center;
        color: var(--text-secondary);
        white-space: nowrap;
      }
      .heat thead th.m .y {
        display: block;
        font-weight: 400;
        color: var(--text-tertiary);
      }
      .heat thead th.m.jan {
        border-left: 1px solid var(--rk-hairline-strong);
      }
      .heat td {
        padding: 0;
        text-align: center;
      }
      .spentn {
        display: block;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .cell {
        display: inline-block;
        min-width: 2.15rem;
        padding: 2px 2px;
        border-radius: 4px;
        border: 1px solid var(--rk-hairline);
        font: inherit;
        font-size: 11px;
        line-height: 1.4;
        cursor: pointer;
        background: transparent;
        color: inherit;
        white-space: nowrap;
      }
      .cell:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 1px;
      }
      .cell--ok {
        background: color-mix(in srgb, var(--rk-tone-ok) 10%, transparent);
      }
      .cell--warn {
        background: color-mix(in srgb, var(--rk-tone-warn) 18%, transparent);
        border-style: dashed;
        border-color: color-mix(in srgb, var(--rk-tone-warn) 55%, transparent);
      }
      .cell--bad {
        background: color-mix(in srgb, var(--rk-tone-bad) 24%, transparent);
        border: 2px solid color-mix(in srgb, var(--rk-tone-bad) 70%, transparent);
        font-weight: 700;
      }
      .cell--sel {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 1px;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
        font-size: 12px;
        margin: 0 0 8px;
        color: var(--text-secondary);
      }
      .legend .cell {
        cursor: default;
      }
      .drill-facts {
        margin: 0 0 10px;
      }
      .sub-h {
        margin: 10px 0 4px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .reg-form {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px;
      }
      .reg-form label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .reg-form input {
        width: 8rem;
      }
      .cap {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .pair-2 {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
        align-items: start;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Exposure ledger"
      title="Freshness — unseen history"
      [kpis]="kpis()"
      kpiLabel="Freshness of the window shown"
      [asOf]="readAt()"
      [source]="sourceLine()"
      testId="ri-freshness-shell"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
      </ng-container>
      <p rkLede class="lede">
        Every look at market outcomes — backtests, walk-forwards, optimizations, Studio runs and
        reads, notebooks, LLM replays, external trials — is charged automatically to the months and
        outcome family it touched. Confirmation is refused on <strong>Spent</strong> history;
        development use is never refused.
      </p>
      <ng-container rkNotice>
        <p class="live" aria-live="polite" role="status" data-testid="ri-freshness-live">
          {{ announce() }}
        </p>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />
      </ng-container>

      <rk-split-view
        [open]="!!drilled()"
        [title]="drillTitle()"
        eyebrow="Exposure charged to one month"
        (closed)="closeDrill()"
      >
        <rk-section
          title="Instruments"
          [count]="instruments().length"
          countNoun="instruments"
          hint="One read per instrument for the window applied. Confirmation is allowed only while no month of the window is Spent."
          [flush]="instruments().length > 0"
        >
          <form rkToolbar class="bar" (ngSubmit)="apply()" aria-label="Freshness window">
            <label>
              Instruments
              <input
                class="input syms"
                name="symbols"
                [ngModel]="symbolsText()"
                (ngModelChange)="symbolsText.set($event)"
                placeholder="EURUSD, GBPUSD"
                data-testid="ri-freshness-symbols"
              />
            </label>
            <label>
              From (month)
              <input
                class="input"
                type="month"
                name="from"
                [ngModel]="fromMonth()"
                (ngModelChange)="fromMonth.set($event)"
                data-testid="ri-freshness-from"
              />
            </label>
            <label>
              To (month, included)
              <input
                class="input"
                type="month"
                name="to"
                [ngModel]="toMonth()"
                (ngModelChange)="toMonth.set($event)"
                data-testid="ri-freshness-to"
              />
            </label>
            <label>
              Timeframe
              <select
                class="input"
                name="tf"
                [ngModel]="timeframe()"
                (ngModelChange)="timeframe.set($event)"
                data-testid="ri-freshness-tf"
              >
                <option value="">All</option>
                @for (t of timeframes; track t) {
                  <option [value]="t">{{ t }}</option>
                }
              </select>
            </label>
            <label>
              Outcome family
              <select
                class="input"
                name="family"
                [ngModel]="family()"
                (ngModelChange)="family.set($event)"
                data-testid="ri-freshness-family"
              >
                <option value="">All</option>
                @for (f of families; track f) {
                  <option [value]="f">{{ f }}</option>
                }
              </select>
            </label>
            <button type="submit" class="btn btn-sm btn-primary" data-testid="ri-freshness-apply">
              Show
            </button>
          </form>
          @if (formProblem(); as p) {
            <p class="problem" role="alert" data-testid="ri-freshness-problem">■ {{ p }}</p>
          }
          @if (instruments().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Instruments table">
              <table class="rk-table">
                <caption class="sr-only"> Freshness per instrument for the window applied </caption>
                <thead>
                  <tr>
                    <th scope="col">Instrument</th>
                    <th scope="col">State</th>
                    <th scope="col">Confirmation on this window</th>
                    <th scope="col" class="num">Most trials in a month</th>
                    <th scope="col">Known history from (UTC)</th>
                    <th scope="col">Enforcement</th>
                    <th scope="col">Window the engine applied (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of instruments(); track i.symbol) {
                    <tr [attr.data-testid]="'ri-freshness-summary-' + i.symbol">
                      <th scope="row">{{ i.symbol }}</th>
                      @if (i.state.data; as r) {
                        <td><rk-chip [state]="riState('freshness', r.state)" size="sm" /></td>
                        <td [attr.data-testid]="'ri-freshness-confirm-' + i.symbol">
                          <rk-chip
                            [tone]="r.confirmationAllowed ? 'ok' : 'bad'"
                            [label]="r.confirmationAllowed ? 'Allowed' : 'Refused'"
                            size="sm"
                          />
                          @if (r.refusal) {
                            <div class="sub">{{ r.refusal }}</div>
                          }
                        </td>
                        <td class="num">
                          {{ ofTotal(r.maxEffectiveTrialCount, r.spentAfterTrials) }}
                          <div class="sub">trials · spent at {{ num(r.spentAfterTrials) }}</div>
                        </td>
                        <td>
                          {{ r.knownHistoryFromUtc ? month(r.knownHistoryFromUtc) : 'unknown' }}
                          <div class="sub">earlier months count as at least development-used</div>
                        </td>
                        <td>
                          <rk-chip
                            [tone]="r.enforced ? 'ok' : 'warn'"
                            [label]="r.enforced ? 'On' : 'Report only'"
                            size="sm"
                          />
                          <div class="sub"
                            >{{ r.enforceSource }} · catalogue v{{ r.catalogVersion }}</div
                          >
                        </td>
                        <td>
                          {{ month(r.fromUtc) }} – {{ lastMonth(r.toUtc) }}
                          <div class="sub">
                            {{ r.timeframe || 'all timeframes' }} · {{ r.family || 'all families' }}
                          </div>
                        </td>
                      } @else {
                        <td colspan="6">
                          @if (i.state.status === 'loading') {
                            <rk-skeleton
                              shape="table"
                              [count]="1"
                              [label]="'Reading ' + i.symbol + '…'"
                            />
                          } @else {
                            <rk-state
                              [panel]="i.state"
                              [compact]="true"
                              emptyText="No freshness recorded for this window."
                              (retry)="loadOne(i.symbol)"
                            />
                          }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>

        <rk-section
          title="Heatmap — instrument × family × month"
          [count]="rows().length"
          countNoun="rows"
          hint="Each cell is one calendar month (UTC) of one instrument, outcome family and timeframe. Open a cell for the looks charged to it."
          testId="ri-freshness-heat-section"
        >
          <div class="legend" aria-label="Legend">
            <span><span class="cell cell--ok" aria-hidden="true">U</span> Untouched</span>
            <span
              ><span class="cell cell--warn" aria-hidden="true">D 40</span> Development used
              (trials)</span
            >
            <span><span class="cell cell--bad" aria-hidden="true">S</span> Spent</span>
            <span>“+” lower bound (history before the ledger)</span>
            <span
              >Keyboard: arrows move, Home/End jump in a row, Enter or Space shows the exposure
              rows.</span
            >
          </div>
          @if (loading() && !rows().length) {
            <rk-skeleton shape="chart" height="160px" label="Reading the window…" />
          } @else if (!rows().length) {
            <rk-state
              status="empty"
              [compact]="true"
              title="No month of this window was looked at"
              message="Every month shown is Untouched for these instruments — nothing has been charged yet."
            />
          } @else {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Freshness heatmap (scrolls sideways when the window is long)"
              data-testid="ri-freshness-heatmap"
            >
              <table
                class="heat"
                role="grid"
                tabindex="-1"
                aria-labelledby="ri-fr-heat-cap"
                (keydown)="onGridKey($event)"
              >
                <caption id="ri-fr-heat-cap" class="sr-only">
                  Freshness per instrument, outcome family and timeframe (rows) by month in UTC
                  (columns)
                </caption>
                <thead>
                  <tr>
                    <th scope="col" class="corner">Instrument · family · TF</th>
                    @for (m of months(); track m; let mi = $index) {
                      <th
                        scope="col"
                        class="m"
                        [class.jan]="mi > 0 && m.endsWith('-01')"
                        [attr.title]="m"
                      >
                        {{ monthName(m) }}<span class="y">{{ yearShort(m) }}</span>
                      </th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of rows(); track row.key; let r = $index) {
                    <tr [attr.data-testid]="'ri-freshness-row-' + row.key">
                      <th scope="row">
                        {{ row.symbol }} · {{ row.family }} · {{ row.timeframe }}
                        <span class="spentn">{{ row.spent }} of {{ row.cells.length }} spent</span>
                      </th>
                      @for (c of row.cells; track c.month; let ci = $index) {
                        <td role="gridcell">
                          <button
                            type="button"
                            class="cell"
                            [class]="
                              'cell cell--' +
                              rkTone(c.tone) +
                              (isSelected(row, c) ? ' cell--sel' : '')
                            "
                            [attr.tabindex]="r === focusRow() && ci === focusCol() ? 0 : -1"
                            [attr.aria-label]="c.label"
                            [attr.title]="c.label"
                            [attr.data-row]="r"
                            [attr.data-col]="ci"
                            [attr.data-testid]="'ri-freshness-cell-' + row.key + '-' + c.month"
                            (click)="drill(row, c, r, ci)"
                          >
                            {{ glyph(c.state) }}{{ c.trials ? ' ' + c.trials : ''
                            }}{{ c.bucket?.lowerBound ? '+' : '' }}
                          </button>
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>

        <div class="pair-2">
          @if (spent().length) {
            <rk-section
              title="Who spent what"
              [count]="spent().length"
              countNoun="spenders"
              hint="Spent months grouped by the record that spent them."
              [flush]="true"
              testId="ri-freshness-spent"
            >
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Spenders table">
                <table class="rk-table">
                  <caption class="sr-only"> Who spent which months </caption>
                  <thead>
                    <tr>
                      <th scope="col">Spender</th>
                      <th scope="col" class="num">Months spent</th>
                      <th scope="col">Instrument · family</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of spent(); track s.who) {
                      <tr>
                        <th scope="row">
                          @if (refRoute(s.who); as rt) {
                            <a [routerLink]="rt"
                              ><code>{{ s.who }}</code></a
                            >
                          } @else {
                            <code>{{ s.who }}</code>
                          }
                        </th>
                        <td class="num">{{ s.buckets }}</td>
                        <td class="wrap">{{ s.families.join('; ') }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
          }

          <rk-section
            title="Trial registration"
            hint="A pre-registration (hypothesis, family, window, design hash, planned trials) and the exposure declared against it. Unregistered exposure still spends freshness but can never back a finding."
          >
            <form
              rkToolbar
              class="reg-form"
              (ngSubmit)="lookupRegistration()"
              aria-label="Look up a registration"
            >
              <label>
                Registration id
                <input
                  class="input"
                  type="number"
                  min="1"
                  name="reg"
                  [ngModel]="regId()"
                  (ngModelChange)="regId.set($event)"
                  data-testid="ri-freshness-reg-id"
                />
              </label>
              <button
                type="submit"
                class="btn btn-sm"
                [disabled]="!validRegId()"
                data-testid="ri-freshness-reg-lookup"
              >
                Look up
              </button>
            </form>
            @if (registration().status === 'idle') {
              <p class="idle" data-testid="ri-freshness-reg-idle">
                ◌ <strong>No registration open.</strong> Look one up by id, or open the # of a
                registered exposure row.
              </p>
            } @else if (registration().status === 'loading') {
              <rk-skeleton shape="facts" [count]="6" label="Reading the registration…" />
            } @else {
              <rk-state
                [panel]="registration()"
                [title]="
                  registration().status === 'notFound' ? 'Hidden from you or does not exist' : null
                "
                (retry)="lookupRegistration()"
              />
            }
            @if (registration().data; as g) {
              <div data-testid="ri-freshness-reg">
                <rk-fact-grid [facts]="regFacts()" [columns]="3" />
                <h4 class="sub-h">Design</h4>
                <app-ri-doc-facts
                  [doc]="g.design"
                  [columns]="3"
                  emptyText="No design recorded."
                  rawLabel="Design as registered"
                />
                <h4 class="sub-h">Exposure declared against it</h4>
                <ng-container
                  *ngTemplateOutlet="exposureTable; context: { $implicit: regExposure() }"
                ></ng-container>
                @if (regExposure().data; as p) {
                  @if (p.pager.totalItemCount > p.data.length) {
                    <p class="cap">
                      {{ p.data.length }} of {{ p.pager.totalItemCount }} declarations shown — the
                      newest {{ pageSize }}.
                    </p>
                  }
                }
              </div>
            }
          </rk-section>
        </div>

        <rk-section
          title="Record in the ledger (optional)"
          hint="The engine records every look on its own; this is only for work done outside it (a notebook, an external trial). Declaring spends freshness and cannot be undone."
        >
          <app-ri-ledger-writes (registered)="openRegistration($event)" (declared)="load(true)" />
        </rk-section>

        <div rkDetail>
          @if (drilled(); as d) {
            <div data-testid="ri-freshness-drill">
              <rk-fact-grid class="drill-facts" [facts]="drillFacts()" [columns]="2" />
              <p class="sub">
                {{ d.cell.label }}. Rows charged to this exact family and timeframe; inherited
                trials come from overlapping families and timeframes.
              </p>
              <ng-container
                *ngTemplateOutlet="exposureTable; context: { $implicit: exposure() }"
              ></ng-container>
              @if (exposure().data; as p) {
                <app-ri-pager
                  [page]="drillPage()"
                  [size]="pageSize"
                  [shown]="p.data.length"
                  [total]="p.pager.totalItemCount"
                  label="Exposure rows pages"
                  (go)="drillTo($event)"
                />
              }
            </div>
          }
        </div>
      </rk-split-view>
    </rk-page-shell>

    <ng-template #exposureTable let-st>
      @if (st.status === 'loading') {
        <rk-skeleton shape="table" [count]="3" label="Reading the exposure rows…" />
      } @else {
        <rk-state
          [panel]="st"
          [compact]="true"
          emptyText="No exposure rows."
          (retry)="retryExposure(st)"
        />
      }
      @if (st.data?.data?.length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Exposure rows table">
          <table class="rk-table" data-testid="ri-freshness-exposure">
            <caption class="sr-only"> Exposure rows, newest first </caption>
            <thead>
              <tr>
                <th scope="col">Producer</th>
                <th scope="col">Actor</th>
                <th scope="col">Window (UTC)</th>
                <th scope="col" class="num">Trials</th>
                <th scope="col">Purpose</th>
                <th scope="col">Registered</th>
                <th scope="col">Occurred · recorded (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (e of rowsOf(st); track e.id) {
                <tr [attr.data-testid]="'ri-freshness-exp-' + e.id">
                  <td class="wrap">
                    {{ words(e.producerKind) }}
                    <div class="sub">
                      @if (refRoute(e.producerKey); as rt) {
                        <a [routerLink]="rt"
                          ><code>{{ e.producerKey }}</code></a
                        >
                      } @else {
                        <code>{{ e.producerKey }}</code>
                      }
                    </div>
                    @if (e.sourceRef) {
                      <div class="sub"
                        >source <code>{{ e.sourceRef }}</code></div
                      >
                    }
                  </td>
                  <td>
                    {{ words(e.actorKind) }}
                    <div class="sub"
                      ><code>{{ e.actorId }}</code></div
                    >
                    @if (e.mandateId) {
                      <div class="sub">
                        <a [routerLink]="mandateRoute(e.mandateId)">mandate #{{ e.mandateId }}</a>
                      </div>
                    }
                  </td>
                  <td class="wrap">
                    {{ day(e.fromUtc) }} – {{ day(e.toUtc) }}
                    <div class="sub">
                      {{ e.symbol }} {{ e.timeframe }} · {{ e.outcomeFamily }} (catalogue v{{
                        e.familyCatalogVersion
                      }})
                    </div>
                  </td>
                  <td class="num">
                    {{ num(e.trialCount) }}
                    @if (!e.outcomesVisible) {
                      <div class="sub">outcomes not visible</div>
                    }
                  </td>
                  <td><rk-chip [state]="purpose(e.purpose)" size="sm" /></td>
                  <td>
                    @if (e.registered) {
                      <rk-chip tone="ok" label="Registered" size="sm" />
                      @if (e.registrationId) {
                        <button
                          type="button"
                          class="link-btn"
                          [attr.aria-label]="'Open registration #' + e.registrationId"
                          (click)="openRegistration(e.registrationId)"
                        >
                          #{{ e.registrationId }}
                        </button>
                      }
                    } @else {
                      <rk-chip tone="warn" label="unregistered" size="sm" />
                    }
                    @if (e.backfilled) {
                      <div class="sub">backfilled</div>
                    }
                  </td>
                  <td>
                    {{ stamp(e.occurredAtUtc) }}
                    <div class="sub">recorded {{ stamp(e.recordedAtUtc) }}</div>
                    @if (hasDetails(e.details)) {
                      <app-ri-doc-facts
                        [doc]="e.details"
                        [columns]="1"
                        rawLabel="Details as recorded"
                      />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </ng-template>
  `,
})
export class RiFreshnessPageComponent implements OnInit {
  private readonly api = inject(RiExposureApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });

  readonly timeframes = TIMEFRAMES;
  readonly families = OUTCOME_FAMILIES_V1;
  readonly freshnessLabel = freshnessLabel;
  readonly glyph = stateGlyph;
  readonly riState = riState;
  readonly purpose = purposeState;
  readonly num = num;
  readonly ofTotal = ofTotal;
  readonly pageSize = PAGE;
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh failed: the shown data stays, the bar says so. */
  readonly refreshError = signal<string | null>(null);

  readonly symbolsText = signal('EURUSD');
  readonly toMonth = signal(monthOf(new Date()));
  readonly fromMonth = signal(
    monthOf(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 23, 1))),
  );
  readonly timeframe = signal('');
  readonly family = signal('');
  readonly formProblem = signal<string | null>(null);

  /** The window last applied (what the heatmap shows). */
  private readonly applied = signal<{
    symbols: string[];
    from: string;
    to: string;
    timeframe: string;
    family: string;
  } | null>(null);
  readonly instruments = signal<InstrumentState[]>([]);
  readonly loading = computed(() => this.instruments().some((i) => i.state.status === 'loading'));
  readonly months = computed(() => {
    const a = this.applied();
    return a ? monthKeys(a.from, a.to) : [];
  });
  private readonly reports = computed(() =>
    this.instruments()
      .map((i) => i.state.data)
      .filter((r): r is FreshnessReport => !!r),
  );
  readonly rows = computed(() => heatmapRows(this.reports(), this.months()));
  readonly spent = computed(() => spentBy(this.reports()));

  readonly focusRow = signal(0);
  readonly focusCol = signal(0);
  readonly drilled = signal<Drill | null>(null);
  readonly drillPage = signal(1);
  readonly exposure = signal<PanelState<PagedData<ResearchExposure>>>(IDLE);

  readonly regId = signal<number | null>(null);
  readonly validRegId = computed(() => {
    const n = Number(this.regId());
    return Number.isInteger(n) && n > 0;
  });
  readonly registration = signal<PanelState<ResearchTrialRegistration>>(IDLE);
  readonly regExposure = signal<PanelState<PagedData<ResearchExposure>>>(IDLE);

  readonly announce = signal('');

  private readonly reads = new Map<string, Subscription>();
  private drillSub: Subscription | null = null;
  private announceTimer: ReturnType<typeof setTimeout> | null = null;

  /** Figures for the window shown — counted from the months the engine sent, never from anything withheld. */
  readonly kpis = computed<RkKpi[]>(() => {
    const reps = this.reports();
    const cells = this.rows().flatMap((r) => r.cells);
    const n = (s: string) => cells.filter((c) => c.state === s).length;
    const allowed = reps.filter((r) => r.confirmationAllowed).length;
    const maxTrials = reps.reduce((m, r) => Math.max(m, r.maxEffectiveTrialCount), 0);
    const limit = reps.length ? Math.min(...reps.map((r) => r.spentAfterTrials)) : null;
    const enforced = reps.filter((r) => r.enforced).length;
    const of = `of ${cells.length} instrument-family-months`;
    return [
      {
        label: 'Confirmation allowed',
        value: reps.length ? `${allowed} of ${reps.length}` : null,
        caption: 'instruments read for this window',
        tone: reps.length && allowed < reps.length ? 'bad' : undefined,
        testId: 'ri-freshness-kpi-confirm',
      },
      {
        label: 'Spent months',
        value: cells.length ? n('Spent') : null,
        caption: of,
        tone: n('Spent') ? 'bad' : undefined,
      },
      {
        label: 'Development used',
        value: cells.length ? n('DevelopmentUsed') : null,
        caption: of,
        tone: n('DevelopmentUsed') ? 'warn' : undefined,
      },
      { label: 'Untouched', value: cells.length ? n('Untouched') : null, caption: of },
      {
        label: 'Most trials in a month',
        value: reps.length ? maxTrials : null,
        unit: 'trials',
        caption: limit !== null ? `a month is spent at ${num(limit)}` : undefined,
      },
      {
        label: 'Enforcement',
        value: reps.length
          ? enforced === reps.length
            ? 'On'
            : enforced === 0
              ? 'Report only'
              : `${enforced} of ${reps.length} on`
          : null,
        caption: reps[0]?.enforceSource ? `source ${reps[0].enforceSource}` : undefined,
        tone: reps.length && enforced < reps.length ? 'warn' : undefined,
      },
    ];
  });

  readonly sourceLine = computed(() => {
    const v = [...new Set(this.reports().map((r) => r.catalogVersion))];
    return `GET freshness · one read per instrument${v.length ? ` · family catalogue v${v.join(', v')}` : ''}`;
  });

  readonly drillTitle = computed(() => {
    const d = this.drilled();
    return d ? `${d.symbol} ${d.timeframe} · ${d.family} · ${monthShort(d.month)}` : 'Exposure';
  });

  readonly drillFacts = computed<RkFact[]>(() => {
    const d = this.drilled();
    if (!d) return [];
    const b = d.cell.bucket;
    return [
      { label: 'State', value: null, state: riState('freshness', d.cell.state) },
      { label: 'Month (UTC)', value: d.month },
      {
        label: 'Own trials',
        value: b ? b.trialCount : 0,
        unit: 'trials',
        hint: 'Charged to this exact family and timeframe.',
      },
      {
        label: 'Inherited',
        value: b ? b.inheritedTrialCount : 0,
        unit: 'trials',
        hint: 'From overlapping families and timeframes.',
      },
      {
        label: 'Effective',
        value: b ? b.effectiveTrialCount : 0,
        unit: 'trials',
        aside: b?.lowerBound ? 'lower bound — history before the ledger' : undefined,
      },
      {
        label: 'Looks',
        value: b ? b.exposureCount : 0,
        unit: b && b.exposureCount === 1 ? 'look' : 'looks',
      },
      {
        label: 'Spent by',
        value: b?.spentBy ?? null,
        mono: true,
        empty: d.cell.state === 'Spent' ? 'the trial count passed the limit' : 'not spent',
        route: b?.spentBy ? (this.refRoute(b.spentBy) ?? undefined) : undefined,
      },
      {
        label: 'Spent at',
        value: b?.spentAtUtc ? utcStamp(b.spentAtUtc) : null,
        empty: 'not spent',
      },
      {
        label: 'Confirmation spent it',
        value: b ? (b.confirmationSpent ? 'yes' : 'no') : 'no',
      },
      {
        label: 'Stored',
        value: b ? (b.stored ? 'stored bucket' : 'derived by the gate') : 'no bucket — untouched',
      },
    ];
  });

  readonly regFacts = computed<RkFact[]>(() => {
    const g = this.registration().data;
    if (!g) return [];
    return [
      { label: 'Registration', value: `#${g.id}`, mono: true },
      {
        label: 'Status',
        value: null,
        state: this.regState(g.status),
        aside: `expires ${utcStamp(g.expiresAtUtc, false)}`,
      },
      { label: 'Hypothesis', value: g.hypothesis, wide: true },
      { label: 'Family · market', value: `${g.family} · ${g.symbol} ${g.timeframe}` },
      {
        label: 'Window (UTC)',
        value: `${utcStamp(g.fromUtc, false)} – ${utcStamp(g.toUtc, false)}`,
      },
      {
        label: 'Purpose',
        value: null,
        state: purposeState(String(g.purpose)),
      },
      {
        label: 'Trials',
        value: `${g.plannedTrials} planned · ${g.declaredTrials} declared · ${g.remainingPlannedTrials} remaining`,
        testId: 'ri-freshness-reg-trials',
      },
      {
        label: 'Declarations',
        value: `${g.registeredDeclarations} registered of ${g.declarations}`,
      },
      { label: 'Design hash', value: shortSha(g.designHash), mono: true, hint: g.designHash },
      {
        label: 'Mandate',
        value: g.mandateId ? `#${g.mandateId}` : null,
        route: g.mandateId ? (riRoute('mandate', g.mandateId) ?? undefined) : undefined,
        empty: 'none',
      },
      {
        label: 'Registered by',
        value: g.registeredBy,
        aside: `${enumWords(String(g.actorKind))}${g.externalRef ? ' · ' + g.externalRef : ''}`,
      },
      { label: 'Created', value: utcStamp(g.createdAtUtc) },
      {
        label: 'Last declared',
        value: g.lastDeclaredAtUtc ? utcStamp(g.lastDeclaredAtUtc) : null,
        empty: 'nothing declared yet',
      },
    ];
  });

  /** The heat cell's tone class (freshness tones are ok / warn / bad). */
  rkTone(t: string): string {
    return t === 'warn' || t === 'bad' ? t : 'ok';
  }

  regState(status: string): RkState {
    return status === 'Open'
      ? { tone: 'info', label: 'Open' }
      : status === 'Expired'
        ? { tone: 'neutral', label: 'Expired' }
        : { tone: 'neutral', label: enumWords(status) };
  }

  words(v: string | null | undefined): string {
    return enumWords(v);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  day(iso: string | null | undefined): string {
    return utcStamp(iso, false);
  }

  /** "Jan 2024" of an instant (UTC). */
  month(iso: string | null | undefined): string {
    if (!iso) return 'unknown';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'unknown';
    return monthShort(monthOf(d)).replace(/ (\d\d)$/, ' 20$1');
  }

  /** The last month INCLUDED in a window whose end is the first instant after it. */
  lastMonth(iso: string | null | undefined): string {
    if (!iso) return 'unknown';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'unknown';
    return this.month(new Date(d.getTime() - 1).toISOString());
  }

  monthName(key: string): string {
    return monthShort(key).split(' ')[0];
  }

  yearShort(key: string): string {
    return `’${key.slice(2, 4)}`;
  }

  /** A record reference the console can open (never a guessed route). */
  refRoute(ref: string | null | undefined) {
    return riRef(ref)?.route ?? null;
  }

  mandateRoute(id: number) {
    return riRoute('mandate', id);
  }

  hasDetails(v: unknown): boolean {
    return (
      v !== null &&
      v !== undefined &&
      !(typeof v === 'object' && Object.keys(v as object).length === 0)
    );
  }

  ngOnInit(): void {
    // The window and the registration live in the URL (`?symbols&from&to&tf&family&registration`).
    const qp = this.route?.snapshot.queryParams ?? {};
    const syms = readStr(qp, 'symbols');
    if (syms) this.symbolsText.set(syms);
    if (/^\d{4}-\d{2}$/.test(readStr(qp, 'from'))) this.fromMonth.set(readStr(qp, 'from'));
    if (/^\d{4}-\d{2}$/.test(readStr(qp, 'to'))) this.toMonth.set(readStr(qp, 'to'));
    if ((TIMEFRAMES as readonly string[]).includes(readStr(qp, 'tf')))
      this.timeframe.set(readStr(qp, 'tf'));
    if ((OUTCOME_FAMILIES_V1 as readonly string[]).includes(readStr(qp, 'family')))
      this.family.set(readStr(qp, 'family'));
    this.apply(false);
    // Deep link from a descriptor whose source is a trial registration: `?registration=<id>`.
    const reg = readInt(qp, 'registration');
    if (reg) this.openRegistration(reg, false);
    if (this.activity) {
      const subs = [
        this.activity.freshnessPushes().subscribe((e) => {
          const shown = new Set(this.applied()?.symbols ?? []);
          const touched = [...new Set(e.changes.map((c) => c.symbol.toUpperCase()))].filter((s) =>
            shown.has(s),
          );
          if (!touched.length) return;
          const n = e.changes.filter((c) => shown.has(c.symbol.toUpperCase())).length;
          this.say(
            `${n}${e.truncated ? '+' : ''} bucket${n === 1 ? '' : 's'} changed (${touched.join(', ')}).`,
          );
          for (const s of touched) this.loadOne(s, true);
        }),
        this.activity.changes('freshness').subscribe((t) => {
          if (t.cause !== 'push') this.load(true);
        }),
      ];
      this.destroyRef.onDestroy(() => subs.forEach((s) => s.unsubscribe()));
    }
    this.destroyRef.onDestroy(() => {
      this.reads.forEach((s) => s.unsubscribe());
      this.drillSub?.unsubscribe();
      if (this.announceTimer) clearTimeout(this.announceTimer);
    });
  }

  tone(state: string): string {
    return freshnessTone(state);
  }

  apply(navigate = true): void {
    const symbols = parseSymbols(this.symbolsText());
    const from = monthStartIso(this.fromMonth() ?? '');
    const to = monthStartIso(this.toMonth() ?? '', true);
    if (!symbols.length) return this.formProblem.set('Give at least one instrument (e.g. EURUSD).');
    if (symbols.length > 12) return this.formProblem.set('At most 12 instruments at a time.');
    if (!from || !to) return this.formProblem.set('Give both months.');
    if (to <= from) return this.formProblem.set('The first month must come before the last.');
    if (monthKeys(from, to).length > 120)
      return this.formProblem.set('At most 120 months at a time.');
    this.formProblem.set(null);
    if (navigate && this.router && this.route)
      writeQuery(this.router, this.route, {
        symbols: symbols.join(','),
        from: this.fromMonth(),
        to: this.toMonth(),
        tf: this.timeframe(),
        family: this.family(),
      });
    this.applied.set({ symbols, from, to, timeframe: this.timeframe(), family: this.family() });
    this.closeDrill();
    this.focusRow.set(0);
    this.focusCol.set(0);
    this.instruments.set(symbols.map((symbol) => ({ symbol, state: LOADING })));
    for (const s of symbols) this.loadOne(s);
  }

  load(quiet = false): void {
    this.refreshError.set(null);
    for (const i of this.instruments()) this.loadOne(i.symbol, quiet);
  }

  loadOne(symbol: string, quiet = false): void {
    const a = this.applied();
    if (!a) return;
    const current = this.instruments().find((i) => i.symbol === symbol);
    if (!quiet || !current?.state.data) this.setInstrument(symbol, LOADING);
    this.reads.get(symbol)?.unsubscribe();
    this.reads.set(
      symbol,
      this.api
        .freshness({
          symbol,
          from: a.from,
          to: a.to,
          timeframe: a.timeframe || null,
          family: a.family || null,
        })
        .subscribe({
          next: (r) => {
            const s = envelopeState(r, `The freshness of ${symbol} could not be read.`);
            if (quiet && s.status !== 'ready' && current?.state.data) {
              this.refreshError.set(s.message ?? `The freshness of ${symbol} could not be read.`);
              return;
            }
            this.setInstrument(symbol, s);
            this.readAt.set(new Date().toISOString());
          },
          error: (e: unknown) => {
            if (quiet && current?.state.data) {
              this.refreshError.set(
                failureState(e, `The freshness of ${symbol} could not be read.`).message ?? null,
              );
              return;
            }
            this.setInstrument(
              symbol,
              failureState<FreshnessReport>(e, `The freshness of ${symbol} could not be read.`),
            );
          },
        }),
    );
  }

  private setInstrument(symbol: string, state: PanelState<FreshnessReport>): void {
    this.instruments.set(
      this.instruments().map((i) => (i.symbol === symbol ? { symbol, state } : i)),
    );
  }

  isSelected(row: HeatRow, c: HeatCell): boolean {
    const d = this.drilled();
    return (
      !!d &&
      d.symbol === row.symbol &&
      d.timeframe === row.timeframe &&
      d.family === row.family &&
      d.month === c.month
    );
  }

  drill(row: HeatRow, c: HeatCell, r: number, ci: number): void {
    this.focusRow.set(r);
    this.focusCol.set(ci);
    this.drilled.set({
      symbol: row.symbol,
      timeframe: row.timeframe,
      family: row.family,
      month: c.month,
      cell: c,
    });
    this.drillPage.set(1);
    this.readDrill();
  }

  readonly drillMore = (delta: number): void => {
    this.drillPage.set(Math.max(1, this.drillPage() + delta));
    this.readDrill();
  };

  drillTo(page: number): void {
    this.drillPage.set(Math.max(1, page));
    this.readDrill();
  }

  closeDrill(): void {
    this.drillSub?.unsubscribe();
    this.drilled.set(null);
    this.exposure.set(IDLE);
  }

  private readDrill(): void {
    const d = this.drilled();
    if (!d) return;
    const w = monthWindow(d.month);
    this.exposure.set(LOADING);
    this.drillSub?.unsubscribe();
    this.drillSub = this.api
      .exposure({
        symbol: d.symbol,
        timeframe: d.timeframe,
        family: d.family,
        from: w.from,
        to: w.to,
        currentPage: this.drillPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.exposure.set(
            envelopeState(r, 'The exposure rows could not be read.', (p) => !p.data?.length),
          ),
        error: (e: unknown) =>
          this.exposure.set(failureState(e, 'The exposure rows could not be read.')),
      });
  }

  retryExposure(st: PanelState<unknown>): void {
    if (st === this.exposure()) this.readDrill();
    else this.lookupRegistration();
  }

  rowsOf(st: PanelState<PagedData<ResearchExposure>>): ResearchExposure[] {
    return st.data?.data ?? [];
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  openRegistration(id: number, navigate = true): void {
    this.regId.set(id);
    this.lookupRegistration(navigate);
  }

  lookupRegistration(navigate = true): void {
    if (!this.validRegId()) return;
    const id = Number(this.regId());
    if (navigate && this.router && this.route)
      writeQuery(this.router, this.route, { registration: id });
    this.registration.set(LOADING);
    this.regExposure.set(IDLE);
    this.api.registration(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The registration could not be read.');
        this.registration.set(s);
        if (s.status === 'ready') {
          this.regExposure.set(LOADING);
          this.api.exposure({ registrationId: id, itemCountPerPage: PAGE }).subscribe({
            next: (x) =>
              this.regExposure.set(
                envelopeState(x, 'The exposure rows could not be read.', (p) => !p.data?.length),
              ),
            error: (e: unknown) =>
              this.regExposure.set(failureState(e, 'The exposure rows could not be read.')),
          });
        }
      },
      error: (e: unknown) =>
        this.registration.set(failureState(e, 'The registration could not be read.')),
    });
  }

  /** Roving focus over the grid: arrows move, Home/End jump within the row, Enter/Space drill (the button's click). */
  onGridKey(ev: KeyboardEvent): void {
    const rows = this.rows();
    if (!rows.length) return;
    const cols = this.months().length;
    // Move from the cell that actually has focus (a click or a re-render may have moved it), else the stored position.
    const at = (ev.target as HTMLElement | null)?.closest?.(
      'button[data-row][data-col]',
    ) as HTMLElement | null;
    let r = at ? Number(at.dataset['row']) : this.focusRow();
    let c = at ? Number(at.dataset['col']) : this.focusCol();
    switch (ev.key) {
      case 'ArrowRight':
        c = Math.min(cols - 1, c + 1);
        break;
      case 'ArrowLeft':
        c = Math.max(0, c - 1);
        break;
      case 'ArrowDown':
        r = Math.min(rows.length - 1, r + 1);
        break;
      case 'ArrowUp':
        r = Math.max(0, r - 1);
        break;
      case 'Home':
        c = 0;
        break;
      case 'End':
        c = cols - 1;
        break;
      default:
        return;
    }
    ev.preventDefault();
    this.focusRow.set(r);
    this.focusCol.set(c);
    queueMicrotask(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `button[data-row="${r}"][data-col="${c}"]`,
      );
      el?.focus();
    });
  }

  private say(text: string): void {
    this.announce.set(text);
    if (this.announceTimer) clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => this.announce.set(''), 8000);
  }
}
