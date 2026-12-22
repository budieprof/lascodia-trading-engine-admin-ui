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
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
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
    RouterLink,
    ConfirmDialogComponent,
    CandidateCardComponent,
    PanelStateComponent,
    QualifyPanelComponent,
  ],
  styleUrl: '../deploy-shared/deploy.styles.scss',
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
          {{ readOnlyReason() || 'Read-only here.' }} Candidates and qualification are not offered.
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="rs-dt-trials">
      <h3 id="rs-dt-trials">Releasable trials</h3>
      @if (!readOnly() && !canRelease()) {
        <p class="muted small">Freezing a candidate needs the studio.release permission.</p>
      }
      @if (releasable().length) {
        <div class="scroll">
          <table class="tbl" data-testid="rs-deploy-trials">
            <caption class="sr-only">
              Releasable trials of this study
            </caption>
            <thead>
              <tr>
                <th scope="col">Trial</th>
                <th scope="col">Run</th>
                <th scope="col">Learner</th>
                <th scope="col">Brier skill</th>
                <th scope="col">Test rows</th>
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
                  <td>{{ t.pooledBrierSkill === null ? '—' : t.pooledBrierSkill.toFixed(4) }}</td>
                  <td>{{ t.testRows }}</td>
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
                  <td>{{ revText(b.activePaper) }}</td>
                  <td>{{ revText(b.activeLive) }}</td>
                  <td>{{ stagedText(b) }}</td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="muted small" role="status">No binding has ever served a trial of this study.</p>
        }
      }
    </section>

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
  /** Why the study is read-only (archived / shared read-only / quarantined), in the editor's words — `model/write-gate.ts`. */
  readonly readOnlyReason = input('');
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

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

  revText(r: BindingRevision | null): string {
    return r ? `rev ${r.revisionNumber} · release #${r.releaseId} · trial #${r.trialId}` : '—';
  }

  stagedText(b: ResearchBinding): string {
    const st = b.revisions.find((r) => r.status === 'Staged');
    return st ? `${st.phase} rev ${st.revisionNumber}` : '—';
  }
}
