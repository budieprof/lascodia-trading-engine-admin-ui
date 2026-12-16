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
import { DatePipe } from '@angular/common';
import type { Subscription } from 'rxjs';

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
  reproductionState,
} from '../../model/models-logic';
import { PanelStateComponent } from '../panel-state/panel-state.component';

/**
 * Reproduction (W5, plan §7): queue a fresh execution of a COMPLETED Development run — no reuse — compared with the
 * source stage by stage (runtime → dataset hashes → trials → fold row digests / fit keys / model digests → predictions →
 * decisions → metrics) within declared tolerances; the reports list Matched / Diverged with the FIRST divergence.
 * One idempotency key per deliberate click: a retry of the same click (network) is the same reproduction.
 */
@Component({
  selector: 'app-rs-reproduction-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, PanelStateComponent],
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
        <button
          type="button"
          class="btn"
          [disabled]="submitting()"
          (click)="reproduce()"
          data-testid="rs-reproduce"
        >
          {{ submitting() ? 'Queuing…' : 'Reproduce this run' }}
        </button>
      </div>
    } @else if (reason(); as why) {
      <p class="muted small">{{ why }}</p>
    }
    @if (submitError(); as e) {
      <p class="err" role="alert">{{ e }}</p>
    }
    @if (queued(); as q) {
      <p class="note small" role="status">
        Reproduction run #{{ q }} queued.
        <button type="button" class="link" (click)="openRun.emit({ runId: q })">Open it</button>
      </p>
    }
    <app-rs-panel-state
      [state]="state()"
      emptyText="This run has not been reproduced yet."
      loadingText="Loading reproductions…"
      (retry)="load()"
    />
    @for (r of state().data ?? []; track r.id) {
      @let st = stateOf(r);
      <div class="panel" [attr.data-testid]="'rs-reproduction-' + r.id">
        <div class="panel__head">
          <h4>
            Reproduction #{{ r.id }} ·
            <span
              class="badge"
              [class.badge--ok]="st === 'matched'"
              [class.badge--bad]="st === 'diverged'"
              [class.badge--warn]="st === 'pending'"
            >
              {{
                st === 'matched'
                  ? 'Matched'
                  : st === 'diverged'
                    ? 'Diverged'
                    : r.status || 'Pending'
              }}
            </span>
          </h4>
          <button type="button" class="link" (click)="openRun.emit({ runId: r.reproductionRunId })">
            Open run #{{ r.reproductionRunId }}
          </button>
        </div>
        <p class="muted small">
          {{ r.createdAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC · source worker
          {{ r.sourceWorkerId ?? '—' }} · replay worker {{ r.replayWorkerId ?? '—' }}
          @if (r.sameWorkerProcess) {
            ·
            <span
              class="badge badge--warn"
              title="Both executions ran in the same worker process: a match proves less"
              >same worker process</span
            >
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
              <dd>{{ d.fold ?? '—' }}</dd>
              <dt>Symbol</dt>
              <dd>{{ d.symbol ?? '—' }}</dd>
              <dt>Decision</dt>
              <dd>
                {{
                  d.decisionTimeUtc
                    ? (d.decisionTimeUtc | date: 'd MMM y, HH:mm' : 'UTC') + ' UTC'
                    : '—'
                }}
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
          this.pendingKey = null;
          this.load();
        }
      });
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  load(): void {
    const id = this.run().id;
    this.loadedFor = id;
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api.reproductions(id).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The reproductions could not be read.')),
      error: (e: unknown) =>
        this.state.set(failureState(e, 'The reproductions could not be read.')),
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
