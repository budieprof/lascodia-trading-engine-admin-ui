import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { forecastRow, humanize } from '../../model/ri-briefing';
import {
  compactNumber,
  formatSeconds,
  latestPerSubject,
  levelLabel,
  prettyJson,
  recordMetrics,
} from '../../model/ri-logic';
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

/**
 * Research performance (FR-19, plan §13.5, vision §11): measured quality instead of human review — per agent role, per
 * method and per programme (Critic–rule agreement, replication, untraceable figures, cost and exposure per resolved
 * question …), the Director's forecasts scored against what happened and its per-step forecast history (FR-32), the roles' prompts and models, and the automatic
 * autonomy promotions and demotions with the evidence that triggered them (FR-22).
 */
@Component({
  selector: 'app-ri-performance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Research performance</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
    </div>
    <p class="muted small">
      Quality is measured, not reviewed: these records drive automatic autonomy promotion and
      demotion.
    </p>

    <section class="panel" aria-labelledby="ri-perf-h">
      <h3 id="ri-perf-h">Metrics per subject</h3>
      <div class="filters">
        <label>
          Subject
          <select
            [ngModel]="subject()"
            (ngModelChange)="subject.set($event); loadRecords()"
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
            [ngModel]="window()"
            (ngModelChange)="window.set(+$event); loadRecords()"
            data-testid="ri-performance-window"
          >
            <option [ngValue]="7">7 days</option>
            <option [ngValue]="30">30 days</option>
            <option [ngValue]="90">90 days</option>
          </select>
        </label>
      </div>

      <app-rs-panel-state
        [state]="records()"
        emptyText="No performance records in this window yet — they are produced daily once agents have run."
        (retry)="loadRecords()"
      />
      @for (r of latest(); track r.id) {
        <article
          class="panel"
          [attr.data-testid]="'ri-performance-record-' + r.subject + '-' + r.subjectKey"
        >
          <div class="panel__head">
            <h4>
              {{ humanize(r.subject) }}:
              @if (r.subject === 'Programme') {
                <a [routerLink]="['/research-studio/intelligence/programmes', r.subjectKey]"
                  >programme #{{ r.subjectKey }}</a
                >
              } @else {
                {{ r.subjectKey }}
              }
            </h4>
            <span class="small muted">
              {{ r.windowStartUtc | date: 'd MMM' }} – {{ r.windowEndUtc | date: 'd MMM y' }} ·
              {{ r.source }}
            </span>
          </div>
          @let ms = metrics(r);
          @if (ms.length) {
            <div class="tbl-wrap">
              <table class="tbl">
                <caption class="sr-only">
                  Metrics of
                  {{
                    r.subject
                  }}
                  {{
                    r.subjectKey
                  }}
                </caption>
                <tbody>
                  @for (m of ms; track m.key) {
                    <tr>
                      <th scope="row">{{ m.label }}</th>
                      <td>{{ m.text }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small">No metrics recorded in this window.</p>
          }
        </article>
      }
    </section>

    <section class="panel" aria-labelledby="ri-perf-fc">
      <h3 id="ri-perf-fc">Director's forecasts</h3>
      <div class="filters">
        <label>
          Show
          <select
            [ngModel]="scored()"
            (ngModelChange)="scored.set($event); loadForecasts()"
            data-testid="ri-performance-scored"
          >
            <option value="">All</option>
            <option value="true">Scored</option>
            <option value="false">Not scored yet</option>
          </select>
        </label>
      </div>

      <app-rs-panel-state
        [state]="forecasts()"
        emptyText="No forecasts."
        (retry)="loadForecasts()"
      />
      @if (forecastRows().length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-performance-forecasts">
            <caption class="sr-only">
              Forecasts against actuals
            </caption>
            <thead>
              <tr>
                <th scope="col">Investigation</th>
                <th scope="col">Rank</th>
                <th scope="col">Compute</th>
                <th scope="col">Tokens</th>
                <th scope="col">Exposure</th>
                <th scope="col">Decision change</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              @for (f of forecastRows(); track f.id) {
                <tr>
                  <th scope="row">
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        f.investigationId,
                      ]"
                      >#{{ f.investigationId }}</a
                    >
                  </th>
                  <td>{{ f.rank }}</td>
                  <td>{{ f.compute }}</td>
                  <td>{{ f.tokens }}</td>
                  <td>{{ f.buckets }}</td>
                  <td>{{ f.decisionChange }}</td>
                  <td>{{ f.error }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-perf-hist">
      <h3 id="ri-perf-hist">Director forecast history</h3>
      <p class="muted small">
        Every selection, step, closure and later-evidence record the Director wrote (FR-32): what it
        predicted, what it cost and whether the decision held up later. Closures still awaiting
        later evidence stay listed, so deferring cannot hide them.
      </p>
      <div class="filters">
        <label>
          Phase
          <select
            [ngModel]="phase()"
            (ngModelChange)="phase.set($event); historyPage.set(1); loadHistory()"
            data-testid="ri-performance-phase"
          >
            <option value="">All</option>
            @for (ph of phases; track ph) {
              <option [value]="ph">{{ humanize(ph) }}</option>
            }
          </select>
        </label>
        <label class="row small">
          <input
            type="checkbox"
            [ngModel]="awaiting()"
            (ngModelChange)="awaiting.set($event); historyPage.set(1); loadHistory()"
            data-testid="ri-performance-awaiting"
          />
          Awaiting later evidence only
        </label>
      </div>
      <app-rs-panel-state
        [state]="history()"
        emptyText="No forecast records."
        (retry)="loadHistory()"
      />
      @if (history().data?.data; as rows) {
        @if (rows.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-performance-history">
              <caption class="sr-only">
                Director forecast history
              </caption>
              <thead>
                <tr>
                  <th scope="col">Recorded</th>
                  <th scope="col">Phase</th>
                  <th scope="col">Investigation</th>
                  <th scope="col">Rank</th>
                  <th scope="col">Predicted change / resolution</th>
                  <th scope="col">Expected vs actual</th>
                  <th scope="col">Decision held</th>
                  <th scope="col">Durability</th>
                  <th scope="col">Method / model</th>
                </tr>
              </thead>
              <tbody>
                @for (h of rows; track h.id) {
                  <tr [attr.data-testid]="'ri-performance-hist-' + h.id">
                    <th scope="row">{{ h.recordedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }}</th>
                    <td>
                      {{ humanize(h.phase) }}
                      <div class="muted small">
                        #{{ h.sequence }}{{ h.cycleKey ? ' · ' + h.cycleKey : '' }}
                      </div>
                    </td>
                    <td>
                      @if (h.investigationId) {
                        <a [routerLink]="['..', 'investigations', h.investigationId]"
                          >#{{ h.investigationId }}</a
                        >
                      } @else {
                        —
                      }
                    </td>
                    <td>
                      {{ h.rank ?? '—' }}
                      @if (h.selected !== null) {
                        <div class="small">{{ h.selected ? 'selected' : 'not selected' }}</div>
                      }
                    </td>
                    <td>
                      {{ pct(h.predictedChangeProbability) }} /
                      {{ pct(h.predictedResolutionProbability) }}
                    </td>
                    <td class="small">
                      compute {{ secs(h.expectedComputeSeconds) }} →
                      {{ secs(h.actualComputeSeconds) }}
                      <div>
                        tokens {{ num(h.expectedLlmTokens) }} → {{ num(h.actualLlmTokens) }}
                      </div>
                      <div>
                        exposure {{ num(h.remainingExposureBuckets) }} left →
                        {{ num(h.actualExposureBuckets) }} used
                      </div>
                    </td>
                    <td>
                      {{
                        h.priorDecisionRetained === null
                          ? '—'
                          : h.priorDecisionRetained
                            ? 'yes'
                            : 'no'
                      }}
                    </td>
                    <td [class]="'tone-' + durabilityTone(h.durability)">
                      {{ h.durability ?? '—' }}
                    </td>
                    <td class="small">
                      {{ h.method ?? '—' }}
                      <div class="muted">{{ h.modelVersion ?? '' }}</div>
                      @if (h.payload) {
                        <details>
                          <summary>Payload</summary>
                          <pre class="pre">{{ pretty(h.payload) }}</pre>
                        </details>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="historyPage() <= 1"
              (click)="historyPage.set(historyPage() - 1); loadHistory()"
            >
              Previous
            </button>
            <span class="small">Page {{ historyPage() }} of {{ historyPages() }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="historyPage() >= historyPages()"
              (click)="historyPage.set(historyPage() + 1); loadHistory()"
              data-testid="ri-performance-history-next"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-perf-roles">
      <h3 id="ri-perf-roles">Agent roles</h3>

      <app-rs-panel-state [state]="roles()" emptyText="No roles." (retry)="loadRoles()" />
      @if (roles().data; as rs) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-performance-roles">
            <caption class="sr-only">
              Agent roles
            </caption>
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Prompt</th>
                <th scope="col">Model tier</th>
                <th scope="col">Earned level</th>
                <th scope="col">Tools</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rs; track r.role) {
                <tr>
                  <th scope="row">{{ r.role }}</th>
                  <td class="small">
                    <code>{{ r.promptVersion }}</code>
                  </td>
                  <td>{{ r.deepTier ? 'Deep' : 'Quick' }} · {{ r.llmPurpose }}</td>
                  <td>{{ r.identityLevel ? levelLabel(r.identityLevel) : '—' }}</td>
                  <td class="small clip">{{ r.allowedTools.join(', ') || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-perf-auto">
      <h3 id="ri-perf-auto">Autonomy promotions and demotions</h3>
      <p class="muted small">
        Automatic, by measured criteria (plan §7.4); there is no human unlock.
      </p>
      <app-rs-panel-state
        [state]="changes()"
        emptyText="No level changes yet."
        (retry)="loadChanges()"
      />
      @if (changes().data; as cs) {
        <ul class="plain" data-testid="ri-performance-changes">
          @for (c of cs; track c.id) {
            <li class="panel">
              <strong [class]="c.kind === 'Demoted' ? 'tone-bad' : 'tone-ok'">{{ c.kind }}</strong>
              {{ humanize(c.subject) }} {{ c.subjectKey }}: {{ c.fromLevel }} → {{ c.toLevel }}
              <span class="small muted"
                >{{ c.atUtc | date: 'd MMM y, HH:mm' }} · policy v{{ c.policyVersion }}</span
              >
              <div class="small">{{ c.reason }}</div>
              <details>
                <summary>Evidence</summary>
                <pre class="pre">{{ pretty(c.evidenceJson) }}</pre>
              </details>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class RiPerformancePageComponent implements OnInit {
  private readonly agents = inject(RiAgentsApiService);
  private readonly governance = inject(RiGovernanceApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;
  readonly levelLabel = levelLabel;

  readonly subject = signal('');
  readonly window = signal(30);
  readonly scored = signal('');

  readonly records = signal<PanelState<ResearchPerformanceRecord[]>>(IDLE);
  readonly latest = computed(() => latestPerSubject(this.records().data ?? []));

  readonly forecasts = signal<PanelState<PagedData<ResearchForecast>>>(IDLE);
  readonly forecastRows = computed(() => (this.forecasts().data?.data ?? []).map(forecastRow));

  readonly roles = signal<PanelState<ResearchRole[]>>(IDLE);

  readonly changes = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);

  readonly phases = FORECAST_PHASES;
  readonly phase = signal('');
  readonly awaiting = signal(false);
  readonly historyPage = signal(1);
  readonly history = signal<PanelState<PagedData<ResearchForecastRecord>>>(IDLE);
  readonly historyPages = computed(() =>
    Math.max(1, Math.ceil((this.history().data?.pager?.totalItemCount ?? 0) / HISTORY_PAGE)),
  );
  readonly secs = formatSeconds;
  readonly num = compactNumber;

  pct(v: number | null): string {
    return v === null || v === undefined ? '—' : `${Math.round(v * 100)} %`;
  }

  durabilityTone(d: string | null): string {
    return d === 'Survived' ? 'ok' : d === 'Overturned' || d === 'Invalidated' ? 'bad' : 'muted';
  }

  loadHistory(): void {
    this.history.set(LOADING);
    this.agents
      .forecastHistory({
        phase: this.phase() || null,
        awaitingEvidence: this.awaiting() ? true : null,
        currentPage: this.historyPage(),
        itemCountPerPage: HISTORY_PAGE,
      })
      .subscribe({
        next: (r) =>
          this.history.set(
            envelopeState(r, 'The forecast history could not be read.', (d) => !d.data?.length),
          ),
        error: (e: unknown) =>
          this.history.set(failureState(e, 'The forecast history could not be read.')),
      });
  }

  readonly loading = computed(
    () =>
      this.records().status === 'loading' ||
      this.forecasts().status === 'loading' ||
      this.roles().status === 'loading' ||
      this.history().status === 'loading' ||
      this.changes().status === 'loading',
  );

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('performance').subscribe(() => {
        if (!this.loading()) {
          this.loadRecords(true);
          this.loadChanges(true);
        }
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  metrics(r: ResearchPerformanceRecord) {
    return recordMetrics(r);
  }

  pretty(v: unknown): string {
    return prettyJson(v);
  }

  loadAll(): void {
    this.loadRecords();
    this.loadForecasts();
    this.loadHistory();
    this.loadRoles();
    this.loadChanges();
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
        error: (e: unknown) => {
          this.keep(
            this.records,
            failureState(e, 'The performance records could not be read.'),
            quiet,
          );
        },
      });
  }

  loadForecasts(): void {
    this.forecasts.set(LOADING);
    const s = this.scored();
    this.agents.forecasts({ scored: s === '' ? null : s === 'true' }).subscribe({
      next: (r) =>
        this.forecasts.set(
          envelopeState(r, 'The forecasts could not be read.', (d) => !d.data?.length),
        ),
      error: (e: unknown) => {
        this.forecasts.set(failureState(e, 'The forecasts could not be read.'));
      },
    });
  }

  loadRoles(): void {
    this.roles.set(LOADING);
    this.agents.roles().subscribe({
      next: (r) => this.roles.set(envelopeState(r, 'The roles could not be read.')),
      error: (e: unknown) => {
        this.roles.set(failureState(e, 'The roles could not be read.'));
      },
    });
  }

  loadChanges(quiet = false): void {
    if (!quiet || !this.changes().data) this.changes.set(LOADING);
    this.governance.autonomyChanges().subscribe({
      next: (r) =>
        this.keep(this.changes, envelopeState(r, 'The autonomy history could not be read.'), quiet),
      error: (e: unknown) =>
        this.keep(this.changes, failureState(e, 'The autonomy history could not be read.'), quiet),
    });
  }

  /** A quiet refresh that fails keeps what is shown. */
  private keep<T>(
    target: { (): PanelState<T>; set(v: PanelState<T>): void },
    s: PanelState<T>,
    quiet: boolean,
  ): void {
    if (quiet && s.status !== 'ready' && target().data) return;
    target.set(s);
  }
}
