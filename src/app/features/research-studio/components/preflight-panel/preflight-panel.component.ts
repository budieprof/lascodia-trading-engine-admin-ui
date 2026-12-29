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

import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { errorText } from '@features/iam/iam.logic';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchPreflight, ResearchStudyRun } from '../../research-studio.types';
import { preflightEstimateText, preflightMemoryText } from '../../model/models-logic';
import { newIdempotencyKey } from '../../research-studio.logic';
import { FoldTimelineComponent } from '../fold-timeline/fold-timeline.component';
import { AdmissionNoticeComponent } from '../admission-notice/admission-notice.component';
import { StudioOpsApiService } from '../../services/studio-ops-api.service';
import type { RunAdmission } from '../../types/ops.types';
import { StudioUtcPipe } from '../studio-pipes';
import { engineUtcMs } from '../../model/studio-format';

/**
 * The run preflight (plan §9 `POST /preflight`, "preflight panel before submitting"): freeze the draft as a revision
 * (with an optional note that names the version), resolve its plan — folds, candidates, fits, the data per symbol up
 * to the development cutoff, holdout state, an estimate, the organisation's active runs and every refusal — and only
 * then submit, carrying the plan digest so the engine runs exactly what was shown (a changed plan or expired digest is
 * refused and the panel checks again).
 */
@Component({
  selector: 'app-rs-preflight-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    ModalA11yDirective,
    FoldTimelineComponent,
    AdmissionNoticeComponent,
  ],
  template: `
    <div class="backdrop" aria-hidden="true"></div>
    <div
      class="dlg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rs-pf-title"
      appModalA11y
      (dismiss)="close()"
    >
      <header class="head">
        <h3 id="rs-pf-title">
          @if (rerunOf(); as rr) {
            Run again — revision {{ rr.revisionNumber }}
          } @else {
            Freeze and run
          }
        </h3>
        <button type="button" class="btn" (click)="close()" aria-label="Close">×</button>
      </header>
      <!-- Where the person is: freeze the draft → check the resolved plan → run it. -->
      <ol class="steps" aria-label="Steps" data-testid="rs-pf-steps">
        @for (st of steps(); track st.n) {
          <li
            [class.on]="st.state === 'current'"
            [class.done]="st.state === 'done'"
            [attr.aria-current]="st.state === 'current' ? 'step' : null"
          >
            <span class="n" aria-hidden="true">{{ st.state === 'done' ? '✓' : st.n }}</span>
            {{ st.label }}
          </li>
        }
      </ol>

      @if (rerunOf(); as rr) {
        <p class="rerun" data-testid="rs-rerun-note">
          Run #{{ rr.runId }} {{ rr.status === 'Failed' ? 'failed' : 'was cancelled' }}. This
          submits the same frozen revision {{ rr.revisionNumber }} as a <strong>new run</strong> (a
          new request, not a retry of the old one); run #{{ rr.runId }} and its finished trials stay
          as they are. The plan below is checked again now — confirm it with “Run revision
          {{ rr.revisionNumber }}”.
        </p>
      }
      @if (revisionId() === null) {
        <p>
          The draft is frozen as an immutable revision first. A queued run always executes that
          revision, whatever happens to the draft afterwards.
        </p>
        <label class="col">
          Revision note (optional — names this version, e.g. “horizon 48, compression v2”)
          <input
            class="input"
            data-autofocus
            maxlength="1000"
            [ngModel]="note()"
            (ngModelChange)="note.set($event)"
            (keydown.enter)="freezeRequested.emit(note().trim() || null)"
          />
        </label>
        @if (freezeError()) {
          <p class="err" role="alert">{{ freezeError() }}</p>
        }
        <div class="actions">
          <button type="button" class="btn" (click)="close()">Cancel</button>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="freezing()"
            (click)="freezeRequested.emit(note().trim() || null)"
          >
            {{ freezing() ? 'Freezing…' : 'Freeze and check the plan' }}
          </button>
        </div>
      } @else {
        @if (loading()) {
          <p role="status">Resolving the plan…</p>
        }
        @if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        }
        @if (preflight(); as p) {
          <p class="muted small">
            Revision {{ p.revisionNumber }} · plan digest <code>{{ digestShort() }}</code> valid
            until
            <span data-testid="rs-pf-expires">{{
              p.expiresAtUtc | rsUtc: 'd MMM y, HH:mm:ss'
            }}</span>
            @if (expired()) {
              — <strong class="warn">expired</strong>
            }
          </p>
          <section aria-labelledby="rs-pf-plan">
            <h4 id="rs-pf-plan">Plan</h4>
            <p>
              {{ p.plan.candidates }} candidate
              {{ p.plan.candidates === 1 ? 'configuration' : 'configurations' }} ×
              {{ p.plan.folds.length }} {{ p.plan.folds.length === 1 ? 'fold' : 'folds' }} =
              <strong>{{ p.plan.outerFits }} fits</strong>, plus {{ p.plan.baselineFits }} baseline
              and {{ p.plan.calibrationFits }} calibration fits. Development data ends
              {{ p.plan.developmentCutoffUtc | rsUtc: 'd MMM y' }}; loading from
              {{ p.plan.loadFromUtc | rsUtc: 'd MMM y' }}.
            </p>
            <app-rs-fold-timeline
              [fromUtc]="p.plan.folds[0]?.fitStartUtc ?? null"
              [toUtc]="p.plan.developmentCutoffUtc"
              [folds]="p.plan.folds"
            />
          </section>
          <section aria-labelledby="rs-pf-data">
            <h4 id="rs-pf-data">Data per symbol (closed bars before the cutoff)</h4>
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Data per symbol">
              <table class="tbl">
                <thead>
                  <tr>
                    <th scope="col">Symbol</th>
                    <th scope="col" class="num">Bars</th>
                    <th scope="col">First (UTC)</th>
                    <th scope="col">Last (UTC)</th>
                    <th scope="col">Enough?</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of p.data; track d.symbol) {
                    <tr>
                      <th scope="row">{{ d.symbol }} {{ d.timeframe }}</th>
                      <td class="num">{{ d.barsAvailable }}</td>
                      <td>{{ d.firstBarUtc ? (d.firstBarUtc | rsUtc: 'd MMM y') : '—' }}</td>
                      <td>
                        {{ d.lastBarUtc ? (d.lastBarUtc | rsUtc: 'd MMM y, HH:mm') : '—' }}
                      </td>
                      <td [class]="d.enough ? 'ok' : 'err'">
                        {{ d.enough ? 'yes' : 'no — missing data' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
          <section aria-labelledby="rs-pf-res">
            <h4 id="rs-pf-res">Resources and holdout</h4>
            <ul class="plain">
              <li>Estimate (time): {{ estimateText(p) }}</li>
              <li data-testid="rs-pf-memory">Memory: {{ memoryText() }}</li>
              <li>
                Active runs in the organisation: {{ p.activeRunsInOrganisation }} of
                {{ p.maxActiveRuns }}
              </li>
              <li>
                Holdout:
                {{
                  p.holdoutSpent
                    ? 'spent for this study family (final evaluation used)'
                    : p.holdoutReserved
                      ? 'reserved'
                      : 'not yet spent'
                }}
                — development runs never read it.
              </li>
            </ul>
          </section>
          @if (p.refusals.length) {
            <section class="refuse" role="alert" aria-labelledby="rs-pf-ref">
              <h4 id="rs-pf-ref">Not runnable as it stands</h4>
              <ul>
                @for (r of p.refusals; track $index) {
                  <li>{{ r }}</li>
                }
              </ul>
            </section>
          }
        }
        @if (submitMessage()) {
          <p class="err" role="alert" data-testid="rs-preflight-refused">{{ submitMessage() }}</p>
        }
        @if (admission(); as a) {
          <app-rs-admission-notice
            [admission]="a"
            [busy]="submitting()"
            (retry)="retryDeferred()"
          />
        }
        <div class="actions">
          <!-- Re-review B7: "Run again" re-runs a revision that already exists — nothing is "kept" by closing. -->
          <!-- CLAUDE.md: a confirmation of a consequential action puts the initial focus on the SAFE button. -->
          <button
            type="button"
            class="btn"
            data-autofocus
            (click)="close()"
            data-testid="rs-preflight-close"
          >
            {{ rerunOf() ? 'Cancel' : 'Close (keep the revision)' }}
          </button>
          <button type="button" class="btn" [disabled]="loading()" (click)="load()">
            Check again
          </button>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="!canSubmit() || deferredPending()"
            data-testid="rs-preflight-submit"
            (click)="submit()"
            [title]="!canRun() ? 'Running needs studio.run' : ''"
          >
            {{ submitting() ? 'Queuing…' : 'Run revision ' + (preflight()?.revisionNumber ?? '') }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.35);
        z-index: 1000;
      }
      .dlg {
        position: fixed;
        z-index: 1001;
        top: 5vh;
        left: 50%;
        transform: translateX(-50%);
        width: min(760px, 95vw);
        max-height: 90vh;
        overflow: auto;
        background: var(--bg-primary, var(--bg-secondary, #fff));
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 14px 16px;
        font-size: 0.86rem;
        box-shadow: var(--shadow-lg, 0 10px 30px rgba(0, 0, 0, 0.25));
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      h3 {
        margin: 0;
        font-size: 1.05rem;
      }
      h4 {
        margin: 12px 0 4px;
        font-size: 0.88rem;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin: 8px 0;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 8px;
        background: transparent;
        color: inherit;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .btn-primary {
        background: var(--accent, #0071e3);
        color: var(--accent-contrast, #fff);
        border-color: transparent;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        flex-wrap: wrap;
        margin-top: 12px;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .ok {
        color: var(--profit);
      }
      .err {
        color: var(--loss);
      }
      .warn {
        color: var(--warning, #ff9500);
      }
      .refuse {
        border: 1px solid var(--loss);
        border-radius: 8px;
        padding: 6px 10px;
        margin-top: 8px;
      }
      .plain {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: 3px;
      }
      .steps {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        margin: 6px 0 10px;
        padding: 0;
        list-style: none;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .steps li {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .steps .n {
        display: inline-grid;
        place-items: center;
        width: 18px;
        height: 18px;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        font-size: 11px;
      }
      .steps li.on {
        color: var(--text-primary);
        font-weight: 600;
      }
      .steps li.on .n {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--accent-contrast, #fff);
      }
      .steps li.done .n {
        color: var(--rk-tone-ok, var(--profit));
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
      }
    `,
  ],
})
export class PreflightPanelComponent {
  private readonly api = inject(ResearchStudioApiService);
  private readonly ops = inject(StudioOpsApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly studyId = input.required<number>();
  /** Null until the parent has frozen the draft. */
  readonly revisionId = input<number | null>(null);
  readonly freezing = input(false);
  readonly freezeError = input<string | null>(null);
  readonly canRun = input(true);
  /** This study's runs (newest first): the memory line quotes the last one that recorded memory. */
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly memoryText = computed(() => preflightMemoryText(this.runs()));
  /** "Run again" of a cancelled / failed run: the panel checks THAT run's revision (no freeze) and says so. */
  readonly rerunOf = input<{ runId: number; status: string; revisionNumber: number } | null>(null);

  readonly freezeRequested = output<string | null>();
  readonly submitted = output<{ runId: number; message: string }>();
  readonly closed = output<void>();

  readonly note = signal('');
  readonly preflight = signal<ResearchPreflight | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly submitMessage = signal<string | null>(null);
  /** W10: the last deferred / disabled admission (a deferral is not a failure: the request is recorded). */
  readonly admission = signal<RunAdmission | null>(null);
  /** While a deferred request waits, the main button stays off: the retry resends the SAME request. */
  readonly deferredPending = computed(() => this.admission()?.kind === 'deferred');
  private readonly now = signal(Date.now());
  /** Freeze → check → run: the step the dialog is on (a re-run starts at "check": its revision exists). */
  readonly steps = computed(() => {
    const frozen = this.revisionId() !== null;
    const checked = !!this.preflight();
    const at = !frozen ? 1 : checked ? 3 : 2;
    return [
      { n: 1, label: 'Freeze the draft' },
      { n: 2, label: 'Check the plan' },
      { n: 3, label: 'Run' },
    ].map((st) => ({
      ...st,
      state: st.n < at ? 'done' : st.n === at ? 'current' : 'todo',
    }));
  });
  /** One key per deliberate submission of one revision: a retry of the same click is the same run. */
  private idempotency: { revisionId: number; key: string } | null = null;
  private sub: Subscription | null = null;
  private readonly clock = setInterval(() => this.now.set(Date.now()), 1000);

  readonly expired = computed(() => {
    const p = this.preflight();
    return !!p && (engineUtcMs(p.expiresAtUtc) ?? NaN) <= this.now();
  });
  readonly digestShort = computed(() => {
    const d = this.preflight()?.planDigest ?? '';
    const hash = d.split('.')[1] ?? d;
    return hash.slice(0, 12);
  });
  readonly canSubmit = computed(() => {
    const p = this.preflight();
    return (
      !!p &&
      this.canRun() &&
      !this.submitting() &&
      !this.loading() &&
      !this.expired() &&
      p.refusals.length === 0
    );
  });

  constructor() {
    effect(() => {
      const rev = this.revisionId();
      untracked(() => {
        if (rev != null) this.load();
      });
    });
    this.destroyRef.onDestroy(() => {
      clearInterval(this.clock);
      this.sub?.unsubscribe();
    });
  }

  estimateText(p: ResearchPreflight): string {
    return preflightEstimateText(p);
  }

  load(): void {
    const rev = this.revisionId();
    if (rev == null) return;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.sub = this.api.preflight(this.studyId(), rev).subscribe({
      next: (r) => {
        this.loading.set(false);
        if (r.data) this.preflight.set(r.data);
        else this.error.set(r.message ?? 'The plan could not be resolved.');
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(errorText(e, 'The plan could not be resolved.'));
      },
    });
  }

  submit(): void {
    const p = this.preflight();
    const rev = this.revisionId();
    if (!p || rev == null || !this.canSubmit()) return;
    if (!this.idempotency || this.idempotency.revisionId !== rev)
      this.idempotency = { revisionId: rev, key: newIdempotencyKey() };
    this.send(rev, this.idempotency.key, p.planDigest);
  }

  /** Resends a deferred request with the SAME idempotency key (the engine queues it at most once). */
  retryDeferred(): void {
    const a = this.admission();
    const rev = this.revisionId();
    if (a?.kind !== 'deferred' || rev == null || this.submitting()) return;
    this.send(rev, a.idempotencyKey, this.preflight()?.planDigest ?? null);
  }

  private send(rev: number, key: string, planDigest: string | null): void {
    this.submitting.set(true);
    this.submitMessage.set(null);
    this.ops.submitRun(this.studyId(), rev, key, planDigest).subscribe({
      next: (a) => {
        this.submitting.set(false);
        switch (a.kind) {
          case 'queued':
            this.admission.set(null);
            this.submitted.emit({ runId: a.runId, message: a.message });
            return;
          case 'deferred':
          case 'disabled':
            this.admission.set(a);
            return;
          case 'refused': {
            this.admission.set(null);
            this.submitMessage.set(a.message);
            // A changed plan or an expired digest: show the new plan before anything runs.
            if (/preflight|plan|expired/i.test(a.message)) {
              this.idempotency = null;
              this.load();
            }
            return;
          }
        }
      },
      error: (e: unknown) => {
        this.submitting.set(false);
        this.submitMessage.set(errorText(e, 'The run was not queued.'));
      },
    });
  }

  close(): void {
    this.closed.emit();
  }
}
