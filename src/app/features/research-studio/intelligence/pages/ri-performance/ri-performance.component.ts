import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { EChartsOption } from 'echarts';

import type { PagedData } from '@core/api/api.types';
import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  duration,
  num,
  rkBaseOption,
  rkStyleChart,
  utcStamp,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import { RiPagerComponent } from '../../components/ri-kit/ri-pager.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { humanize } from '../../model/ri-briefing';
import { compactNumber, levelLabel } from '../../model/ri-logic';
import { INTEL, riRoute } from '../../model/ri-links';
import { riLabel, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import {
  chartValue,
  meanOf,
  metricColumns,
  metricTrend,
  subjectWindows,
  type SubjectWindows,
} from '../../model/ri-view-performance';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import {
  FORECAST_PHASES,
  type ResearchAutonomyChange,
  type ResearchForecast,
  type ResearchForecastRecord,
  type ResearchPerformanceRecord,
  type ResearchRole,
} from '../../types/ri.types';

const HISTORY_PAGE = 50;
const FORECAST_PAGE = 20;
const CHANGES_TAKE = 100;
const STALE_MS = 2 * 86_400_000;

/**
 * Research performance (FR-19, plan §13.5, vision §11): measured quality instead of human review — per agent role, per
 * method and per programme (Critic–rule agreement, replication, untraceable figures, cost and exposure per resolved
 * question …), with EVERY window the engine sends kept as the subject's trend; the Director's forecasts scored against
 * what happened (paged, with their decision value and times) and its per-step forecast history (FR-32); the roles'
 * prompts and models; the automatic autonomy promotions and demotions with the evidence that triggered them (FR-22).
 * Observer only: no action exists on this page.
 */
@Component({
  selector: 'app-ri-performance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }
      .tools label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .rk-table td:has(rk-chip),
      .rk-table th.nowrap,
      .nowrap {
        white-space: nowrap;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .na {
        color: var(--text-tertiary);
      }
      .linkbtn {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        font: inherit;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .roles {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .roles li {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: baseline;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
        font-size: 12.5px;
      }
      .roles li:first-child {
        border-top: 0;
      }
      .roles .name {
        font-weight: 650;
        margin-right: auto;
      }
      .roles .tools-list {
        flex-basis: 100%;
        color: var(--text-secondary);
        font-size: 12px;
        overflow-wrap: anywhere;
      }
      .detail-block {
        margin-top: 12px;
      }
      .detail-block h4 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      [eyebrow]="'Research Intelligence · Performance · ' + window() + ' days'"
      title="Research performance"
      [kpis]="kpis()"
      kpiLabel="Performance at a glance"
      [asOf]="readAt()"
      source="performance records, Director forecasts and autonomy changes"
      [rail]="true"
      railLabel="Agent roles"
      testId="ri-performance-summary"
    >
      <ng-container rkStatus>
        <rk-chip [state]="freshness()" />
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
      </ng-container>
      <p rkLede class="lede">
        Quality is measured, not reviewed — these records promote and demote autonomy on their own;
        nothing here needs you.
      </p>
      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="loadAll()" />
      </ng-container>

      <rk-section
        title="Metrics by subject"
        [count]="groups().length"
        countNoun="subjects"
        hint="The latest window per subject; open a subject's trend for every window the engine kept."
        [flush]="groups().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Subject
            <select
              class="input"
              [ngModel]="subject()"
              (ngModelChange)="subject.set($event); syncUrl(); loadRecords()"
              data-testid="ri-performance-subject"
            >
              <option value="">All</option>
              <option value="AgentRole">Agent role</option>
              <option value="Method">Method</option>
              <option value="Programme">Programme</option>
            </select>
          </label>
          <label>
            Window
            <select
              class="input"
              [ngModel]="window()"
              (ngModelChange)="window.set(+$event); syncUrl(); loadRecords()"
              data-testid="ri-performance-window"
            >
              <option [ngValue]="7">7 days</option>
              <option [ngValue]="30">30 days</option>
              <option [ngValue]="90">90 days</option>
            </select>
          </label>
        </div>
        @if (records().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="4" label="Loading the performance records…" />
          </div>
        } @else {
          <rk-state
            [panel]="records()"
            [compact]="true"
            emptyText="No performance records in this window yet — they are produced daily once agents have run."
            (retry)="loadRecords()"
          />
        }
        @if (groups().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Metrics by subject table (scrolls sideways)"
          >
            <table class="rk-table" data-testid="ri-performance-matrix">
              <caption class="sr-only"> Latest metrics per subject; units in the headers </caption>
              <thead>
                <tr>
                  <th scope="col">Subject</th>
                  <th scope="col" class="nowrap">Latest window (UTC)</th>
                  <th scope="col" class="num">Windows</th>
                  @for (c of columns(); track c.key) {
                    <th scope="col" class="num" [attr.title]="c.key">
                      {{ c.label }}{{ c.unit ? ' (' + c.unit + ')' : '' }}
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (g of groups(); track g.key) {
                  <tr
                    [attr.data-testid]="'ri-performance-record-' + g.subject + '-' + g.subjectKey"
                  >
                    <th scope="row">
                      <span class="sub">{{ subjectLabel(g.subject) }}</span>
                      @if (subjectRoute(g); as r) {
                        <a [routerLink]="r.route" [queryParams]="r.query">{{ subjectText(g) }}</a>
                      } @else {
                        <code>{{ g.subjectKey }}</code>
                      }
                    </th>
                    <td class="nowrap">
                      {{ day(g.latest.windowStartUtc) }} – {{ day(g.latest.windowEndUtc) }}
                      <span class="sub">{{ g.latest.source }}</span>
                    </td>
                    <td class="num">
                      <button
                        type="button"
                        class="linkbtn"
                        [attr.aria-label]="
                          'Trend of ' + subjectText(g) + ': ' + g.windows.length + ' windows'
                        "
                        (click)="openTrend(g)"
                        [attr.data-testid]="
                          'ri-performance-trend-' + g.subject + '-' + g.subjectKey
                        "
                      >
                        {{ g.windows.length }}
                      </button>
                    </td>
                    @for (c of columns(); track c.key) {
                      <td class="num">
                        @if (g.metrics[c.key]; as m) {
                          <span class="sr-only">{{ c.label }}: </span>{{ m.text }}
                        } @else {
                          <span class="na" title="Not recorded in this window">—</span>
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

      <rk-split-view
        [open]="!!trend()"
        [title]="trend() ? 'Trend — ' + subjectText(trend()!) : 'Trend'"
        eyebrow="Every window the engine kept"
        testId="ri-performance-trend"
        (closed)="trend.set(null)"
      >
        <div rkDetail>
          @if (trend(); as g) {
            <label class="tools">
              Metric
              <select
                class="input"
                [ngModel]="trendMetric()"
                (ngModelChange)="trendMetric.set($event)"
                data-testid="ri-performance-trend-metric"
              >
                @for (c of columns(); track c.key) {
                  <option [value]="c.key">{{ c.label }}</option>
                }
              </select>
            </label>
            @if (trendMetric(); as m) {
              <rk-mini-chart
                [title]="metricLabel(m)"
                [unit]="metricUnit(m)"
                note="One point per window, by its end (UTC)"
                [options]="trendOptions()"
                [table]="trendTable()"
                [emptyMessage]="
                  trendHasValues() ? null : 'This metric was not recorded in any window.'
                "
              />
            }
            <div class="detail-block">
              <h4>Windows ({{ g.windows.length }})</h4>
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Windows table">
                <table class="rk-table">
                  <caption class="sr-only"> Every window of this subject </caption>
                  <thead>
                    <tr>
                      <th scope="col">Window (UTC)</th>
                      <th scope="col">Recorded (UTC)</th>
                      <th scope="col">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (w of g.windows; track w.id) {
                      <tr>
                        <th scope="row" class="nowrap">
                          {{ day(w.windowStartUtc) }} – {{ day(w.windowEndUtc) }}
                        </th>
                        <td class="nowrap">{{ stamp(w.recordedAtUtc) }}</td>
                        <td>{{ w.source }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }
        </div>
      </rk-split-view>

      <rk-section
        title="Director's forecasts"
        [count]="forecastTotal()"
        countNoun="forecasts"
        hint="Forecast and actual per ranking; a forecast is scored once its investigation spends."
        [flush]="forecastList().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Show
            <select
              class="input"
              [ngModel]="scored()"
              (ngModelChange)="scored.set($event); forecastPage.set(1); syncUrl(); loadForecasts()"
              data-testid="ri-performance-scored"
            >
              <option value="">All</option>
              <option value="true">Scored</option>
              <option value="false">Not scored yet</option>
            </select>
          </label>
        </div>
        @if (forecasts().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Loading the forecasts…" />
        } @else {
          <rk-state
            [panel]="forecasts()"
            [compact]="true"
            emptyText="No forecasts. The Director forecasts each investigation it ranks."
            (retry)="loadForecasts()"
          />
        }
        @if (forecastList().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Director forecasts table"
          >
            <table class="rk-table" data-testid="ri-performance-forecasts">
              <caption class="sr-only"> Forecasts against actuals </caption>
              <thead>
                <tr>
                  <th scope="col">Investigation</th>
                  <th scope="col" class="num">Rank</th>
                  <th scope="col" class="num">Decision value</th>
                  <th scope="col" class="num">Compute forecast</th>
                  <th scope="col" class="num">Compute actual</th>
                  <th scope="col" class="num">Tokens forecast</th>
                  <th scope="col" class="num">Tokens actual</th>
                  <th scope="col" class="num">Exposure buckets forecast</th>
                  <th scope="col" class="num">Exposure buckets actual</th>
                  <th scope="col" class="num">P(decision change) (%)</th>
                  <th scope="col">Changed</th>
                  <th scope="col" class="num">Compute log error</th>
                  <th scope="col" class="num">Decision Brier</th>
                  <th scope="col">Created (UTC)</th>
                  <th scope="col">Scored (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (f of forecastList(); track f.id) {
                  <tr [attr.data-testid]="'ri-performance-forecast-' + f.id">
                    <th scope="row">
                      <app-ri-ref kind="investigation" [id]="f.investigationId" />
                    </th>
                    <td class="num">
                      {{ f.rank ?? '—' }}
                      @if (f.exploration) {
                        <rk-chip tone="info" label="exploration" size="sm" />
                      }
                    </td>
                    <td class="num">{{ n(f.decisionValue, 2) }}</td>
                    <td class="num">{{ secs(f.forecastComputeSeconds) }}</td>
                    <td class="num">{{ actual(f, secs(f.actualComputeSeconds)) }}</td>
                    <td class="num">{{ tokens(f.forecastLlmTokens) }}</td>
                    <td class="num">{{ actual(f, tokens(f.actualLlmTokens)) }}</td>
                    <td class="num">{{ n(f.forecastExposureBuckets) }}</td>
                    <td class="num">{{ actual(f, n(f.actualExposureBuckets)) }}</td>
                    <td class="num">{{ pct(f.forecastDecisionChangeProbability) }}</td>
                    <td>
                      @if (f.decisionChanged === null) {
                        <span class="na">not scored yet</span>
                      } @else {
                        <rk-chip
                          [tone]="f.decisionChanged ? 'info' : 'neutral'"
                          [label]="f.decisionChanged ? 'changed' : 'unchanged'"
                          size="sm"
                        />
                      }
                    </td>
                    <td class="num">{{ n(f.computeLogError, 3) }}</td>
                    <td class="num">{{ n(f.decisionBrier, 3) }}</td>
                    <td class="nowrap">{{ stamp(f.createdAtUtc) }}</td>
                    <td class="nowrap">
                      {{ f.scoredAtUtc ? stamp(f.scoredAtUtc) : 'not scored yet' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="forecastPage()"
            [size]="forecastSize"
            [shown]="forecastList().length"
            [total]="forecastTotal()"
            label="Forecast pages"
            testId="ri-performance-forecasts-pager"
            (go)="forecastPage.set($event); syncUrl(); loadForecasts()"
          />
        }
      </rk-section>

      <rk-section
        title="Director forecast history"
        [count]="historyTotal()"
        countNoun="records"
        hint="Every selection, step, closure and later-evidence record the Director wrote (FR-32). Closures awaiting later evidence stay listed, so deferring cannot hide them."
        [flush]="historyRows().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Phase
            <select
              class="input"
              [ngModel]="phase()"
              (ngModelChange)="phase.set($event); historyPage.set(1); syncUrl(); loadHistory()"
              data-testid="ri-performance-phase"
            >
              <option value="">All</option>
              @for (ph of phases; track ph) {
                <option [value]="ph">{{ humanize(ph) }}</option>
              }
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              [ngModel]="awaiting()"
              (ngModelChange)="awaiting.set($event); historyPage.set(1); syncUrl(); loadHistory()"
              data-testid="ri-performance-awaiting"
            />
            Awaiting later evidence only
          </label>
        </div>
        @if (history().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Loading the forecast history…" />
        } @else {
          <rk-state
            [panel]="history()"
            [compact]="true"
            emptyText="No forecast records."
            (retry)="loadHistory()"
          />
        }
        @if (historyRows().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Director forecast history table"
          >
            <table class="rk-table" data-testid="ri-performance-history">
              <caption class="sr-only">
                Director forecast history; open a record for its question, payload and evidence
              </caption>
              <thead>
                <tr>
                  <th scope="col">Recorded (UTC)</th>
                  <th scope="col">Phase</th>
                  <th scope="col">Investigation</th>
                  <th scope="col" class="num">Rank</th>
                  <th scope="col" class="num">P(change) (%)</th>
                  <th scope="col" class="num">P(resolution) (%)</th>
                  <th scope="col" class="num">Compute expected</th>
                  <th scope="col" class="num">Compute actual</th>
                  <th scope="col" class="num">Tokens expected</th>
                  <th scope="col" class="num">Tokens actual</th>
                  <th scope="col" class="num">Exposure buckets left</th>
                  <th scope="col" class="num">Exposure buckets used</th>
                  <th scope="col">Decision held</th>
                  <th scope="col">Durability</th>
                  <th scope="col">Method</th>
                </tr>
              </thead>
              <tbody>
                @for (h of historyRows(); track h.id) {
                  <tr [attr.data-testid]="'ri-performance-hist-' + h.id">
                    <th scope="row" class="nowrap">
                      <button
                        type="button"
                        class="linkbtn"
                        [attr.aria-label]="
                          'Forecast record ' + h.id + ', ' + stamp(h.recordedAtUtc)
                        "
                        (click)="detail.set(h)"
                      >
                        {{ stamp(h.recordedAtUtc) }}
                      </button>
                    </th>
                    <td class="nowrap">
                      <rk-chip tone="neutral" [label]="humanize(h.phase)" size="sm" />
                      <span class="sub"
                        >#{{ h.sequence }}{{ h.cycleKey ? ' · ' + h.cycleKey : '' }}</span
                      >
                    </td>
                    <td>
                      @if (h.investigationId) {
                        <app-ri-ref kind="investigation" [id]="h.investigationId" />
                      } @else {
                        <span class="na">none</span>
                      }
                    </td>
                    <td class="num">
                      {{ h.rank ?? '—' }}
                      @if (h.selected !== null) {
                        <span class="sub">{{ h.selected ? 'selected' : 'not selected' }}</span>
                      }
                    </td>
                    <td class="num">{{ pct(h.predictedChangeProbability) }}</td>
                    <td class="num">{{ pct(h.predictedResolutionProbability) }}</td>
                    <td class="num">{{ secs(h.expectedComputeSeconds) }}</td>
                    <td class="num">{{ secs(h.actualComputeSeconds) }}</td>
                    <td class="num">{{ tokens(h.expectedLlmTokens) }}</td>
                    <td class="num">{{ tokens(h.actualLlmTokens) }}</td>
                    <td class="num">{{ n(h.remainingExposureBuckets) }}</td>
                    <td class="num">{{ n(h.actualExposureBuckets) }}</td>
                    <td>
                      @if (h.priorDecisionRetained === null) {
                        <span class="na">not yet known</span>
                      } @else {
                        <rk-chip
                          [tone]="h.priorDecisionRetained ? 'ok' : 'bad'"
                          [label]="h.priorDecisionRetained ? 'held' : 'not held'"
                          size="sm"
                        />
                      }
                    </td>
                    <td>
                      @if (h.durability) {
                        <rk-chip [state]="durabilityState(h.durability)" size="sm" />
                      } @else {
                        <span class="na">—</span>
                      }
                    </td>
                    <td>
                      {{ h.method ?? '—' }}
                      @if (h.modelVersion) {
                        <span class="sub">{{ h.modelVersion }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="historyPage()"
            [size]="historySize"
            [shown]="historyRows().length"
            [total]="historyTotal()"
            label="Forecast history pages"
            testId="ri-performance-history-pager"
            (go)="historyPage.set($event); syncUrl(); loadHistory()"
          />
        }
      </rk-section>

      <rk-split-view
        [open]="!!detail()"
        [title]="detail() ? 'Forecast record #' + detail()!.id : 'Forecast record'"
        [eyebrow]="
          detail() ? humanize(detail()!.phase) + ' · ' + stamp(detail()!.recordedAtUtc) : null
        "
        testId="ri-performance-hist-detail"
        (closed)="detail.set(null)"
      >
        <div rkDetail>
          @if (detail(); as h) {
            <app-ri-doc-facts
              [doc]="historyFacts(h)"
              [fields]="historyFields"
              [columns]="2"
              rawLabel="This record's figures"
            />
            <div class="detail-block">
              <h4>Payload</h4>
              <app-ri-doc-facts [doc]="h.payload" [columns]="2" emptyText="No payload recorded." />
            </div>
          }
        </div>
      </rk-split-view>

      <rk-section
        title="Autonomy promotions and demotions"
        [count]="changeList().length"
        countNoun="changes"
        [hint]="changesHint()"
        testId="ri-performance-changes-section"
      >
        @if (changes().status === 'loading') {
          <rk-skeleton shape="table" [count]="3" label="Loading the autonomy history…" />
        } @else {
          <rk-state
            [panel]="changes()"
            [compact]="true"
            emptyText="No level changes yet."
            (retry)="loadChanges()"
          />
        }
        @if (changeList().length) {
          <div data-testid="ri-performance-changes">
            <rk-timeline [items]="changeItems()" />
          </div>
        }
      </rk-section>

      <ng-container rkRail>
        <rk-section
          title="Agent roles"
          [count]="roleList().length"
          countNoun="roles"
          hint="Prompt, model tier and the autonomy level each role has earned."
        >
          @if (roles().status === 'loading') {
            <rk-skeleton shape="facts" [count]="4" label="Loading the roles…" />
          } @else {
            <rk-state
              [panel]="roles()"
              [compact]="true"
              emptyText="No roles."
              (retry)="loadRoles()"
            />
          }
          @if (roles().data; as rs) {
            <ul class="roles" data-testid="ri-performance-roles">
              @for (r of rs; track r.role) {
                <li>
                  <a
                    class="name"
                    [routerLink]="[intel, 'agents']"
                    [queryParams]="{ role: r.role }"
                    [attr.aria-label]="r.role + ' — its agent runs'"
                    >{{ r.role }}</a
                  >
                  <rk-chip
                    kind="fact"
                    [key]="r.deepTier ? 'Deep' : 'Quick'"
                    [label]="r.llmPurpose"
                    size="sm"
                  />
                  <rk-chip
                    [tone]="r.identityLevel ? 'info' : 'neutral'"
                    [label]="r.identityLevel ? level(r.identityLevel) : 'no level earned'"
                    size="sm"
                  />
                  <rk-chip
                    kind="fact"
                    key="prompt"
                    [label]="r.promptVersion"
                    [mono]="true"
                    size="sm"
                  />
                  <rk-chip
                    kind="fact"
                    key="template"
                    [label]="r.templateId"
                    [mono]="true"
                    size="sm"
                  />
                  <span class="tools-list">
                    Tools ({{ r.allowedTools.length }}): {{ r.allowedTools.join(', ') || 'none' }}
                    @if (r.deliverableTools.length) {
                      · deliverables via {{ r.deliverableTools.join(', ') }}
                    }
                  </span>
                </li>
              }
            </ul>
          }
        </rk-section>
      </ng-container>
    </rk-page-shell>
  `,
})
export class RiPerformancePageComponent implements OnInit {
  private readonly agents = inject(RiAgentsApiService);
  private readonly governance = inject(RiGovernanceApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService, { optional: true });

  readonly humanize = humanize;
  readonly intel = INTEL;
  readonly phases = FORECAST_PHASES;
  readonly forecastSize = FORECAST_PAGE;
  readonly historySize = HISTORY_PAGE;

  readonly subject = signal('');
  readonly window = signal(30);
  readonly scored = signal('');
  readonly phase = signal('');
  readonly awaiting = signal(false);
  readonly forecastPage = signal(1);
  readonly historyPage = signal(1);

  readonly records = signal<PanelState<ResearchPerformanceRecord[]>>(IDLE);
  readonly groups = computed(() => subjectWindows(this.records().data ?? []));
  readonly columns = computed(() => metricColumns(this.groups()));

  readonly forecasts = signal<PanelState<PagedData<ResearchForecast>>>(IDLE);
  readonly forecastList = computed(() => this.forecasts().data?.data ?? []);
  readonly forecastTotal = computed(
    () =>
      this.forecasts().data?.pager?.totalItemCount ??
      (this.forecasts().data ? this.forecastList().length : null),
  );

  readonly history = signal<PanelState<PagedData<ResearchForecastRecord>>>(IDLE);
  readonly historyRows = computed(() => this.history().data?.data ?? []);
  readonly historyTotal = computed(() => this.history().data?.pager?.totalItemCount ?? null);
  readonly historyPages = computed(() =>
    Math.max(1, Math.ceil((this.historyTotal() ?? 0) / HISTORY_PAGE)),
  );

  readonly roles = signal<PanelState<ResearchRole[]>>(IDLE);
  readonly roleList = computed(() => this.roles().data ?? []);
  readonly changes = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);
  readonly changeList = computed(() => this.changes().data ?? []);

  readonly trend = signal<SubjectWindows | null>(null);
  readonly trendMetric = signal<string | null>(null);
  readonly detail = signal<ResearchForecastRecord | null>(null);

  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

  readonly loading = computed(
    () =>
      this.records().status === 'loading' ||
      this.forecasts().status === 'loading' ||
      this.roles().status === 'loading' ||
      this.history().status === 'loading' ||
      this.changes().status === 'loading',
  );

  /** "Measured daily" while the newest window is under two days old; warn when it is older. */
  readonly freshness = computed<RkState>(() => {
    const rs = this.records().data ?? [];
    if (!rs.length) return { tone: 'neutral', label: 'No records in this window' };
    const latest = rs.reduce((a, b) => (b.windowEndUtc > a.windowEndUtc ? b : a));
    const ageMs = Date.now() - new Date(latest.windowEndUtc).getTime();
    return ageMs > STALE_MS
      ? {
          tone: 'warn',
          label: `Latest window ended ${utcStamp(latest.windowEndUtc, false)}`,
          hint: 'Performance records are produced daily; the newest is older than two days.',
        }
      : {
          tone: 'ok',
          label: 'Measured daily',
          hint: `Latest window ends ${utcStamp(latest.windowEndUtc)}`,
        };
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const fs = this.forecastList();
    const scoredRows = fs.filter((f) => f.scoredAtUtc !== null);
    const cs = this.changeList();
    const promoted = cs.filter((c) => c.kind === 'Promoted').length;
    const demoted = cs.filter((c) => c.kind === 'Demoted').length;
    const brier = meanOf(scoredRows.map((f) => f.decisionBrier));
    const logErr = meanOf(scoredRows.map((f) => f.computeLogError));
    return [
      {
        label: 'Subjects measured',
        value: this.records().data ? this.groups().length : null,
        caption: this.records().data
          ? `${this.records().data!.length} windows in the last ${this.window()} days`
          : 'not read',
      },
      {
        label: 'Forecasts',
        value: this.forecastTotal(),
        caption: this.forecasts().data
          ? `${scoredRows.length} of the ${fs.length} shown scored`
          : 'not read',
      },
      {
        label: 'Mean decision Brier',
        value: brier === null ? null : num(brier, 3),
        caption:
          brier === null
            ? 'no scored forecast shown'
            : `over the ${scoredRows.length} scored shown · lower is better`,
      },
      {
        label: 'Mean compute log error',
        value: logErr === null ? null : num(logErr, 3),
        caption:
          logErr === null
            ? 'no scored forecast shown'
            : `over the ${scoredRows.length} scored shown`,
      },
      {
        label: 'Promotions',
        value: this.changes().data ? promoted : null,
        caption: `of the ${cs.length} latest level changes`,
        tone: promoted > 0 ? 'ok' : undefined,
      },
      {
        label: 'Demotions',
        value: this.changes().data ? demoted : null,
        caption: `of the ${cs.length} latest level changes`,
        tone: demoted > 0 ? 'warn' : undefined,
      },
      {
        label: 'Forecast records',
        value: this.historyTotal(),
        caption: this.awaiting()
          ? 'awaiting later evidence'
          : this.phase()
            ? humanize(this.phase())
            : 'every phase',
      },
    ];
  });

  readonly changesHint = computed(() => {
    const n = this.changeList().length;
    const capped =
      n >= CHANGES_TAKE ? ` — the ${CHANGES_TAKE} latest; older ones are not listed here` : '';
    return `Automatic, by measured criteria (plan §7.4); there is no human unlock${capped}.`;
  });

  readonly changeItems = computed<RkTimelineItem[]>(() =>
    this.changeList().map((c) => ({
      id: c.id,
      at: c.atUtc,
      kind: riLabel('autonomyChange', c.kind),
      state: riState('autonomyChange', c.kind),
      title: `${this.subjectLabel(c.subject)} ${c.subject === 'Programme' ? '#' + c.subjectKey : c.subjectKey}: ${levelLabel(c.fromLevel)} → ${levelLabel(c.toLevel)}`,
      detail: `${c.reason} · policy v${c.policyVersion} · change #${c.id} · evidence ${this.evidenceText(c.evidenceJson)}`,
      route: riRoute(c.subject === 'Programme' ? 'programme' : '', c.subjectKey) ?? undefined,
      routeText: c.subject === 'Programme' ? `Programme #${c.subjectKey}` : undefined,
    })),
  );

  readonly trendOptions = computed<EChartsOption>(() => {
    const g = this.trend();
    const m = this.trendMetric();
    if (!g || !m) return {};
    const pts = metricTrend(g, m);
    const dark = this.theme?.theme() === 'dark';
    const base = rkBaseOption(dark, this.metricUnit(m) ?? '');
    return rkStyleChart(
      {
        ...base,
        xAxis: {
          ...base.xAxis,
          type: 'category',
          data: pts.map((p) => utcStamp(p.windowEndUtc, false)),
        },
        yAxis: { ...base.yAxis, type: 'value' },
        series: [
          {
            type: 'line',
            name: this.metricLabel(m),
            data: pts.map((p) => chartValue(m, p.value)),
            connectNulls: false,
            showSymbol: pts.length < 2,
          },
        ],
      } as unknown as EChartsOption,
      dark,
    );
  });
  readonly trendTable = computed(() => {
    const g = this.trend();
    const m = this.trendMetric();
    if (!g || !m) return null;
    return {
      columns: ['Window end (UTC)', this.metricLabel(m)],
      rows: metricTrend(g, m).map((p) => [utcStamp(p.windowEndUtc, false), p.text]),
    };
  });
  readonly trendHasValues = computed(() => {
    const g = this.trend();
    const m = this.trendMetric();
    return !!g && !!m && metricTrend(g, m).some((p) => p.value !== null);
  });

  /** The history record's own figures (beyond the table) as a fact document. */
  readonly historyFields = [
    { key: 'questionType', label: 'Question type' },
    { key: 'difficulty', label: 'Difficulty' },
    { key: 'currentDecision', label: 'Current decision', wide: true },
    { key: 'forecastHorizonDays', label: 'Forecast horizon', unit: 'days' },
    { key: 'forecastId', label: 'Forecast id', mono: true },
    { key: 'evidenceRef', label: 'Evidence reference', mono: true },
    { key: 'modelVersion', label: 'Model version', mono: true },
  ];

  ngOnInit(): void {
    const p = this.route.snapshot.queryParams;
    this.subject.set(readStr(p, 'subject'));
    const w = readInt(p, 'window', 30)!;
    this.window.set([7, 30, 90].includes(w) ? w : 30);
    this.scored.set(['true', 'false'].includes(readStr(p, 'scored')) ? readStr(p, 'scored') : '');
    this.phase.set(readStr(p, 'phase'));
    this.awaiting.set(readStr(p, 'awaiting') === 'true');
    this.forecastPage.set(readInt(p, 'fpage', 1)!);
    this.historyPage.set(readInt(p, 'hpage', 1)!);
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('performance').subscribe(() => {
        if (!this.loading()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  syncUrl(): void {
    writeQuery(this.router, this.route, {
      subject: this.subject(),
      window: this.window() === 30 ? null : this.window(),
      scored: this.scored(),
      phase: this.phase(),
      awaiting: this.awaiting() ? 'true' : null,
      fpage: this.forecastPage() > 1 ? this.forecastPage() : null,
      hpage: this.historyPage() > 1 ? this.historyPage() : null,
    });
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  day(iso: string | null | undefined): string {
    return utcStamp(iso, false);
  }
  n(v: number | null | undefined, digits?: number): string {
    return num(v, digits);
  }
  secs(v: number | null | undefined): string {
    return duration(v);
  }
  tokens(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : compactNumber(v);
  }
  pct(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : `${Math.round(v * 100)} %`;
  }
  /** An actual is "not scored yet" until the forecast is scored, never 0. */
  actual(f: ResearchForecast, text: string): string {
    return f.scoredAtUtc === null && text === '—' ? 'not scored yet' : text;
  }
  level(l: string): string {
    return levelLabel(l);
  }
  durabilityState(d: string): RkState {
    return riState('followUp', d);
  }
  subjectLabel(s: string): string {
    return s === 'AgentRole' ? 'Agent role' : humanize(s);
  }
  subjectText(g: Pick<SubjectWindows, 'subject' | 'subjectKey'>): string {
    return g.subject === 'Programme' ? `Programme #${g.subjectKey}` : g.subjectKey;
  }
  /** Programmes open their record, agent roles their runs (`agents?role=`); methods have no page. */
  subjectRoute(
    g: Pick<SubjectWindows, 'subject' | 'subjectKey'>,
  ): { route: (string | number)[]; query: Record<string, string> | null } | null {
    if (g.subject === 'Programme')
      return { route: [INTEL, 'programmes', g.subjectKey], query: null };
    if (g.subject === 'AgentRole')
      return { route: [INTEL, 'agents'], query: { role: g.subjectKey } };
    return null;
  }
  metricLabel(key: string): string {
    return this.columns().find((c) => c.key === key)?.label ?? key;
  }
  metricUnit(key: string): string | null {
    return this.columns().find((c) => c.key === key)?.unit ?? null;
  }
  evidenceText(json: string): string {
    try {
      const o = JSON.parse(json) as Record<string, unknown>;
      return Object.entries(o)
        .map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(', ');
    } catch {
      return json || 'not recorded';
    }
  }
  historyFacts(h: ResearchForecastRecord): Record<string, unknown> {
    return {
      questionType: h.questionType,
      difficulty: h.difficulty,
      currentDecision: h.currentDecision,
      forecastHorizonDays: h.forecastHorizonDays,
      forecastId: h.forecastId,
      evidenceRef: h.evidenceRef,
      modelVersion: h.modelVersion,
    };
  }

  openTrend(g: SubjectWindows): void {
    this.trend.set(g);
    const cur = this.trendMetric();
    if (!cur || !this.columns().some((c) => c.key === cur)) {
      this.trendMetric.set(Object.keys(g.metrics)[0] ?? this.columns()[0]?.key ?? null);
    }
  }

  loadAll(quiet = false): void {
    if (!quiet) this.refreshError.set(null);
    this.loadRecords(quiet);
    this.loadForecasts(quiet);
    this.loadHistory(quiet);
    this.loadRoles(quiet);
    this.loadChanges(quiet);
  }

  loadRecords(quiet = false): void {
    if (!quiet || !this.records().data) this.records.set(LOADING);
    this.governance
      .performance({ subject: this.subject() || null, window: this.window() })
      .subscribe({
        next: (r) =>
          this.keep(
            this.records,
            envelopeState(r, 'The performance records could not be read.'),
            quiet,
          ),
        error: (e: unknown) =>
          this.keep(
            this.records,
            failureState(e, 'The performance records could not be read.'),
            quiet,
          ),
      });
  }

  loadForecasts(quiet = false): void {
    if (!quiet || !this.forecasts().data) this.forecasts.set(LOADING);
    const s = this.scored();
    this.agents
      .forecasts({
        scored: s === '' ? null : s === 'true',
        currentPage: this.forecastPage(),
        itemCountPerPage: FORECAST_PAGE,
      })
      .subscribe({
        next: (r) =>
          this.keep(
            this.forecasts,
            envelopeState(r, 'The forecasts could not be read.', (d) => !d.data?.length),
            quiet,
          ),
        error: (e: unknown) =>
          this.keep(this.forecasts, failureState(e, 'The forecasts could not be read.'), quiet),
      });
  }

  loadHistory(quiet = false): void {
    if (!quiet || !this.history().data) this.history.set(LOADING);
    this.agents
      .forecastHistory({
        phase: this.phase() || null,
        awaitingEvidence: this.awaiting() ? true : null,
        currentPage: this.historyPage(),
        itemCountPerPage: HISTORY_PAGE,
      })
      .subscribe({
        next: (r) =>
          this.keep(
            this.history,
            envelopeState(r, 'The forecast history could not be read.', (d) => !d.data?.length),
            quiet,
          ),
        error: (e: unknown) =>
          this.keep(
            this.history,
            failureState(e, 'The forecast history could not be read.'),
            quiet,
          ),
      });
  }

  loadRoles(quiet = false): void {
    if (!quiet || !this.roles().data) this.roles.set(LOADING);
    this.agents.roles().subscribe({
      next: (r) => this.keep(this.roles, envelopeState(r, 'The roles could not be read.'), quiet),
      error: (e: unknown) =>
        this.keep(this.roles, failureState(e, 'The roles could not be read.'), quiet),
    });
  }

  loadChanges(quiet = false): void {
    if (!quiet || !this.changes().data) this.changes.set(LOADING);
    this.governance.autonomyChanges(CHANGES_TAKE).subscribe({
      next: (r) =>
        this.keep(this.changes, envelopeState(r, 'The autonomy history could not be read.'), quiet),
      error: (e: unknown) =>
        this.keep(this.changes, failureState(e, 'The autonomy history could not be read.'), quiet),
    });
  }

  /** A quiet refresh that fails keeps what is shown and says so (the stale bar). */
  private keep<T>(target: WritableSignal<PanelState<T>>, s: PanelState<T>, quiet: boolean): void {
    if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
      this.refreshError.set(s.message ?? 'The engine did not answer.');
      return;
    }
    target.set(s);
    this.readAt.set(new Date().toISOString());
  }
}
