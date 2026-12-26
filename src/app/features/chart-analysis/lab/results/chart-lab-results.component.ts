import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { LOADING } from '@features/research-studio/model/panel-state';
import {
  concerns,
  labEnvelope,
  labFailure,
  type LabState,
} from '@features/research-studio/laboratory/model/lab.logic';
import { LabActivityService } from '@features/research-studio/laboratory/services/lab-context.service';
import type { LabInvestigation } from '@features/research-studio/laboratory/types/lab.types';

import {
  CHART_LAB_PERMISSIONS,
  type ChartLabPort,
  type ChartViewportTarget,
} from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { FirstLossPrimitive } from './first-loss-primitive';
import { ChartLabResultsApi } from './results-api';
import {
  AL2_WAITING,
  DEVELOPMENT_DATA,
  EMPTY_TEXT,
  NO_MARKS,
  attributionTarget,
  cutOf,
  investigationLinks,
  labAttributionLink,
  labInvestigationLink,
  resultMarks,
  selectionTarget,
  snapshotCaption,
  snapshotFileName,
  trialTarget,
  utcText,
  type ResultsAttribution,
  type ResultsTrial,
} from './results-model';
import { downloadPng, withCaption } from './snapshot';
import { TrialWindowsPrimitive } from './trial-windows-primitive';

const IDLE_STATE = { status: 'idle', data: null, message: null } as const;

interface TrialsData {
  rows: ResultsTrial[];
  total: number | null;
  page: number;
}

/** The page's zone offset when the port offers one (lead request: `ChartLabPort.timezoneShiftMs`), else UTC. */
function zoneShiftOf(port: ChartLabPort): (ms: number) => number {
  const p = port as ChartLabPort & { timezoneShiftMs?: (ms: number) => number };
  return (ms) => (typeof p.timezoneShiftMs === 'function' ? p.timezoneShiftMs(ms) : 0);
}

function positiveId(v: string | null): number | null {
  if (!v || !/^[1-9]\d{0,15}$/.test(v)) return null;
  return Number(v);
}

/**
 * P2-C · laboratory results on the chart (Results tab, behind `chart-lab`). Reads the attribution and investigation the
 * operator chose (ChartLabState), words every read state, draws the engine's instants on the price pane (attribution
 * window, first-loss mark, chain ticks, trial windows — nothing after the information cut), returns the chart to each
 * record's own viewport, and saves a redacted PNG locally. Nothing is evaluated here: every number is the engine's.
 */
@Component({
  selector: 'app-chart-lab-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  providers: [LabActivityService],
  styles: `
    :host {
      display: block;
      color: var(--text, #1f2328);
    }
    section {
      margin: 0 0 10px;
    }
    h3 {
      font-size: 12px;
      font-weight: 600;
      margin: 0 0 4px;
    }
    .muted {
      color: var(--text-muted, #656d76);
    }
    .chip {
      display: inline-block;
      font-size: 10px;
      padding: 0 6px;
      border-radius: 999px;
      border: 1px solid var(--warning, #bf8700);
      color: var(--warning, #9a6700);
      margin-left: 4px;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 2px 8px;
      margin: 0;
    }
    dt {
      color: var(--text-muted, #656d76);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    ul {
      margin: 2px 0;
      padding-left: 16px;
    }
    button {
      font: inherit;
      font-size: 11px;
      padding: 1px 8px;
      border-radius: 4px;
      border: 1px solid var(--border, #c9ced6);
      background: var(--surface, #fff);
      color: inherit;
      cursor: pointer;
    }
    button:disabled {
      cursor: default;
      opacity: 0.6;
    }
    .state {
      padding: 4px 6px;
      border-radius: 4px;
      background: var(--surface-muted, #f6f8fa);
    }
    .row {
      display: flex;
      gap: 6px;
      align-items: baseline;
      flex-wrap: wrap;
    }
    .trace {
      font-style: italic;
    }
    a {
      color: var(--accent, #2962ff);
    }
  `,
  template: `
    @if (!canRead()) {
      <p class="state" data-testid="chart-lab-results-needs"
        >Needs lab.read to show laboratory results.</p
      >
    } @else if (state.attributionId() === null && state.investigationId() === null) {
      <p class="state" data-testid="chart-lab-results-empty">{{ emptyText }}</p>
      @if (state.selection(); as sel) {
        <div class="row">
          <span class="muted">Selection {{ sel.symbol }} {{ sel.timeframe }}</span>
          <span class="chip">{{ dev }}</span>
          <button
            type="button"
            data-testid="chart-lab-results-goto-selection"
            (click)="goToSelection()"
          >
            Show on chart
          </button>
        </div>
      }
    } @else {
      <p class="muted" data-testid="chart-lab-results-dev">
        Everything here ran on a window seen on the chart: {{ dev }}, never a confirmation or
        holdout window.
      </p>
      @if (refreshNote()) {
        <p class="state" data-testid="chart-lab-results-refresh-failed">{{ refreshNote() }}</p>
      }
      @if (cut() !== null) {
        <p class="muted" data-testid="chart-lab-results-cut">
          Information cut {{ utc(cut()) }}: nothing after it is drawn.
          @if (marks().hiddenByCut.length) {
            Hidden after the cut: {{ marks().hiddenByCut.join(', ') }}.
          }
        </p>
      }

      @if (state.attributionId() !== null) {
        <section data-testid="chart-lab-results-attribution">
          <h3
            >Attribution #{{ state.attributionId() }} <span class="chip">{{ dev }}</span></h3
          >
          @switch (attr().status) {
            @case ('loading') {
              <p class="state" data-testid="chart-lab-results-attr-loading"
                >Reading the attribution…</p
              >
            }
            @case ('ready') {
              @if (attr().data; as a) {
                <dl>
                  <dt>Status</dt>
                  <dd>{{ a.status ?? 'not sent' }}</dd>
                  <dt>Subject</dt>
                  <dd>{{ a.subjectKind ?? '?' }} #{{ a.subjectId ?? '?' }}</dd>
                  <dt>Market</dt>
                  <dd>{{ a.symbol || 'not sent' }} {{ a.timeframe }}</dd>
                  <dt>Window</dt>
                  <dd data-testid="chart-lab-results-attr-window"
                    >{{ utc(a.fromMs) }} → {{ utc(a.toMs) }}</dd
                  >
                  <dt>Stage</dt>
                  <dd data-testid="chart-lab-results-stage">{{ a.lossStage ?? 'not sent' }}</dd>
                  <dt>Rule</dt>
                  <dd data-testid="chart-lab-results-rule">{{
                    a.firstLoss?.rule ?? 'not sent'
                  }}</dd>
                  <dt>Idealised value</dt>
                  <dd data-testid="chart-lab-results-idealised">{{ num(a.idealisedValue) }}</dd>
                  <dt>Realistic value</dt>
                  <dd data-testid="chart-lab-results-realistic">{{ num(a.realisticValue) }}</dd>
                  <dt>Interaction residual</dt>
                  <dd data-testid="chart-lab-results-residual">{{ num(a.interactionResidual) }}</dd>
                  <dt>Efficiency error</dt>
                  <dd data-testid="chart-lab-results-efficiency">{{ num(a.efficiencyError) }}</dd>
                  <dt>Trials recorded</dt>
                  <dd data-testid="chart-lab-results-trial-count">{{ num(a.trialCount) }}</dd>
                  <dt>Opportunities</dt>
                  <dd>{{ num(a.opportunityCount) }}</dd>
                </dl>
                <h3 style="margin-top: 6px"
                  >Shares (as sent{{ a.method ? ', ' + a.method : '' }})</h3
                >
                @if (a.shares.length) {
                  <ul data-testid="chart-lab-results-shares">
                    @for (s of a.shares; track $index) {
                      <li>
                        {{ s.player }}: {{ num(s.value) }}
                        @if (s.minMarginal !== null || s.maxMarginal !== null) {
                          <span class="muted"
                            >(marginal {{ num(s.minMarginal) }} … {{ num(s.maxMarginal) }})</span
                          >
                        }
                      </li>
                    }
                  </ul>
                  @if (a.total !== null) {
                    <p class="muted">Total as sent: {{ num(a.total) }}</p>
                  }
                } @else if (a.sharesRaw) {
                  <p data-testid="chart-lab-results-shares-raw"
                    ><code>{{ a.sharesRaw }}</code></p
                  >
                } @else {
                  <p class="muted">No shares sent.</p>
                }
                @if (a.refusal) {
                  <p class="state" data-testid="chart-lab-results-refusal">
                    Refused{{ a.refusal.code ? ' (' + a.refusal.code + ')' : '' }}:
                    {{ a.refusal.reason }}
                  </p>
                }
                @if (a.firstLoss; as fl) {
                  <h3 style="margin-top: 6px">First loss</h3>
                  <dl data-testid="chart-lab-results-first-loss">
                    <dt>First fill divergence</dt>
                    <dd data-testid="chart-lab-results-fl-time">{{ utc(fl.atMs) }}</dd>
                    <dt>Responsible step</dt>
                    <dd>{{ fl.responsibleStep ?? 'none (not where the effect died)' }}</dd>
                    <dt>Label</dt>
                    <dd>{{ fl.firstDivergenceLabel ?? 'not sent' }}</dd>
                    @if (fl.fillDivergenceCause) {
                      <dt>Cause</dt>
                      <dd>{{ fl.fillDivergenceCause }}</dd>
                    }
                    <dt>Chain steps</dt>
                    <dd>{{ fl.chain.length }}</dd>
                    <dt>Labelled residual</dt>
                    <dd>
                      {{ num(fl.residual) }}
                      {{
                        fl.residualExplained === true
                          ? '(explained)'
                          : fl.residualExplained === false
                            ? '(not explained)'
                            : ''
                      }}
                    </dd>
                  </dl>
                  <p class="trace" data-testid="chart-lab-results-trace">
                    Trace basis: {{ fl.trace ?? 'not sent' }}
                  </p>
                }
                @if (a.hidden.length) {
                  <ul data-testid="chart-lab-results-hidden">
                    @for (h of a.hidden; track h.name) {
                      <li>{{ h.name }}: {{ h.text }}</li>
                    }
                  </ul>
                }
                <div class="row" style="margin-top: 4px">
                  <button
                    type="button"
                    data-testid="chart-lab-results-goto-attribution"
                    [disabled]="!attrTarget()"
                    (click)="goTo(attrTarget())"
                  >
                    Show on chart
                  </button>
                  @if (a.symbol && a.symbol !== chartSymbol()) {
                    <span class="muted" data-testid="chart-lab-results-attr-elsewhere">
                      On {{ a.symbol }}: not drawn on this chart.
                    </span>
                  }
                  <a [routerLink]="attrLink(a)" data-testid="chart-lab-results-attr-open"
                    >Open in the laboratory</a
                  >
                </div>
              }
            }
            @default {
              <p class="state" [attr.data-testid]="'chart-lab-results-attr-' + attr().status">
                {{ stateText(attr(), 'attribution') }}
              </p>
              <button
                type="button"
                data-testid="chart-lab-results-attr-retry"
                (click)="loadAttribution(false)"
              >
                Retry
              </button>
            }
          }
        </section>
      }

      @if (state.investigationId() !== null) {
        <section data-testid="chart-lab-results-investigation">
          <h3>Investigation #{{ state.investigationId() }}</h3>
          @switch (inv().status) {
            @case ('loading') {
              <p class="state" data-testid="chart-lab-results-inv-loading"
                >Reading the investigation…</p
              >
            }
            @case ('ready') {
              @if (inv().data; as i) {
                <dl>
                  <dt>Question</dt>
                  <dd>{{
                    i.questionTitle ?? (i.questionId !== null ? '#' + i.questionId : 'not sent')
                  }}</dd>
                  <dt>Status</dt>
                  <dd>{{ i.status }}</dd>
                  <dt>Outcome</dt>
                  <dd>{{ i.outcome ?? i.outcomeRaw ?? 'none yet' }}</dd>
                  <dt>Trials recorded</dt>
                  <dd>{{ num(i.trialCount) }}</dd>
                </dl>
                <ul data-testid="chart-lab-results-links">
                  @for (l of invLinks(); track l.label) {
                    <li>
                      @if (l.link) {
                        <a
                          [routerLink]="l.link"
                          [attr.data-testid]="'chart-lab-results-link-' + $index"
                          >{{ l.text }}</a
                        >
                      } @else {
                        <span [attr.data-testid]="'chart-lab-results-link-' + $index">{{
                          l.text
                        }}</span>
                      }
                    </li>
                  }
                </ul>
                <a
                  [routerLink]="invLink(i.investigationId)"
                  data-testid="chart-lab-results-inv-open"
                >
                  Open in the laboratory
                </a>
              }
            }
            @default {
              <p class="state" [attr.data-testid]="'chart-lab-results-inv-' + inv().status">
                {{ stateText(inv(), 'investigation') }}
              </p>
              <button
                type="button"
                data-testid="chart-lab-results-inv-retry"
                (click)="loadInvestigation(false)"
              >
                Retry
              </button>
            }
          }

          <h3 style="margin-top: 6px"
            >Trials <span class="chip">{{ dev }}</span></h3
          >
          @switch (trials().status) {
            @case ('loading') {
              <p class="state" data-testid="chart-lab-results-trials-loading"
                >Reading the trials…</p
              >
            }
            @case ('empty') {
              <p class="state" data-testid="chart-lab-results-trials-empty"
                >No trials recorded yet.</p
              >
            }
            @case ('ready') {
              @if (trials().data; as t) {
                <p class="muted" data-testid="chart-lab-results-trials-count">
                  {{ t.rows.length }} read{{
                    t.total !== null ? ' of ' + t.total + ' recorded' : ''
                  }}; {{ marks().trialBands.length }} drawn on {{ chartSymbol() }}.
                </p>
                <ul data-testid="chart-lab-results-trials">
                  @for (r of t.rows; track r.id) {
                    <li [attr.data-testid]="'chart-lab-results-trial-' + r.id">
                      #{{ r.id }} {{ r.symbol }} {{ r.timeframe }} · {{ utc(r.fromMs) }} →
                      {{ utc(r.toMs) }} ·
                      {{ r.tradeCount === null ? 'trades not sent' : r.tradeCount + ' trades' }}
                      @if (r.failure) {
                        · failed: {{ r.failure }}
                      }
                      <button
                        type="button"
                        [attr.data-testid]="'chart-lab-results-goto-trial-' + r.id"
                        [disabled]="!trialTarget(r)"
                        (click)="goTo(trialTarget(r))"
                      >
                        {{ r.symbol === chartSymbol() ? 'Show on chart' : 'Go to ' + r.symbol }}
                      </button>
                    </li>
                  }
                </ul>
                @if (t.total !== null && t.rows.length < t.total) {
                  <button
                    type="button"
                    data-testid="chart-lab-results-trials-more"
                    (click)="moreTrials()"
                  >
                    Show more
                  </button>
                }
              }
            }
            @default {
              <p class="state" [attr.data-testid]="'chart-lab-results-trials-' + trials().status">
                {{ stateText(trials(), 'trials') }}
              </p>
            }
          }
        </section>
      }

      @if (state.selection(); as sel) {
        <section class="row">
          <span class="muted"
            >Selection {{ sel.symbol }} {{ sel.timeframe }} · {{ utc(sel.fromMs) }} →
            {{ utc(sel.toMs) }}</span
          >
          <span class="chip">{{ dev }}</span>
          <button
            type="button"
            data-testid="chart-lab-results-goto-selection"
            (click)="goToSelection()"
          >
            Show on chart
          </button>
        </section>
      }

      <section data-testid="chart-lab-results-matches">
        <h3>Matches and cases</h3>
        <p class="state">{{ al2 }}</p>
      </section>

      <section class="row">
        <button type="button" data-testid="chart-lab-results-snapshot" (click)="snapshot()">
          Save a redacted snapshot (PNG)
        </button>
        @if (snapshotNote()) {
          <span class="muted" data-testid="chart-lab-results-snapshot-note">{{
            snapshotNote()
          }}</span>
        }
      </section>
    }
  `,
})
export class ChartLabResultsComponent {
  readonly port = input.required<ChartLabPort>();

  readonly state = inject(ChartLabState);
  private readonly api = inject(ChartLabResultsApi);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(LabActivityService);
  private readonly doc = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute, { optional: true });

  readonly dev = DEVELOPMENT_DATA;
  readonly al2 = AL2_WAITING;
  readonly emptyText = EMPTY_TEXT;

  readonly canRead = computed(() => this.auth.hasPermission(CHART_LAB_PERMISSIONS.labRead));

  readonly attr = signal<LabState<ResultsAttribution>>(IDLE_STATE);
  readonly inv = signal<LabState<LabInvestigation>>(IDLE_STATE);
  readonly trials = signal<LabState<TrialsData>>(IDLE_STATE);
  readonly refreshNote = signal<string | null>(null);
  readonly snapshotNote = signal<string | null>(null);

  readonly chartSymbol = computed(() => this.port().symbol().toUpperCase());
  readonly cut = computed(() =>
    cutOf(this.port().replayHeadMs(), this.state.selection(), this.state.selectionReadOnly()),
  );

  readonly marks = computed(() => {
    if (!this.canRead()) return NO_MARKS;
    const a = this.attr();
    const t = this.trials();
    return resultMarks({
      attribution: a.status === 'ready' && this.state.attributionId() !== null ? a.data : null,
      trials:
        t.status === 'ready' && this.state.investigationId() !== null ? (t.data?.rows ?? []) : [],
      chartSymbol: this.chartSymbol(),
      cutMs: this.cut(),
    });
  });

  readonly attrTarget = computed(() => {
    const a = this.attr();
    return a.status === 'ready' && a.data ? attributionTarget(a.data) : null;
  });
  readonly invLinks = computed(() => {
    const i = this.inv();
    return i.status === 'ready' && i.data ? investigationLinks(i.data) : [];
  });

  private firstLoss: FirstLossPrimitive | null = null;
  private trialWindows: TrialWindowsPrimitive | null = null;
  private detachFirstLoss: (() => void) | null = null;
  private detachTrials: (() => void) | null = null;
  private readonly inflight: Record<'attr' | 'inv' | 'trials', Subscription | null> = {
    attr: null,
    inv: null,
    trials: null,
  };

  constructor() {
    // A deep link (`?labAttribution=&labInvestigation=`, e.g. from the Studio) seeds the record once, while none is chosen.
    let seeded = false;
    const seed = this.route?.queryParamMap.subscribe((q) => {
      if (seeded) return;
      const qa = positiveId(q.get('labAttribution'));
      const qi = positiveId(q.get('labInvestigation'));
      if (qa === null && qi === null) return;
      seeded = true;
      if (qa !== null && this.state.attributionId() === null) this.state.attributionId.set(qa);
      if (qi !== null && this.state.investigationId() === null) this.state.investigationId.set(qi);
    });

    effect(() => {
      const id = this.state.attributionId();
      const can = this.canRead();
      untracked(() => {
        this.refreshNote.set(null);
        if (id === null || !can) {
          this.inflight.attr?.unsubscribe();
          this.attr.set(IDLE_STATE);
        } else this.loadAttribution(false);
      });
    });
    effect(() => {
      const id = this.state.investigationId();
      const can = this.canRead();
      untracked(() => {
        this.refreshNote.set(null);
        if (id === null || !can) {
          this.inflight.inv?.unsubscribe();
          this.inflight.trials?.unsubscribe();
          this.inv.set(IDLE_STATE);
          this.trials.set(IDLE_STATE);
        } else {
          this.loadInvestigation(false);
          this.loadTrials(false);
        }
      });
    });
    effect(() => {
      const m = this.marks();
      const port = this.port();
      untracked(() => this.draw(port, m));
    });

    const subs = [
      this.activity.changes('attribution').subscribe((t) => {
        const id = this.state.attributionId();
        if (id !== null && this.canRead() && concerns(t, 'lab-attribution', id))
          this.loadAttribution(true);
      }),
      this.activity.changes('investigation').subscribe((t) => {
        const id = this.state.investigationId();
        if (id !== null && this.canRead() && concerns(t, 'lab-investigation', id))
          this.loadInvestigation(true);
      }),
      this.activity.changes('trials').subscribe((t) => {
        const id = this.state.investigationId();
        if (id !== null && this.canRead() && concerns(t, 'lab-investigation', id))
          this.loadTrials(true);
      }),
    ];
    inject(DestroyRef).onDestroy(() => {
      seed?.unsubscribe();
      for (const s of subs) s.unsubscribe();
      for (const s of Object.values(this.inflight)) s?.unsubscribe();
      this.detachFirstLoss?.();
      this.detachTrials?.();
      this.detachFirstLoss = this.detachTrials = null;
    });
  }

  // ── reads ──

  /** `quiet` = a tickle's re-read: keep what is shown; a failure says so instead of blanking it. */
  loadAttribution(quiet: boolean): void {
    const id = this.state.attributionId();
    if (id === null) return;
    if (!quiet || this.attr().status !== 'ready') this.attr.set(LOADING);
    this.inflight.attr?.unsubscribe();
    this.inflight.attr = this.api.attribution(id).subscribe({
      next: (r) => {
        if (this.state.attributionId() !== id) return;
        const s = labEnvelope(r, 'attribution', 'The engine refused to read the attribution.');
        if (quiet && s.status !== 'ready' && this.attr().status === 'ready')
          this.refreshNote.set(
            `The attribution could not be read again: ${s.message ?? s.status}. Showing the last read.`,
          );
        else this.attr.set(s);
      },
      error: (e) => {
        if (this.state.attributionId() !== id) return;
        const s = labFailure<ResultsAttribution>(
          e,
          'attribution',
          'The attribution could not be read.',
        );
        if (quiet && this.attr().status === 'ready')
          this.refreshNote.set(
            `The attribution could not be read again: ${s.message}. Showing the last read.`,
          );
        else this.attr.set(s);
      },
    });
  }

  loadInvestigation(quiet: boolean): void {
    const id = this.state.investigationId();
    if (id === null) return;
    if (!quiet || this.inv().status !== 'ready') this.inv.set(LOADING);
    this.inflight.inv?.unsubscribe();
    this.inflight.inv = this.api.investigation(id).subscribe({
      next: (r) => {
        if (this.state.investigationId() !== id) return;
        const s = labEnvelope(r, 'investigation', 'The engine refused to read the investigation.');
        if (quiet && s.status !== 'ready' && this.inv().status === 'ready')
          this.refreshNote.set(
            `The investigation could not be read again: ${s.message ?? s.status}. Showing the last read.`,
          );
        else this.inv.set(s);
      },
      error: (e) => {
        if (this.state.investigationId() !== id) return;
        const s = labFailure<LabInvestigation>(
          e,
          'investigation',
          'The investigation could not be read.',
        );
        if (quiet && this.inv().status === 'ready')
          this.refreshNote.set(
            `The investigation could not be read again: ${s.message}. Showing the last read.`,
          );
        else this.inv.set(s);
      },
    });
  }

  /** Page 1 (≤ 50); a tickle re-reads what was shown so far from page 1. */
  loadTrials(quiet: boolean): void {
    const id = this.state.investigationId();
    if (id === null) return;
    if (!quiet || this.trials().status !== 'ready') this.trials.set(LOADING);
    this.readTrials(id, 1, [], quiet);
  }

  moreTrials(): void {
    const id = this.state.investigationId();
    const t = this.trials();
    if (id === null || t.status !== 'ready' || !t.data) return;
    this.readTrials(id, t.data.page + 1, t.data.rows, true);
  }

  private readTrials(id: number, page: number, before: ResultsTrial[], quiet: boolean): void {
    this.inflight.trials?.unsubscribe();
    this.inflight.trials = this.api.trials(id, page).subscribe({
      next: (r) => {
        if (this.state.investigationId() !== id) return;
        const s = labEnvelope(
          r,
          'trials',
          'The engine refused to read the trials.',
          (p) => !p.data?.length,
        );
        if (s.status === 'ready' && s.data) {
          const seen = new Set(before.map((x) => x.id));
          const rows = [...before, ...s.data.data.filter((x) => !seen.has(x.id))];
          this.trials.set({
            status: 'ready',
            data: { rows, total: s.data.pager?.totalItemCount ?? null, page },
            message: null,
          });
        } else if (s.status === 'empty' && before.length === 0) {
          this.trials.set({ status: 'empty', data: null, message: null });
        } else if (quiet && this.trials().status === 'ready') {
          this.refreshNote.set(
            `The trials could not be read again: ${s.message ?? s.status}. Showing the last read.`,
          );
        } else {
          this.trials.set({
            status: s.status,
            data: null,
            message: s.message,
          } as LabState<TrialsData>);
        }
      },
      error: (e) => {
        if (this.state.investigationId() !== id) return;
        const s = labFailure<TrialsData>(e, 'trials', 'The trials could not be read.');
        if (quiet && this.trials().status === 'ready')
          this.refreshNote.set(
            `The trials could not be read again: ${s.message}. Showing the last read.`,
          );
        else this.trials.set(s);
      },
    });
  }

  // ── chart ──

  private draw(port: ChartLabPort, m: ReturnType<typeof resultMarks>): void {
    const fl = { band: m.attributionBand, mark: m.firstLoss, ticks: m.ticks };
    const hasFl = !!(fl.band || fl.mark || fl.ticks.length);
    if (hasFl) {
      if (!this.firstLoss) this.firstLoss = new FirstLossPrimitive(zoneShiftOf(port));
      this.firstLoss.set(fl);
      if (!this.detachFirstLoss) this.detachFirstLoss = port.attachPricePrimitive(this.firstLoss);
    } else if (this.detachFirstLoss) {
      this.detachFirstLoss();
      this.detachFirstLoss = null;
    }
    if (m.trialBands.length) {
      if (!this.trialWindows) this.trialWindows = new TrialWindowsPrimitive(zoneShiftOf(port));
      this.trialWindows.set(m.trialBands);
      if (!this.detachTrials) this.detachTrials = port.attachPricePrimitive(this.trialWindows);
    } else if (this.detachTrials) {
      this.detachTrials();
      this.detachTrials = null;
    }
  }

  goTo(target: ChartViewportTarget | null): void {
    if (target) this.port().goTo(target);
  }

  goToSelection(): void {
    const s = this.state.selection();
    if (s) this.port().goTo(selectionTarget(s));
  }

  trialTarget(t: ResultsTrial): ChartViewportTarget | null {
    return trialTarget(t);
  }

  // ── snapshot ──

  snapshot(): void {
    const port = this.port();
    const a = this.attr();
    const at = a.status === 'ready' ? a.data : null;
    const view = port.visibleRangeMs();
    const input = {
      symbol: port.symbol(),
      timeframe: port.timeframe(),
      fromMs: at?.fromMs ?? view?.fromMs ?? null,
      toMs: at?.toMs ?? view?.toMs ?? null,
      investigationId: this.state.investigationId(),
      attributionId: this.state.attributionId(),
      nowMs: Date.now(),
    };
    const title = `${input.symbol} ${input.timeframe} · laboratory results · ${DEVELOPMENT_DATA}`;
    const chart = port.snapshotCanvas(title);
    if (!chart) {
      this.snapshotNote.set('The chart is not drawn: nothing was saved.');
      return;
    }
    const out = withCaption(this.doc, chart, snapshotCaption(input));
    const name = snapshotFileName(input);
    if (!out || !downloadPng(this.doc, out, name)) {
      this.snapshotNote.set('The browser would not render the snapshot: nothing was saved.');
      return;
    }
    this.snapshotNote.set(`Saved ${name} on this computer (nothing uploaded).`);
  }

  // ── words ──

  stateText(s: LabState<unknown>, what: string): string {
    switch (s.status) {
      case 'unavailable':
        return 'Not on this engine: it does not serve the laboratory yet.';
      case 'disabled':
        return `Switched off: ${s.message ?? 'this laboratory capability is off.'}`;
      case 'notFound':
        return s.message ?? `The ${what} is hidden from you or does not exist.`;
      case 'forbidden':
        return `Refused: ${s.message ?? 'needs lab.read.'}`;
      case 'empty':
        return `No ${what}.`;
      case 'idle':
        return '';
      default:
        return s.message ?? `The ${what} could not be read.`;
    }
  }

  utc(ms: number | null): string {
    return utcText(ms);
  }

  num(v: number | null | undefined): string {
    return v === null || v === undefined ? 'not sent' : String(v);
  }

  attrLink(a: ResultsAttribution): (string | number)[] {
    return labAttributionLink(a);
  }

  invLink(id: number): (string | number)[] {
    return labInvestigationLink(id);
  }
}
