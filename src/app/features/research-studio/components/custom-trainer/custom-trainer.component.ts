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

import { FormsModule } from '@angular/forms';

import type { NotebookSession, ResearchStudyRun } from '../../research-studio.types';
import {
  foldModelMap,
  isPooledRun,
  isTrainingDataPending,
  isTrialPending,
  parseReportedMetrics,
} from '../../model/notebook-logic';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type {
  CustomTrainerContract,
  CustomTrial,
  ResearchModelImport,
  TrainingData,
} from '../../types/governance.types';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';

const POLL_MS = 5000;
const PREVIEW_ROWS = 20;

/**
 * Custom trainers (W9, contract `lascodia-custom-trainer/1`): a completed single-symbol run's fold FIT rows are rebuilt
 * by the engine and refused unless every fold's row digests equal the stored ones; reading them is a data-access event.
 * Per-fold models come back as model imports; the engine calibrates each on the run's calibration rows and scores the
 * test rows with its OWN inference. RESEARCH ONLY: a custom trial is never releasable and no user code runs in the engine.
 */
@Component({
  selector: 'app-rs-custom-trainer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, PanelStateComponent, StudioFoldPipe, StudioRPipe],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <section class="panel" aria-labelledby="rs-ct-title" data-testid="rs-custom-trainer">
      <div class="panel__head">
        <h3 id="rs-ct-title">
          Custom trainer runs
          <span class="badge badge--research">Research only — never releasable</span>
        </h3>
      </div>

      @if (contract(); as c) {
        <details data-testid="rs-ct-contract">
          <summary>Contract {{ c.version }}</summary>
          <dl class="kv small">
            <dt>Inputs</dt>
            <dd>{{ c.inputs }}</dd>
            <dt>Outputs</dt>
            <dd>{{ c.outputs }}</dd>
            <dt>Methods</dt>
            <dd>
              <ul class="plain">
                @for (m of c.methods; track m) {
                  <li>
                    <code>{{ m }}</code>
                  </li>
                }
              </ul>
            </dd>
            <dt>Artifact formats</dt>
            <dd>{{ c.artifactFormats.join(', ') }}</dd>
            <dt>Limits</dt>
            <dd>
              <ul class="plain">
                @for (l of limitRows(); track l.k) {
                  <li>{{ l.k }}: {{ l.v }}</li>
                }
              </ul>
            </dd>
          </dl>
          <h4>Protocol</h4>
          <ol class="small">
            @for (p of c.protocol; track $index) {
              <li>{{ p }}</li>
            }
          </ol>
          <h4>Rules</h4>
          <ul class="small">
            @for (r of c.rules; track $index) {
              <li>{{ r }}</li>
            }
          </ul>
          @if (knownRows().length) {
            <h4>Engine metrics (computed by the engine; a trainer may not report these names)</h4>
            <dl class="kv small" data-testid="rs-ct-known-metrics">
              @for (k of knownRows(); track k.k) {
                <dt>
                  <code>{{ k.k }}</code>
                </dt>
                <dd>{{ k.v }}</dd>
              }
            </dl>
          }
          @if (c.reportedMetricRules?.length) {
            <h4>Trainer-reported metrics</h4>
            <ul class="small">
              @for (r of c.reportedMetricRules!; track $index) {
                <li>{{ r }}</li>
              }
            </ul>
          }
        </details>
      }

      <div class="row">
        <label class="col">
          Completed run
          <select [ngModel]="runId()" (ngModelChange)="onRun($event)" data-testid="rs-ct-run">
            <option [ngValue]="null">— choose —</option>
            @for (r of eligibleRuns(); track r.id) {
              <option [ngValue]="r.id">Run #{{ r.id }} (revision {{ r.revisionNumber }})</option>
            }
          </select>
        </label>
        <label class="col">
          Feature set
          <select
            [ngModel]="featureSet()"
            (ngModelChange)="featureSet.set($event); trainingData.set(null)"
            [disabled]="!run()"
            data-testid="rs-ct-set"
          >
            @for (s of runSets(); track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
      </div>
      @if (!eligibleRuns().length) {
        <p class="muted small">
          No completed development run yet — custom trainers read a completed run’s folds.
        </p>
      }
      @if (pooled()) {
        <p class="notice notice--warn small" role="status">
          This run is a pooled (multi-symbol) study: custom trainers support single-symbol studies
          only.
        </p>
      }

      @if (run() && !pooled()) {
        <h4>1. Fit rows for your trainer</h4>
        <p class="small muted">
          Only FIT rows are served (never calibration or test rows). Reading them is recorded as a
          data-access event in the study’s history, and needs row-level and input export rights.
        </p>
        <div class="row">
          <button
            type="button"
            class="btn"
            [disabled]="readOnly() || requesting() || !featureSet()"
            (click)="requestData()"
            data-testid="rs-ct-request"
          >
            {{ requesting() ? 'Requesting…' : 'Prepare fit rows' }}
          </button>
          <button type="button" class="btn" [disabled]="!featureSet()" (click)="checkData()">
            Check status
          </button>
        </div>
        @if (dataError()) {
          <p class="err small" role="alert">{{ dataError() }}</p>
        }
        @if (trainingData(); as td) {
          <p class="small" role="status" data-testid="rs-ct-data-status">
            Request #{{ td.requestId }}: <strong>{{ td.status }}</strong>
            @if (td.error) {
              — <span class="err">{{ td.error }}</span>
            }
            @if (pendingData()) {
              (checking every {{ pollSeconds }} s)
            }
            · {{ td.folds }} fold(s) · {{ td.columns.length }} column(s)
          </p>
          @if (!pendingData() && td.folds > 0) {
            <div class="row">
              <label class="col">
                Fold
                <select
                  [ngModel]="fold()"
                  (ngModelChange)="loadFold($event)"
                  data-testid="rs-ct-fold"
                >
                  @for (f of foldIndexes(); track f) {
                    <option [ngValue]="f">{{ f | rsFold }}</option>
                  }
                </select>
              </label>
            </div>
            @if (td.fold; as fd) {
              <dl class="kv small">
                <dt>Fit window</dt>
                <dd>
                  {{ fd.fitStartUtc | rsUtc: 'd MMM y' }} → calibration from
                  {{ fd.calibrationStartUtc | rsUtc: 'd MMM y' }}
                </dd>
                <dt>Fit rows</dt>
                <dd>{{ fd.x.length }} (labels: {{ positives(fd.y) }} positive)</dd>
                <dt>Fit rows digest</dt>
                <dd>
                  <code>{{ fd.fitRowsDigest }}</code>
                </dd>
              </dl>
              <div
                class="tbl-wrap rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Fit rows table"
              >
                <table class="tbl">
                  <caption>
                    First
                    {{ previewRows }}
                    fit rows of
                    {{ fd.fold | rsFold }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Decision (UTC)</th>
                      @for (c of td.columns; track c) {
                        <th scope="col">{{ c }}</th>
                      }
                      <th scope="col">y</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of fd.x.slice(0, previewRows); track $index; let i = $index) {
                      <tr>
                        <th scope="row">
                          {{ fd.decisionTimesUtc[i] | rsUtc: 'd MMM y HH:mm' }}
                        </th>
                        @for (v of row; track $index) {
                          <td class="num">{{ v }}</td>
                        }
                        <td>{{ fd.y[i] }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }

        <h4>2. Submit the per-fold models as a custom trial</h4>
        <p class="small muted">
          Import each fold’s model first (above, bound to this run’s revision and feature set). The
          engine calibrates each on the fold’s calibration rows (Platt) and scores the test rows
          with its own inference.
        </p>
        <div
          class="tbl-wrap rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Models per fold table"
        >
          <table class="tbl">
            <caption class="sr-only"> Model per fold </caption>
            <thead>
              <tr>
                <th scope="col">Fold</th>
                <th scope="col">Verified model import</th>
              </tr>
            </thead>
            <tbody>
              @for (f of foldIndexes(); track f) {
                <tr>
                  <th scope="row">{{ f | rsFold: 'n' }}</th>
                  <td>
                    <select
                      [ngModel]="foldImport()[f] ?? ''"
                      (ngModelChange)="setFoldImport(f, $event)"
                      [attr.data-testid]="'rs-ct-fold-import-' + f"
                      [attr.aria-label]="'Model import for fold ' + f"
                    >
                      <option value="">— choose —</option>
                      @for (i of verifiedImports(); track i.id) {
                        <option [value]="'' + i.id">
                          #{{ i.id }} {{ i.trainerName }} {{ i.trainerVersion }} ({{
                            i.featureSet ?? 'unbound'
                          }})
                        </option>
                      }
                    </select>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="row">
          <label class="col"
            >Trainer
            <input
              class="input"
              maxlength="200"
              [ngModel]="trainerName()"
              (ngModelChange)="trainerName.set($event)"
              data-testid="rs-ct-trainer"
          /></label>
          <label class="col"
            >Version
            <input
              class="input"
              maxlength="100"
              [ngModel]="trainerVersion()"
              (ngModelChange)="trainerVersion.set($event)"
              data-testid="rs-ct-trainer-version"
          /></label>
          <label class="col">
            Notebook session (optional)
            <select [ngModel]="sessionId()" (ngModelChange)="sessionId.set($event)">
              <option [ngValue]="null">— none —</option>
              @for (n of sessions(); track n.id) {
                <option [ngValue]="n.id">#{{ n.id }}</option>
              }
            </select>
          </label>
          <label class="col"
            >Manifest id (optional)
            <input
              class="input"
              type="number"
              min="1"
              [ngModel]="manifestId()"
              (ngModelChange)="manifestId.set($event)"
          /></label>
        </div>
        <label class="col">
          Trainer-reported metrics (optional, informational — one <code>name = number</code> per
          line, at most 32, never an engine metric name)
          <textarea
            class="input mono"
            rows="3"
            [ngModel]="reportedText()"
            (ngModelChange)="reportedText.set($event)"
            placeholder="oob_auc = 0.61"
            data-testid="rs-ct-reported"
          ></textarea>
        </label>
        @if (submitProblem() && submitTouched()) {
          <p class="err small" role="alert">{{ submitProblem() }}</p>
        }
        <button
          type="button"
          class="btn btn-primary"
          [disabled]="readOnly() || submitting()"
          (click)="submitTrial()"
          data-testid="rs-ct-submit"
        >
          {{ submitting() ? 'Submitting…' : 'Submit custom trial' }}
        </button>
        @if (submitError()) {
          <p class="err small" role="alert">{{ submitError() }}</p>
        }
        @if (submitInfo()) {
          <p class="ok small" role="status">{{ submitInfo() }}</p>
        }

        <h4>Custom trials of run #{{ run()!.id }}</h4>
        <app-rs-panel-state
          [state]="trials()"
          emptyText="No custom trial for this run yet."
          (retry)="loadTrials()"
        />
        @if (trials().data?.length) {
          <div
            class="tbl-wrap rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Custom trials table"
          >
            <table class="tbl" data-testid="rs-ct-trials">
              <caption class="sr-only"> Custom trials </caption>
              <thead>
                <tr>
                  <th scope="col">Trial</th>
                  <th scope="col">Feature set</th>
                  <th scope="col">Trainer</th>
                  <th scope="col">Status</th>
                  <th scope="col">Pooled Brier</th>
                  <th scope="col">Brier skill</th>
                  <th scope="col">Test rows</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Metrics</th>
                </tr>
              </thead>
              <tbody>
                @for (t of trials().data!; track t.id) {
                  <tr>
                    <th scope="row">
                      #{{ t.id }} <span class="badge badge--research">research only</span>
                    </th>
                    <td>{{ t.featureSet }}</td>
                    <td>
                      {{ t.trainerName }} {{ t.trainerVersion }}
                      <span class="muted small">({{ t.contractVersion }})</span>
                    </td>
                    <td [class.bad]="!!t.error">
                      {{ t.status }}
                      @if (t.error) {
                        — {{ t.error }}
                      }
                    </td>
                    <td class="num">
                      {{ t.pooledBrier !== null ? t.pooledBrier.toFixed(4) : '—' }}
                    </td>
                    <td class="num">
                      {{
                        t.pooledBrierSkill !== null
                          ? (t.pooledBrierSkill * 100).toFixed(2) + ' %'
                          : '—'
                      }}
                    </td>
                    <td class="num">{{ t.testRows }}</td>
                    <td>{{ t.createdAtUtc | rsUtc: 'd MMM, HH:mm' }} · {{ t.submittedBy }}</td>
                    <td>
                      @if (t.metrics; as m) {
                        <details [attr.data-testid]="'rs-ct-metrics-' + t.id">
                          <summary>show</summary>
                          <p class="small">
                            Pooled (engine): Brier {{ num(m.pooled.brier, 4) }} · skill
                            {{ pct(m.pooled.brierSkill) }} · AUC {{ num(m.pooled.auc, 3) }} · log
                            loss {{ num(m.pooled.logLoss, 4) }} · n {{ m.pooled.n }}
                          </p>
                          <div
                            class="rk-table-wrap"
                            tabindex="0"
                            role="region"
                            aria-label="Results per fold table"
                          >
                            <table class="tbl">
                              <caption class="small">
                                Per fold (engine calibration and scoring)
                              </caption>
                              <thead>
                                <tr>
                                  <th scope="col">Fold</th>
                                  <th scope="col">Import</th>
                                  <th scope="col">Event rate</th>
                                  <th scope="col">Brier</th>
                                  <th scope="col">Skill</th>
                                  <th scope="col">AUC</th>
                                </tr>
                              </thead>
                              <tbody>
                                @for (f of m.folds; track f.fold) {
                                  <tr>
                                    <th scope="row">{{ f.fold | rsFold: 'n' }}</th>
                                    <td>#{{ f.importId }}</td>
                                    <td>{{ pct(f.trainingEventRate) }}</td>
                                    <td>{{ num(f.calibrated.brier, 4) }}</td>
                                    <td>{{ pct(f.calibrated.brierSkill) }}</td>
                                    <td>{{ num(f.calibrated.auc, 3) }}</td>
                                  </tr>
                                }
                              </tbody>
                            </table>
                          </div>
                          @if (m.comparisons.length) {
                            <div
                              class="rk-table-wrap"
                              tabindex="0"
                              role="region"
                              aria-label="Comparison with Studio trials table"
                            >
                              <table class="tbl">
                                <caption class="small">
                                  Paired against the run's Studio trials (Brier, candidate − Studio)
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Studio trial</th>
                                    <th scope="col">Common rows</th>
                                    <th scope="col">Δ Brier</th>
                                    <th scope="col">95% CI</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  @for (c of m.comparisons; track c.studioTrialId) {
                                    <tr>
                                      <th scope="row">{{ c.studioTrial }}</th>
                                      <td>{{ c.common }}</td>
                                      <td>{{ num(c.brierDelta.pooledDelta, 4) }}</td>
                                      <td>
                                        [{{ num(c.brierDelta.ciLow, 4) }},
                                        {{ num(c.brierDelta.ciHigh, 4) }}]
                                      </td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          }
                          <p class="small">
                            Replay at {{ m.replay.threshold }}: {{ m.replay.model.trades }} trades,
                            net {{ m.replay.model.netR | rsR }} (take-all
                            {{ m.replay.takeAll.netR | rsR }}).
                          </p>
                          @if (m.note) {
                            <p class="muted small">{{ m.note }}</p>
                          }
                        </details>
                      } @else {
                        —
                      }
                      @if (reportedOf(t).length) {
                        <details [attr.data-testid]="'rs-ct-reported-' + t.id">
                          <summary>trainer-reported ({{ reportedOf(t).length }})</summary>
                          <p class="muted small">
                            Informational only: reported by the trainer, not computed or checked by
                            the engine.
                          </p>
                          <dl class="small">
                            @for (r of reportedOf(t); track r.k) {
                              <dt>{{ r.k }}</dt>
                              <dd>{{ r.v }}</dd>
                            }
                          </dl>
                        </details>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>
  `,
})
export class CustomTrainerComponent {
  private readonly api = inject(StudioGovernanceApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly imports = input<readonly ResearchModelImport[]>([]);
  readonly sessions = input<readonly NotebookSession[]>([]);
  readonly contract = input<CustomTrainerContract | null>(null);
  readonly readOnly = input(false);

  readonly pollSeconds = POLL_MS / 1000;
  readonly previewRows = PREVIEW_ROWS;

  readonly runId = signal<number | null>(null);
  readonly featureSet = signal<string>('');
  readonly trainingData = signal<TrainingData | null>(null);
  readonly requesting = signal(false);
  readonly dataError = signal<string | null>(null);
  readonly fold = signal<number>(0);

  readonly foldImport = signal<Record<number, string>>({});
  readonly trainerName = signal('');
  readonly trainerVersion = signal('');
  readonly sessionId = signal<number | null>(null);
  readonly manifestId = signal<number | null>(null);
  readonly submitting = signal(false);
  readonly submitTouched = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly submitInfo = signal<string | null>(null);
  readonly trials = signal<PanelState<CustomTrial[]>>(IDLE);

  readonly eligibleRuns = computed(() =>
    this.runs().filter((r) => r.status === 'Completed' && (r.kind === 'Development' || !r.kind)),
  );
  readonly run = computed(() => this.runs().find((r) => r.id === this.runId()) ?? null);
  readonly pooled = computed(() => {
    const r = this.run();
    return !!r && isPooledRun(r);
  });
  readonly knownRows = computed(() =>
    Object.entries(this.contract()?.knownMetrics ?? {}).map(([k, v]) => ({ k, v })),
  );
  readonly reportedText = signal('');
  readonly reported = computed(() =>
    parseReportedMetrics(this.reportedText(), this.contract()?.knownMetrics),
  );
  readonly runSets = computed(() => {
    const r = this.run();
    if (!r) return [];
    const fromSummary = Object.keys(r.summary?.usableRowsPerSet ?? {});
    const fromTrials = [...new Set(r.trials.map((t) => t.featureSet))];
    return [...new Set([...fromSummary, ...fromTrials])];
  });
  readonly foldIndexes = computed(() => {
    const td = this.trainingData();
    const n = td && td.folds > 0 ? td.folds : (this.run()?.summary?.foldWindows.length ?? 0);
    return Array.from({ length: n }, (_, i) => i);
  });
  readonly verifiedImports = computed(() =>
    this.imports().filter(
      (i) => i.status === 'Verified' && (!i.featureSet || i.featureSet === this.featureSet()),
    ),
  );
  readonly pendingData = computed(() => isTrainingDataPending(this.trainingData()?.status));
  readonly limitRows = computed(() =>
    Object.entries(this.contract()?.limits ?? {}).map(([k, v]) => ({ k, v })),
  );
  readonly submitProblem = computed(() => {
    const rows = this.foldIndexes().map((f) => ({ fold: f, importId: this.foldImport()[f] ?? '' }));
    const map = foldModelMap(rows);
    if (map.problem) return map.problem;
    if (!this.featureSet()) return 'Choose the feature set.';
    if (!this.trainerName().trim() || !this.trainerVersion().trim())
      return 'Name the trainer and its version.';
    if (this.reported().problems.length) return this.reported().problems[0];
    return null;
  });

  private dataTimer: ReturnType<typeof setTimeout> | null = null;
  private trialTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopTimers());
    // Pick the latest eligible run once runs arrive.
    effect(() => {
      const runs = this.eligibleRuns();
      untracked(() => {
        if (this.runId() == null && runs.length) this.onRun(runs[0].id);
      });
    });
  }

  num(v: number | null | undefined, digits: number): string {
    return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(digits);
  }

  pct(v: number | null | undefined): string {
    return v === null || v === undefined || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(2)} %`;
  }

  /** Trainer-reported extras of a trial (the DTO's own map; the metrics copy is the same data). */
  reportedOf(t: CustomTrial): { k: string; v: number }[] {
    const src = Object.keys(t.trainerReported ?? {}).length
      ? t.trainerReported
      : (t.metrics?.trainerReported ?? {});
    return Object.entries(src).map(([k, v]) => ({ k, v }));
  }

  positives(y: readonly number[]): number {
    return y.filter((v) => v === 1).length;
  }

  onRun(id: number | null): void {
    this.stopTimers();
    this.runId.set(id);
    this.trainingData.set(null);
    this.dataError.set(null);
    this.foldImport.set({});
    this.featureSet.set(this.runSets()[0] ?? '');
    if (id != null) this.loadTrials();
    else this.trials.set(IDLE);
  }

  setFoldImport(f: number, id: string): void {
    this.foldImport.update((m) => ({ ...m, [f]: id }));
  }

  requestData(): void {
    const run = this.run();
    if (!run || !this.featureSet() || this.readOnly()) return;
    this.requesting.set(true);
    this.dataError.set(null);
    this.api.requestTrainingData(run.id, this.featureSet(), this.sessionId()).subscribe({
      next: (r) => {
        this.requesting.set(false);
        if (!r.status) {
          this.dataError.set(r.message ?? 'The fit rows were not prepared.');
          return;
        }
        this.checkData();
      },
      error: (e: unknown) => {
        this.requesting.set(false);
        this.dataError.set(writeFailure(e, 'The fit rows were not prepared.').message);
      },
    });
  }

  checkData(fold: number | null = null): void {
    const run = this.run();
    if (!run || !this.featureSet()) return;
    this.api.trainingData(run.id, this.featureSet(), fold).subscribe({
      next: (r) => {
        if (!r.status || !r.data) {
          this.dataError.set(
            r.message ?? 'No fit rows were prepared for this run and feature set yet.',
          );
          return;
        }
        this.dataError.set(null);
        this.trainingData.set(r.data);
        if (isTrainingDataPending(r.data.status)) this.scheduleData();
      },
      error: (e: unknown) =>
        this.dataError.set(writeFailure(e, 'The fit rows could not be read.').message),
    });
  }

  loadFold(f: number): void {
    this.fold.set(f);
    this.checkData(f);
  }

  loadTrials(): void {
    const run = this.run();
    if (!run) return;
    if (!this.trials().data) this.trials.set(LOADING);
    this.api.customTrials(run.id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The custom trials could not be read.');
        this.trials.set(s);
        if (s.data?.some((t) => isTrialPending(t.status))) this.scheduleTrials();
      },
      error: (e: unknown) =>
        this.trials.set(failureState(e, 'The custom trials could not be read.')),
    });
  }

  submitTrial(): void {
    this.submitTouched.set(true);
    const run = this.run();
    if (!run || this.submitProblem() || this.readOnly()) return;
    const map = foldModelMap(
      this.foldIndexes().map((f) => ({ fold: f, importId: this.foldImport()[f] ?? '' })),
    );
    this.submitting.set(true);
    this.submitError.set(null);
    this.submitInfo.set(null);
    const manifest = Number(this.manifestId());
    this.api
      .submitCustomTrial(run.id, {
        featureSet: this.featureSet(),
        trainerName: this.trainerName().trim(),
        trainerVersion: this.trainerVersion().trim(),
        contractVersion: this.contract()?.version,
        folds: map.folds,
        notebookSessionId: this.sessionId(),
        notebookManifestId: Number.isInteger(manifest) && manifest > 0 ? manifest : null,
        reportedMetrics: Object.keys(this.reported().metrics).length
          ? this.reported().metrics
          : null,
      })
      .subscribe({
        next: (r) => {
          this.submitting.set(false);
          if (!r.status) {
            this.submitError.set(r.message ?? 'The custom trial was not submitted.');
            return;
          }
          this.submitInfo.set(
            `Custom trial #${r.data} submitted — the engine calibrates and scores it on the run's rows.`,
          );
          this.loadTrials();
        },
        error: (e: unknown) => {
          this.submitting.set(false);
          this.submitError.set(writeFailure(e, 'The custom trial was not submitted.').message);
        },
      });
  }

  private scheduleData(): void {
    if (this.dataTimer) clearTimeout(this.dataTimer);
    this.dataTimer = setTimeout(() => {
      this.dataTimer = null;
      if (document.hidden) this.scheduleData();
      else this.checkData();
    }, POLL_MS);
  }

  private scheduleTrials(): void {
    if (this.trialTimer) clearTimeout(this.trialTimer);
    this.trialTimer = setTimeout(() => {
      this.trialTimer = null;
      if (document.hidden) this.scheduleTrials();
      else this.loadTrials();
    }, POLL_MS);
  }

  private stopTimers(): void {
    if (this.dataTimer) clearTimeout(this.dataTimer);
    if (this.trialTimer) clearTimeout(this.trialTimer);
    this.dataTimer = this.trialTimer = null;
  }
}
