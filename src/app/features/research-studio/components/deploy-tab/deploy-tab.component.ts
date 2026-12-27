import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { utcStamp } from '@shared/components/research-kit';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { isReleasableTrial } from '../../research-studio.logic';
import { writeErrorResult, writeResult } from '../../model/binding-logic';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type {
  ResearchRelease,
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import type { BindingRevision, ResearchBinding, ResearchCandidate } from '../../types/deploy.types';
import { CandidateCardComponent } from '../candidate-card/candidate-card.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { QualifyPanelComponent } from '../qualify-panel/qualify-panel.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';

/**
 * The study's Deploy tab (W6): freeze a releasable trial as a promotion CANDIDATE (`POST candidates`,
 * `studio.release`) and read its record — unmet requirements first —, qualify it into a binding (shadow gate for Paper;
 * paper gate + platform lifecycle for Live), and see which bindings serve this study's trials now. Bindings are managed
 * on the bindings page. Nothing here activates a strategy.
 */
@Component({
  selector: 'app-rs-deploy-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ConfirmDialogComponent,
    CandidateCardComponent,
    PanelStateComponent,
    QualifyPanelComponent,
  ],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  styles: [
    `
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .nowrap {
        white-space: nowrap;
      }
    `,
  ],
  template: `
    <section class="panel" aria-labelledby="rs-dt-flow">
      <h3 id="rs-dt-flow">From a trial to a strategy</h3>
      <ol class="list small">
        <li>
          <strong>Freeze a candidate</strong> from a releasable trial: a refit bundle with parity
          checks and its promotion record.
        </li>
        <li>
          <strong>Bind</strong>: a binding (<code>binding:&lt;alias&gt;</code>) fixes the contract —
          symbol, timeframe, target, outputs, usage.
        </li>
        <li>
          <strong>Qualify for Paper</strong>: contract + shadow gate. A passing revision is staged
          and switches once every replica loaded it.
        </li>
        <li>
          <strong>Qualify for Live</strong>: shadow + paper gate (paper days, fills, protection) +
          the platform lifecycle decision.
        </li>
      </ol>
      <p class="muted small">
        A strategy keeps its own approval, paper and activation lifecycle: a switch only makes its
        model-reading evidence stale.
        <a routerLink="/research-studio/bindings">Open the bindings page</a>.
      </p>
      @if (readOnly()) {
        <p class="banner banner--info" role="status" data-testid="rs-deploy-readonly">
          @if (readOnlyReason()) {
            {{ readOnlyReason() }} Candidates and qualification are not offered.
          } @else {
            Read-only here (a shared, quarantined or archived study): candidates and qualification
            are not offered.
          }
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="rs-dt-trials">
      <h3 id="rs-dt-trials">Releasable trials</h3>
      @if (!readOnly() && !canRelease()) {
        <p class="muted small">Freezing a candidate needs the studio.release permission.</p>
      }
      <p class="muted small" data-testid="rs-deploy-xref">
        A trial can also be released from
        <a [routerLink]="['/research-studio', studyId()]" [queryParams]="{ tab: 'results' }"
          >Runs &amp; results</a
        >
        (“Release this trial…”); its releases are listed under
        <a [routerLink]="['/research-studio', studyId()]" [queryParams]="{ tab: 'releases' }"
          >Releases</a
        >.
      </p>
      @if (trialsLoading()) {
        <!-- Never "no releasable trial" while the ledger is still being read or could not be read. -->
        <app-rs-panel-state
          data-testid="rs-deploy-trials-state"
          [state]="trialsState()!"
          loadingText="Reading the trial ledger…"
          (retry)="retryTrials.emit()"
        />
      } @else if (releasable().length) {
        <div
          class="scroll rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Releasable trials table"
        >
          <table class="tbl" data-testid="rs-deploy-trials">
            <caption class="sr-only"> Releasable trials of this study </caption>
            <thead>
              <tr>
                <th scope="col">Trial</th>
                <th scope="col">Run</th>
                <th scope="col">Learner</th>
                <th scope="col" class="num">Brier skill vs baseline (%)</th>
                <th scope="col" class="num">Test rows</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (t of releasable(); track t.id) {
                <tr [class.sel]="candidateTrialId() === t.id">
                  <th scope="row">#{{ t.id }} {{ t.key }}</th>
                  <td>
                    <button
                      type="button"
                      class="link"
                      (click)="openRun.emit({ runId: t.researchStudyRunId, trialId: t.id })"
                    >
                      run #{{ t.researchStudyRunId }}
                    </button>
                    (rev {{ t.revisionNumber }})
                  </td>
                  <td>{{ t.learnerType }}</td>
                  <td class="num" [attr.data-testid]="'rs-deploy-skill-' + t.id">
                    {{ skillText(t.pooledBrierSkill) }}
                  </td>
                  <td class="num">{{ t.testRows ?? 'unknown' }}</td>
                  <td class="row">
                    @if (canRelease() && !readOnly()) {
                      <button
                        type="button"
                        class="btn"
                        (click)="askFreeze(t)"
                        [attr.data-testid]="'rs-candidate-freeze-' + t.id"
                      >
                        Freeze as candidate…
                      </button>
                    }
                    @if (canBind() && !readOnly()) {
                      <a
                        class="link"
                        routerLink="/research-studio/bindings"
                        [queryParams]="{ new: 1, trial: t.id }"
                        >New binding from it</a
                      >
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted small" role="status" data-testid="rs-deploy-no-trials">
          No releasable trial yet: run the study (ensembles and negative controls are not
          releasable).
        </p>
      }
    </section>

    <!-- Follow-up (2026-12-23): every candidate of this study (one per release), its digests and observed bounds on demand
         (GET candidates/{releaseId}, the same read as "Re-read the record"). The record no longer lives only in the
         answer to a freeze. -->
    <section class="panel" aria-labelledby="rs-dt-candidates" data-testid="rs-deploy-candidates">
      <div class="panel__head">
        <h3 id="rs-dt-candidates">
          Candidates of this study
          @if (releasesRead()) {
            <span class="muted small">· {{ releases().length }} release(s)</span>
          }
        </h3>
      </div>
      @if (releasesState(); as rs) {
        @if (rs.status !== 'ready' && rs.status !== 'idle' && !releases().length) {
          <app-rs-panel-state
            data-testid="rs-deploy-candidates-state"
            [state]="rs"
            emptyText="No candidate yet: freeze a releasable trial above (or release one from Runs & results)."
            loadingText="Reading this study's releases…"
            (retry)="retryReleases.emit()"
          />
        }
      }
      @if (releases().length) {
        <div class="scroll rk-table-wrap" tabindex="0" role="region" aria-label="Candidates table">
          <table class="tbl" data-testid="rs-deploy-candidates-table">
            <caption class="sr-only">
              Candidates (releases) of this study; open one to read its digests and observed bounds
            </caption>
            <thead>
              <tr>
                <th scope="col">Release</th>
                <th scope="col">Candidate</th>
                <th scope="col">Trial</th>
                <th scope="col">Market</th>
                <th scope="col">Status</th>
                <th scope="col">Bundle hash</th>
                <th scope="col">Created (UTC)</th>
                <th scope="col"><span class="sr-only">Record</span></th>
              </tr>
            </thead>
            <tbody>
              @for (r of releases(); track r.id) {
                <tr [class.sel]="candidate()?.releaseId === r.id">
                  <th scope="row">
                    <a
                      [routerLink]="['/research-studio', studyId()]"
                      [queryParams]="{ tab: 'releases', release: r.id }"
                      >release #{{ r.id }}</a
                    >
                  </th>
                  <td>
                    <code>{{ r.candidateKey }}</code>
                    <span class="muted small">R{{ r.revisionNumber }}</span>
                  </td>
                  <td>
                    @if (runOfTrial(r.trialId); as runId) {
                      <a
                        [routerLink]="['/research-studio', studyId()]"
                        [queryParams]="{ tab: 'results', run: runId, trial: r.trialId }"
                        >trial #{{ r.trialId }}</a
                      >
                    } @else {
                      trial #{{ r.trialId }}
                    }
                  </td>
                  <td>{{ r.symbol }} {{ r.timeframe }}</td>
                  <td>{{ r.status }}</td>
                  <td class="mono" [title]="r.bundleHash ?? 'not built yet'">
                    {{ r.bundleHash ? short(r.bundleHash) : 'not built yet' }}
                  </td>
                  <td class="nowrap">{{ stamp(r.createdAtUtc) }}</td>
                  <td>
                    <button
                      type="button"
                      class="btn btn-sm"
                      [attr.aria-pressed]="candidate()?.releaseId === r.id"
                      [disabled]="openState().status === 'loading'"
                      (click)="openCandidate(r.id)"
                      [attr.data-testid]="'rs-deploy-open-candidate-' + r.id"
                      [attr.aria-label]="'Digests and bounds of release #' + r.id"
                    >
                      Digests and bounds
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      <app-rs-panel-state
        data-testid="rs-deploy-candidate-state"
        [state]="openState()"
        loadingText="Reading the candidate record…"
        (retry)="retryOpen()"
      />
    </section>

    @if (freezeError()) {
      <p class="banner banner--error" role="alert" data-testid="rs-candidate-error">
        {{ freezeError() }}
      </p>
    }
    @if (candidate(); as c) {
      <app-rs-candidate-card [candidate]="c" />
      <section class="panel" aria-labelledby="rs-dt-qualify">
        <h3 id="rs-dt-qualify">Qualify candidate release #{{ c.releaseId }} into a binding</h3>
        <div class="row">
          <label class="field">
            Binding
            <select
              class="input"
              [ngModel]="qualifyBindingId()"
              (ngModelChange)="qualifyBindingId.set($event)"
              data-testid="rs-deploy-binding"
            >
              <option [ngValue]="null">— choose —</option>
              @for (b of compatibleBindings(); track b.id) {
                <option [ngValue]="b.id">
                  binding:{{ b.alias }} ({{ b.scope }}, {{ b.usage }})
                </option>
              }
            </select>
          </label>
          <button
            type="button"
            class="btn"
            [disabled]="!qualifyBindingId() || recheckState().status === 'loading'"
            (click)="recheck()"
          >
            Re-read the record against this binding
          </button>
          @if (qualifyBinding(); as qb) {
            <app-rs-qualify-panel
              [binding]="qb"
              [releaseId]="c.releaseId"
              label="Qualify into this binding…"
              (qualified)="loadBindings()"
            />
          }
        </div>
        @if (!compatibleBindings().length) {
          <p class="muted small">
            No binding on {{ c.symbol }} {{ c.timeframe }} yet.
            <a routerLink="/research-studio/bindings" [queryParams]="{ new: 1, trial: c.trialId }"
              >Create one from trial #{{ c.trialId }}</a
            >.
          </p>
        }
        <app-rs-panel-state [state]="recheckState()" (retry)="recheck()" />
      </section>
    }

    <section class="panel" aria-labelledby="rs-dt-bindings">
      <div class="panel__head">
        <h3 id="rs-dt-bindings">Bindings serving this study's trials</h3>
        <button type="button" class="btn" (click)="loadBindings()">Refresh</button>
      </div>
      <app-rs-panel-state
        [state]="bindingsState()"
        emptyText="No binding exists yet."
        (retry)="loadBindings()"
      />
      @if (bindingsState().status === 'ready') {
        @if (serving().length) {
          <div
            class="scroll rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Bindings serving table"
          >
            <table class="tbl" data-testid="rs-deploy-serving">
              <thead>
                <tr>
                  <th scope="col">Binding</th>
                  <th scope="col">Paper</th>
                  <th scope="col">Live</th>
                  <th scope="col">Staged</th>
                </tr>
              </thead>
              <tbody>
                @for (b of serving(); track b.id) {
                  <tr>
                    <th scope="row">
                      <a routerLink="/research-studio/bindings" [queryParams]="{ binding: b.id }"
                        >binding:{{ b.alias }}</a
                      >
                    </th>
                    <td>
                      <ng-container
                        *ngTemplateOutlet="
                          revCell;
                          context: { $implicit: b.activePaper, b: b, ph: 'paper' }
                        "
                      />
                    </td>
                    <td>
                      <ng-container
                        *ngTemplateOutlet="
                          revCell;
                          context: { $implicit: b.activeLive, b: b, ph: 'live' }
                        "
                      />
                    </td>
                    <td>{{ stagedText(b) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted small" role="status">No binding has ever served a trial of this study.</p>
        }
      }
    </section>

    <!-- One serving revision: rev N · release #X (→ Releases) · trial #Y (→ its run in Runs & results). -->
    <ng-template #revCell let-r let-b="b" let-ph="ph">
      @if (r) {
        rev {{ r.revisionNumber }} ·
        <a
          [routerLink]="['/research-studio', studyId()]"
          [queryParams]="{ tab: 'releases', release: r.releaseId }"
          [attr.data-testid]="'rs-deploy-' + ph + '-release-' + b.id"
          >release #{{ r.releaseId }}</a
        >
        ·
        @if (runOfTrial(r.trialId); as runId) {
          <a
            [routerLink]="['/research-studio', studyId()]"
            [queryParams]="{ tab: 'results', run: runId, trial: r.trialId }"
            [attr.data-testid]="'rs-deploy-' + ph + '-trial-' + b.id"
            >trial #{{ r.trialId }}</a
          >
        } @else {
          trial #{{ r.trialId }}
        }
      } @else {
        —
      }
    </ng-template>

    <app-confirm-dialog
      [open]="freezeTrial() !== null"
      title="Freeze this trial as a candidate?"
      [message]="freezeMessage()"
      confirmLabel="Freeze candidate"
      [loading]="freezing()"
      (confirm)="freeze()"
      (cancelled)="freezeTrial.set(null)"
    >
      <div class="row">
        <label class="field">
          Symbol (pooled studies; empty = the primary)
          <input
            class="input"
            maxlength="20"
            [ngModel]="freezeSymbol()"
            (ngModelChange)="freezeSymbol.set($event)"
          />
        </label>
        <label class="field">
          For binding (optional: checks its contract)
          <select
            class="input"
            [ngModel]="freezeBindingId()"
            (ngModelChange)="freezeBindingId.set($event)"
          >
            <option [ngValue]="null">none</option>
            @for (b of bindings(); track b.id) {
              <option [ngValue]="b.id">binding:{{ b.alias }}</option>
            }
          </select>
        </label>
      </div>
    </app-confirm-dialog>
  `,
})
export class DeployTabComponent {
  private readonly api = inject(StudioDeployApiService);
  private readonly auth = inject(AuthService);

  // The editor page's tab contract (every tab component takes the same inputs; unused ones are ignored).
  readonly studyId = input(0);
  readonly study = input<ResearchStudyDetail | null>(null);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  /**
   * The study's own block in words (archived / shared read-only / quarantined), in the editor's words —
   * `model/write-gate.ts`; empty when it is open to writes.
   */
  readonly readOnlyReason = input<string>('');
  /**
   * The trial ledger's read state (the page's `ledgerState`). Null = not bound: the trials are taken as read. While it
   * loads or after a failure the releasable list says so — never "no releasable trial yet".
   */
  readonly trialsState = input<PanelState<unknown> | null>(null);
  readonly trialsLoading = computed(() => {
    const st = this.trialsState()?.status;
    return !!st && st !== 'ready' && st !== 'empty' && st !== 'idle' && !this.trials().length;
  });
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();
  /** Asks the page to read the trial ledger again (after a failed read). */
  readonly retryTrials = output<void>();
  /** Follow-up (2026-12-23): this study's releases (each is a promotion candidate) and their read state, from the page. */
  readonly releases = input<readonly ResearchRelease[]>([]);
  readonly releasesState = input<PanelState<unknown> | null>(null);
  readonly releasesRead = computed(() => {
    const st = this.releasesState()?.status;
    return st === 'ready' || st === 'empty' || (st == null && this.releases().length > 0);
  });
  /** Asks the page to read the releases again. */
  readonly retryReleases = output<void>();
  readonly openState = signal<PanelState<ResearchCandidate>>(IDLE);
  private openReleaseId: number | null = null;
  readonly short = (h: string) => (h.length > 16 ? `${h.slice(0, 12)}…${h.slice(-4)}` : h);
  readonly stamp = (iso: string | null | undefined) => utcStamp(iso);

  readonly canRelease = computed(() => this.auth.hasPermission('studio.release'));
  readonly canBind = computed(() => this.auth.hasPermission('studio.bind'));

  /** Development trials that can become a release (not ensembles, not negative controls). */
  readonly releasable = computed(() => {
    const dev = new Set(
      this.runs()
        .filter((r) => r.kind === 'Development')
        .map((r) => r.id),
    );
    return this.trials().filter(
      (t) => isReleasableTrial(t) && (dev.size === 0 || dev.has(t.researchStudyRunId)),
    );
  });

  readonly bindingsState = signal<PanelState<ResearchBinding[]>>(IDLE);
  readonly bindings = computed(() => this.bindingsState().data ?? []);
  readonly serving = computed(() => {
    const ids = new Set(this.trials().map((t) => t.id));
    return this.bindings().filter((b) => b.revisions.some((r) => ids.has(r.trialId)));
  });

  readonly freezeTrial = signal<ResearchStudyTrial | null>(null);
  readonly freezeSymbol = signal('');
  readonly freezeBindingId = signal<number | null>(null);
  readonly freezing = signal(false);
  readonly freezeError = signal<string | null>(null);
  readonly candidate = signal<ResearchCandidate | null>(null);
  readonly candidateTrialId = computed(() => this.candidate()?.trialId ?? null);
  readonly qualifyBindingId = signal<number | null>(null);
  readonly qualifyBinding = computed(
    () => this.bindings().find((b) => b.id === this.qualifyBindingId()) ?? null,
  );
  readonly compatibleBindings = computed(() => {
    const c = this.candidate();
    return c
      ? this.bindings().filter(
          (b) => !b.isArchived && b.symbol === c.symbol && b.timeframe === c.timeframe,
        )
      : [];
  });
  readonly recheckState = signal<PanelState<ResearchCandidate>>(IDLE);

  constructor() {
    effect(() => {
      this.studyId();
      untracked(() => this.loadBindings());
    });
  }

  loadBindings(): void {
    this.bindingsState.set(LOADING);
    this.api.bindings({ includeArchived: true }).subscribe({
      next: (r) => this.bindingsState.set(envelopeState(r, 'The bindings could not be read.')),
      error: (e: unknown) =>
        this.bindingsState.set(failureState(e, 'The bindings could not be read.')),
    });
  }

  freezeMessage(): string {
    return `Builds a release of trial #${this.freezeTrial()?.id ?? ''} (a refit on the study's fit and calibration lengths, parity-checked). Nothing reads it until it qualifies into a binding.`;
  }

  askFreeze(t: ResearchStudyTrial): void {
    this.freezeError.set(null);
    this.freezeSymbol.set('');
    this.freezeBindingId.set(null);
    this.freezeTrial.set(t);
  }

  freeze(): void {
    const t = this.freezeTrial();
    if (!t) return;
    this.freezing.set(true);
    this.freezeError.set(null);
    this.api
      .createCandidate({
        trialId: t.id,
        symbol: this.freezeSymbol().trim() || null,
        bindingId: this.freezeBindingId(),
      })
      .subscribe({
        next: (res) => {
          this.freezing.set(false);
          const bindingId = this.freezeBindingId();
          this.freezeTrial.set(null);
          const w = writeResult(res, 'The candidate was not frozen.');
          if (w.kind === 'ok' && w.data) {
            this.candidate.set(w.data);
            this.qualifyBindingId.set(bindingId);
          } else if (w.kind === 'refused' && w.data) {
            // A record with unmet requirements is still the record: show it.
            this.candidate.set(w.data);
            this.freezeError.set(w.message);
          } else this.freezeError.set(w.message ?? 'The engine answered without a record.');
        },
        error: (e: unknown) => {
          this.freezing.set(false);
          this.freezeTrial.set(null);
          this.freezeError.set(writeErrorResult(e, 'The candidate was not frozen.').message);
        },
      });
  }

  /** Reads a candidate's record (digests, contract, observed bounds, unmet requirements) and shows it below. */
  openCandidate(releaseId: number): void {
    this.openReleaseId = releaseId;
    this.openState.set(LOADING);
    this.api.candidate(releaseId).subscribe({
      next: (r) => {
        const st = envelopeState(
          r,
          `The record of release #${releaseId} could not be read.`,
          () => false,
        );
        if (st.data) {
          this.candidate.set(st.data);
          this.qualifyBindingId.set(null);
          this.recheckState.set(IDLE);
          this.openState.set(IDLE);
        } else this.openState.set(st);
      },
      error: (e: unknown) =>
        this.openState.set(
          failureState(e, `The record of release #${releaseId} could not be read.`),
        ),
    });
  }

  retryOpen(): void {
    if (this.openReleaseId) this.openCandidate(this.openReleaseId);
  }

  recheck(): void {
    const c = this.candidate();
    const b = this.qualifyBindingId();
    if (!c || !b) return;
    this.recheckState.set(LOADING);
    this.api.candidate(c.releaseId, b).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The candidate could not be read.');
        if (s.data) {
          this.candidate.set(s.data);
          this.recheckState.set(IDLE);
        } else this.recheckState.set(s);
      },
      error: (e: unknown) =>
        this.recheckState.set(failureState(e, 'The candidate could not be read.')),
    });
  }

  /** Brier skill vs the baseline as a percentage (the same unit as Runs & results and Compare). */
  skillText(v: number | null | undefined): string {
    if (v === null || v === undefined || !Number.isFinite(v)) return 'unknown';
    const pct = v * 100;
    return `${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct).toFixed(1)} %`;
  }

  /** The run a trial of this study came from (from the ledger the page passes in). */
  runOfTrial(trialId: number): number | null {
    return this.trials().find((t) => t.id === trialId)?.researchStudyRunId ?? null;
  }

  revText(r: BindingRevision | null): string {
    return r ? `rev ${r.revisionNumber} · release #${r.releaseId} · trial #${r.trialId}` : '—';
  }

  stagedText(b: ResearchBinding): string {
    const st = b.revisions.find((r) => r.status === 'Staged');
    return st ? `${st.phase} rev ${st.revisionNumber}` : '—';
  }
}
