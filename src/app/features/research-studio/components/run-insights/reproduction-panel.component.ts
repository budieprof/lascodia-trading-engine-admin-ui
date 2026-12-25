import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import type { Subscription } from 'rxjs';

import { RkConfirmActionComponent } from '@shared/components/research-kit';

import type { ResearchStudyRun } from '../../research-studio.types';
import type { ResearchReproductionReport } from '../../types/models.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  IDLE,
  LOADING,
  type PanelState,
  envelopeState,
  failureState,
  writeFailure,
} from '../../model/panel-state';
import {
  REPRODUCTION_STAGES,
  divergenceSentence,
  divergenceStageIndex,
  newReproduceKey,
  num,
  reproductionBadge,
  reproductionState,
  reproductionsAwaitVerdict,
} from '../../model/models-logic';
import {
  type ReproductionTickle,
  ReproductionWatchService,
} from '../../services/reproduction-watch.service';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { StudioFoldPipe, StudioUtcPipe } from '../studio-pipes';

/**
 * Reproduction (W5, plan §7): queue a fresh execution of a COMPLETED Development run — no reuse — compared with the
 * source stage by stage (runtime → dataset hashes → trials → fold row digests / fit keys / model digests → predictions →
 * decisions → metrics) within declared tolerances; the reports list Matched / Diverged with the FIRST divergence.
 * One idempotency key per deliberate click: a retry of the same click (network) is the same reproduction.
 *
 * Review fix (2026-12-16): the verdict arrives LIVE — a `researchStudioReproduction` push (source or reproduction run
 * id = this run, or the reproduction this view queued) tickles a re-read; while a verdict is awaited a safety read runs
 * on W7's cadence (every 10 s while the hub is down — the polling fallback). On a REPRODUCTION run the same panel is the
 * run's parity section (`role: reproduction`; before the worker writes the report one entry `Pending` / `NotProduced`).
 */
@Component({
  selector: 'app-rs-reproduction-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, PanelStateComponent, StudioFoldPipe, RkConfirmActionComponent],
  providers: [ReproductionWatchService],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    @if (canReproduce()) {
      <div class="row" role="group" aria-label="Reproduce this run">
        <label class="field">
          Probability tolerance
          <input
            class="input"
            type="number"
            step="any"
            min="0"
            [value]="probTol()"
            placeholder="1e-9 (default)"
            (change)="probTol.set($any($event.target).value)"
          />
        </label>
        <label class="field">
          Metric tolerance
          <input
            class="input"
            type="number"
            step="any"
            min="0"
            [value]="metricTol()"
            placeholder="1e-9 (default)"
            (change)="metricTol.set($any($event.target).value)"
          />
        </label>
        <label class="small"
          ><input
            type="checkbox"
            [checked]="identicalModels()"
            (change)="identicalModels.set($any($event.target).checked)"
          />
          require identical model digests</label
        >
        <!-- Kit §10: reproducing queues a worker run (it spends compute) — one click never queues it. -->
        <rk-confirm-action
          label="Reproduce this run…"
          title="Reproduce this run"
          summary="Queues a Reproduction run that refits this run's frozen revision on a worker and compares every prediction and metric with the source run."
          [changes]="[
            'A new Reproduction run is queued for run #' +
              run().id +
              ' (it uses worker time like any run).',
            'Its parity report appears here when the worker publishes it.',
          ]"
          [unchanged]="[
            'Run #' + run().id + ', its trials and its results stay exactly as they are.',
            'No draft, revision, release or binding changes.',
          ]"
          undo="Cannot be undone once queued; the reproduction can be cancelled like any run."
          confirmLabel="Reproduce this run"
          variant="secondary"
          [busy]="submitting()"
          busyLabel="Queuing…"
          testId="rs-reproduce"
          (confirmed)="reproduce()"
        />
      </div>
    } @else if (!isReproduction() && reason(); as why) {
      <p class="muted small">{{ why }}</p>
    }
    @if (awaiting()) {
      <p class="muted small" data-testid="rs-reproduction-watch">
        {{
          watch.mode() === 'live'
            ? 'Live: the verdict appears here as soon as the reproduction run publishes it.'
            : 'The live connection is down: checking for the verdict every 10 seconds.'
        }}
      </p>
    }
    <p class="sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
    @if (submitError(); as e) {
      <p class="err" role="alert">{{ e }}</p>
    }
    @if (queued(); as q) {
      @if (!queuedVerdictIn()) {
        <p class="note small" role="status" data-testid="rs-reproduction-queued-line">
          Reproduction run #{{ q }} queued.
          <button type="button" class="link" (click)="openRun.emit({ runId: q })">Open it</button>
        </p>
      }
      @if (queuedAwaiting()) {
        <div class="panel" data-testid="rs-reproduction-queued">
          <div class="panel__head">
            <h4>
              Reproduction run #{{ q }} ·
              <span class="badge badge--warn">Pending</span>
            </h4>
          </div>
          <p class="muted small">
            Queued for a fresh execution (no reuse); the verdict is compared stage by stage when it
            finishes.
          </p>
        </div>
      }
    }
    <app-rs-panel-state
      [state]="state()"
      [emptyText]="
        isReproduction()
          ? 'The reproduction report is not available yet.'
          : 'This run has not been reproduced yet.'
      "
      loadingText="Loading reproductions…"
      (retry)="load()"
    />
    @for (r of state().data ?? []; track r.id) {
      @let st = stateOf(r);
      <div class="panel" [attr.data-testid]="'rs-reproduction-' + r.id">
        <div class="panel__head">
          <h4>
            {{ r.id === 0 ? 'Reproduction run #' + r.reproductionRunId : 'Reproduction #' + r.id }}
            ·
            <span
              class="badge"
              [class.badge--ok]="st === 'matched'"
              [class.badge--bad]="st === 'diverged'"
              [class.badge--warn]="st === 'pending' || st === 'notProduced'"
              data-testid="rs-reproduction-verdict"
            >
              {{ badge(r) }}
            </span>
          </h4>
          @if (r.role === 'reproduction' || r.reproductionRunId === run().id) {
            @if (r.sourceRunId) {
              <button type="button" class="link" (click)="openRun.emit({ runId: r.sourceRunId })">
                Open source run #{{ r.sourceRunId }}
              </button>
            }
          } @else {
            <button
              type="button"
              class="link"
              (click)="openRun.emit({ runId: r.reproductionRunId })"
            >
              Open run #{{ r.reproductionRunId }}
            </button>
          }
        </div>
        @if (st === 'pending' && !r.report) {
          <p class="muted small" data-testid="rs-reproduction-pending">
            Reproduction run #{{ r.reproductionRunId }} is
            {{ (r.reproductionRunState || 'queued').toLowerCase() }}: the comparison with source run
            #{{ r.sourceRunId }} is written when it finishes.
          </p>
        }
        @if (st === 'notProduced') {
          <p class="note note--bad small" role="note" data-testid="rs-reproduction-not-produced">
            Run #{{ r.reproductionRunId }} ended ({{ r.reproductionRunState || 'not completed' }})
            without a comparison report{{ r.errorMessage ? ': ' + r.errorMessage : '.' }}
          </p>
        }
        <p class="muted small">
          @if (r.id === 0) {
            queued {{ r.createdAtUtc | rsUtc: 'd MMM y, HH:mm' }}
          } @else {
            {{ r.createdAtUtc | rsUtc: 'd MMM y, HH:mm' }} · source worker
            {{ r.sourceWorkerId ?? '—' }} · replay worker {{ r.replayWorkerId ?? '—' }}
            @if (r.sameWorkerProcess) {
              ·
              <span
                class="badge badge--warn"
                title="Both executions ran in the same worker process: a match proves less"
                >same worker process</span
              >
            }
          }
        </p>
        @if (r.report?.firstDivergence ?? null; as d) {
          <div class="note note--bad" role="note" data-testid="rs-first-divergence">
            <strong>{{ divergenceSentence(d) }}</strong>
            <dl class="kv">
              <dt>Stage</dt>
              <dd>{{ d.stage }}</dd>
              <dt>Trial</dt>
              <dd>{{ d.trialKey ?? '—' }}</dd>
              <dt>Fold</dt>
              <dd>{{ d.fold | rsFold: 'n' }}</dd>
              <dt>Symbol</dt>
              <dd>{{ d.symbol ?? '—' }}</dd>
              <dt>Decision</dt>
              <dd>
                {{ d.decisionTimeUtc ? (d.decisionTimeUtc | rsUtc: 'd MMM y, HH:mm') : '—' }}
              </dd>
              <dt>Expected</dt>
              <dd>
                <code>{{ d.expected }}</code>
              </dd>
              <dt>Actual</dt>
              <dd>
                <code>{{ d.actual }}</code>
              </dd>
              <dt>Detail</dt>
              <dd>{{ d.detail }}</dd>
            </dl>
            <ol class="small" aria-label="Comparison stages">
              @for (s of stages; track s; let i = $index) {
                <li>
                  {{ s }} —
                  {{
                    i < divergenceStageIndex(d.stage)
                      ? 'matched'
                      : i === divergenceStageIndex(d.stage)
                        ? 'DIVERGED here'
                        : 'not compared'
                  }}
                </li>
              }
            </ol>
          </div>
        } @else if (r.firstDivergenceStage) {
          <p class="note note--bad small">
            First divergence at the {{ r.firstDivergenceStage }} stage (no detail recorded).
          </p>
        }
        @if (r.report; as rep) {
          <div class="scroll" tabindex="0" role="region" aria-label="Reproduction comparison">
            <table class="tbl">
              <tbody>
                <tr>
                  <th scope="row">Runtimes</th>
                  <td>
                    source <code>{{ rep.sourceRuntime ?? '—' }}</code> · replay
                    <code>{{ rep.replayRuntime }}</code>
                  </td>
                </tr>
                <tr>
                  <th scope="row">Tolerances</th>
                  <td>
                    probability {{ rep.tolerances.probability }} · metric
                    {{ rep.tolerances.metric }} · identical models
                    {{ rep.tolerances.requireIdenticalModels ? 'required' : 'not required' }}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Compared</th>
                  <td>{{ rep.trialsCompared }} trial(s), {{ rep.foldsCompared }} fold(s)</td>
                </tr>
                <tr>
                  <th scope="row">Prediction rows</th>
                  <td>{{ rep.rowsMatched }} of {{ rep.rowsCompared }} matched</td>
                </tr>
                <tr>
                  <th scope="row">Decisions</th>
                  <td>{{ rep.decisionsMatched }} of {{ rep.decisionsCompared }} matched</td>
                </tr>
                <tr>
                  <th scope="row">Max differences</th>
                  <td>
                    raw {{ num(rep.maxRawDifference, 12) }} · calibrated
                    {{ num(rep.maxCalibratedDifference, 12) }} · metric
                    {{ num(rep.maxMetricDifference, 12) }}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Model digest mismatches</th>
                  <td>{{ rep.modelDigestMismatches }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          @for (n of rep.notes; track $index) {
            <p class="muted small">{{ n }}</p>
          }
        }
      </div>
    }
  `,
})
export class ReproductionPanelComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly run = input.required<ResearchStudyRun>();
  readonly active = input(false);
  /** studio.run and an editable study (the parent decides). */
  readonly allowed = input(false);
  /**
   * True while some Reproduction run of the study has not finished: the run DTO does not say which run it reproduces, so
   * a source run opened after a reload keeps its safety read while any reproduction is in flight.
   */
  readonly reproductionsInFlight = input(false);
  readonly openRun = output<{ runId: number; trialId?: number | null }>();

  readonly state = signal<PanelState<ResearchReproductionReport[]>>(IDLE);
  readonly submitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly queued = signal<number | null>(null);
  readonly probTol = signal('');
  readonly metricTol = signal('');
  readonly identicalModels = signal(false);
  readonly stages = REPRODUCTION_STAGES;
  readonly num = num;
  readonly divergenceSentence = divergenceSentence;
  readonly divergenceStageIndex = divergenceStageIndex;
  readonly stateOf = reproductionState;
  readonly badge = reproductionBadge;
  readonly watch = inject(ReproductionWatchService);
  readonly announcement = signal('');

  readonly isReproduction = computed(() => this.run().kind === 'Reproduction');
  /** The reproduction queued from this view, while the list does not show it yet. */
  readonly queuedAwaiting = computed(() => {
    const q = this.queued();
    return q != null && !(this.state().data ?? []).some((r) => r.reproductionRunId === q);
  });
  /** Re-review B7: the queued reproduction's verdict (or its end without one) is listed — the "queued" line goes. */
  readonly queuedVerdictIn = computed(() => {
    const q = this.queued();
    return (
      q != null &&
      (this.state().data ?? []).some(
        (r) => r.reproductionRunId === q && reproductionState(r) !== 'pending',
      )
    );
  });
  /** A verdict is still awaited for this run. */
  readonly awaiting = computed(() => {
    const st = this.state();
    if (st.status !== 'ready' && st.status !== 'empty') return false;
    return (
      reproductionsAwaitVerdict(st.data, this.queued()) ||
      (!this.isReproduction() && this.reproductionsInFlight())
    );
  });

  /** One key per deliberate click; a re-sent request of the same click reuses it (the engine is idempotent per key). */
  private pendingKey: string | null = null;
  private sub: Subscription | null = null;
  private loadedFor: number | null = null;

  readonly reason = computed(() => {
    const r = this.run();
    if (r.kind !== 'Development') return 'Only Development runs are reproduced.';
    if (r.status !== 'Completed') return 'A run is reproduced once it has completed.';
    if (!this.allowed()) return 'Reproducing needs studio.run on a study you can edit.';
    return null;
  });
  readonly canReproduce = computed(() => this.reason() === null);

  constructor() {
    effect(() => {
      const id = this.run().id;
      const on = this.active();
      untracked(() => {
        if (on && this.loadedFor !== id) {
          this.queued.set(null);
          this.submitError.set(null);
          this.announcement.set('');
          this.pendingKey = null;
          this.load();
          this.watch.start({
            accept: (t) => this.concerns(t),
            onTickle: (t) => this.refresh(t),
            needsSafetyPoll: () => this.awaiting(),
          });
        } else if (!on) {
          this.watch.stop();
          this.loadedFor = null;
        }
      });
    });
    // What the safety read depends on changed (a verdict arrived, a run finished): re-evaluate its schedule.
    effect(() => {
      void this.awaiting();
      untracked(() => this.watch.schedule());
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  /** A push concerns this view when it names this run (as source or reproduction) or the reproduction queued here. */
  private concerns(t: ReproductionTickle): boolean {
    const id = this.run().id;
    const q = this.queued();
    return (
      t.sourceRunId === id || t.reproductionRunId === id || (q != null && t.reproductionRunId === q)
    );
  }

  /** A tickle (or a safety / reconnect catch-up) re-reads the reports without blanking the ones on screen. */
  private refresh(t: ReproductionTickle | null): void {
    if (t?.summary) this.announcement.set(t.summary);
    this.load(true);
  }

  /** `quiet` keeps the current reports on screen while re-reading (a live refresh never flashes "Loading"). */
  load(quiet = false): void {
    const id = this.run().id;
    this.loadedFor = id;
    this.sub?.unsubscribe();
    const shown = this.state().data;
    if (!quiet || !shown) this.state.set(LOADING);
    this.sub = this.api.reproductions(id).subscribe({
      next: (r) => {
        const next = envelopeState(r, 'The reproductions could not be read.');
        // A failed quiet refresh keeps what is shown (the next tickle or safety read tries again).
        if (quiet && shown && next.status !== 'ready' && next.status !== 'empty') return;
        this.state.set(next);
      },
      error: (e: unknown) => {
        if (quiet && shown) return;
        this.state.set(failureState(e, 'The reproductions could not be read.'));
      },
    });
  }

  reproduce(): void {
    if (!this.canReproduce() || this.submitting()) return;
    const tol = (raw: string): number | null | 'bad' => {
      const t = raw.trim();
      if (!t) return null;
      const v = Number(t);
      return Number.isFinite(v) && v >= 0 ? v : 'bad';
    };
    const p = tol(this.probTol());
    const m = tol(this.metricTol());
    if (p === 'bad' || m === 'bad') {
      this.submitError.set('Tolerances are non-negative numbers (blank = the engine default).');
      return;
    }
    const runId = this.run().id;
    this.pendingKey ??= newReproduceKey(runId);
    this.submitting.set(true);
    this.submitError.set(null);
    this.api
      .reproduce(runId, {
        idempotencyKey: this.pendingKey,
        probabilityTolerance: p,
        metricTolerance: m,
        requireIdenticalModels: this.identicalModels() || null,
      })
      .subscribe({
        next: (r) => {
          this.submitting.set(false);
          if (r.status && r.data) {
            this.queued.set(r.data);
            this.pendingKey = null; // the next click is a new reproduction
            this.load();
          } else {
            this.submitError.set(r.message ?? 'The reproduction was not queued.');
          }
        },
        error: (e: unknown) => {
          this.submitting.set(false);
          // The key is kept: retrying this click cannot queue a second reproduction.
          this.submitError.set(writeFailure(e, 'The reproduction was not queued.').message);
        },
      });
  }
}
