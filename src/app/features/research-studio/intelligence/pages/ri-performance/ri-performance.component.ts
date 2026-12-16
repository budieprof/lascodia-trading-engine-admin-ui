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
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { forecastRow, humanize } from '../../model/ri-briefing';
import {
  isRouteMissing,
  latestPerSubject,
  levelLabel,
  prettyJson,
  recordMetrics,
} from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import type {
  ResearchAutonomyChange,
  ResearchForecast,
  ResearchPerformanceRecord,
  ResearchRole,
} from '../../types/ri.types';

/**
 * Research performance (FR-19, plan §13.5, vision §11): measured quality instead of human review — per agent role, per
 * method and per programme (Critic–rule agreement, replication, untraceable figures, cost and exposure per resolved
 * question …), the Director's forecasts scored against what happened, the roles' prompts and models, and the automatic
 * autonomy promotions and demotions with the evidence that triggered them (FR-22).
 */
@Component({
  selector: 'app-ri-performance',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
  ],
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
      @if (recordsPending()) {
        <app-ri-pending detail="performance records are not published yet." waitsOn="feat/ri-b1" />
      } @else {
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
      @if (forecastsPending()) {
        <app-ri-pending detail="Director forecasts are not published yet." waitsOn="feat/ri-b1" />
      } @else {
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
      }
    </section>

    <section class="panel" aria-labelledby="ri-perf-roles">
      <h3 id="ri-perf-roles">Agent roles</h3>
      @if (rolesPending()) {
        <app-ri-pending detail="agent roles are not published yet." waitsOn="feat/ri-b1" />
      } @else {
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
  readonly recordsPending = signal(false);
  readonly latest = computed(() => latestPerSubject(this.records().data ?? []));

  readonly forecasts = signal<PanelState<PagedData<ResearchForecast>>>(IDLE);
  readonly forecastsPending = signal(false);
  readonly forecastRows = computed(() => (this.forecasts().data?.data ?? []).map(forecastRow));

  readonly roles = signal<PanelState<ResearchRole[]>>(IDLE);
  readonly rolesPending = signal(false);

  readonly changes = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);

  readonly loading = computed(
    () =>
      this.records().status === 'loading' ||
      this.forecasts().status === 'loading' ||
      this.roles().status === 'loading' ||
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
          if (isRouteMissing(e)) return this.recordsPending.set(true);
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
        if (isRouteMissing(e)) return this.forecastsPending.set(true);
        this.forecasts.set(failureState(e, 'The forecasts could not be read.'));
      },
    });
  }

  loadRoles(): void {
    this.roles.set(LOADING);
    this.agents.roles().subscribe({
      next: (r) => this.roles.set(envelopeState(r, 'The roles could not be read.')),
      error: (e: unknown) => {
        if (isRouteMissing(e)) return this.rolesPending.set(true);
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
