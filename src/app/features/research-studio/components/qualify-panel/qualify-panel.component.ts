import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { typedMatches } from '@shared/components/typed-confirm/typed-matches';

import { of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchRelease } from '../../research-studio.types';
import {
  OUTCOME_TEXT,
  evidenceProblemText,
  positiveInt,
  qualificationOutcome,
  writeErrorResult,
  writeResult,
  type QualificationOutcome,
} from '../../model/binding-logic';
import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type {
  BindingCandidateRow,
  BindingEvidencePreview,
  BindingPhase,
  BindingQualification,
  QualificationRecord,
  ResearchBinding,
} from '../../types/deploy.types';
import { QualificationRecordComponent } from '../qualification-record/qualification-record.component';
import { ReasonDialogComponent } from '../reason-dialog/reason-dialog.component';
import { StudioUtcPipe } from '../studio-pipes';
import { RkChipComponent, type RkState } from '@shared/components/research-kit';

/**
 * How long after the release or phase last changed the evidence preview runs on its own (ms); null = never on its own
 * (the Preview button still reads it). A token so a host spec can drive the automatic read deterministically.
 */
export const QUALIFY_AUTO_PREVIEW_MS = new InjectionToken<number | null>(
  'QUALIFY_AUTO_PREVIEW_MS',
  {
    factory: () => 500,
  },
);

/**
 * Qualify a release into a binding (`POST bindings/{id}/qualify`, `studio.release`): release, phase (Paper → shadow
 * gate; Live → shadow + paper gates + platform lifecycle), promotion policy and a mandatory reason, behind the reason
 * dialog — never one click. The evidence the gates would read can be previewed first (`GET bindings/{id}/evidence`).
 * The answer is Staged (switch waits for every replica), Held or Refused — a refusal arrives as `status:false` WITH the
 * record, so each failed gate is shown, not a generic error.
 *
 * Console redesign 2026-12-22: the dialog is wide (760 px) so its action stays visible; the release id offers this
 * binding's known releases; the read-only evidence preview runs AUTOMATICALLY once a release id and phase are set
 * (the button re-reads it), its gates summarised as chips with the full record collapsed below.
 */
@Component({
  selector: 'app-rs-qualify-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    ReasonDialogComponent,
    QualificationRecordComponent,
    RkChipComponent,
    TypedConfirmComponent,
  ],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
        min-width: 0;
      }
      :host > section {
        align-self: stretch;
      }
      .gates {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        margin: 6px 0 0;
        padding: 0;
        list-style: none;
      }
      .gates li {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
      }
      .why {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .grid3 {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
        gap: 8px 12px;
      }
    `,
  ],
  template: `
    @if (canRelease()) {
      <button
        type="button"
        class="btn btn-sm btn-primary"
        [disabled]="!binding() || binding()!.isArchived"
        (click)="openDialog()"
        data-testid="rs-qualify-open"
      >
        {{ label() }}
      </button>
    } @else {
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled
        aria-describedby="rs-qualify-norel"
        data-testid="rs-qualify-locked"
      >
        {{ label() }}
      </button>
      <span class="why" id="rs-qualify-norel">Needs <code>studio.release</code>.</span>
    }

    <app-rs-reason-dialog
      [open]="open()"
      [title]="'Qualify a release into binding:' + (binding()?.alias ?? '')"
      message="The engine checks the contract, then the shadow gate (and for Live the paper gate and the platform lifecycle). A passing revision is STAGED and switches only when every replica has loaded it."
      confirmLabel="Qualify"
      width="wide"
      [problems]="problems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="qualify($event)"
      (cancelled)="open.set(false); clearAuto()"
    >
      <div class="grid3">
        <label class="field">
          Release id
          <input
            class="input"
            inputmode="numeric"
            list="rs-qualify-releases"
            [ngModel]="releaseText()"
            (ngModelChange)="releaseText.set($event); scheduleAutoPreview()"
            data-testid="rs-qualify-release"
          />
        </label>
        <datalist id="rs-qualify-releases">
          @for (r of offeredReleases(); track r.releaseId) {
            <option [value]="r.releaseId">{{ r.text }}</option>
          }
        </datalist>
        <label class="field">
          Phase
          <select
            class="input"
            [ngModel]="phase()"
            (ngModelChange)="phase.set($event); scheduleAutoPreview()"
            data-testid="rs-qualify-phase"
          >
            <option value="Paper">Paper (paper sessions read it)</option>
            <option value="Live">Live (live sessions read it)</option>
          </select>
        </label>
        <label class="field">
          Promotion policy
          <select
            class="input"
            [ngModel]="policy()"
            (ngModelChange)="policy.set($event)"
            data-testid="rs-qualify-policy"
          >
            <option value="Auto">Auto (default)</option>
            <option value="HoldForReview">HoldForReview (never goes live)</option>
          </select>
        </label>
      </div>
      @if (phase() === 'Live') {
        <!-- Live sessions read a Live revision: the typed word on top of the reason (kit §10, live-affecting). -->
        <p class="small" data-testid="rs-qualify-live-note">
          Live qualification lets live trading sessions read this model once every replica loads it.
        </p>
        <app-typed-confirm word="LIVE" [(typed)]="liveTyped" data-testid="rs-qualify-live-word" />
      }
      <p class="muted small">
        Binding version {{ binding()?.version }} (stale versions are refused). The switch never
        changes a strategy: it makes their model-reading evidence stale.
        @if (knownReleases().length) {
          Releases this binding has served: {{ knownReleaseText() }}.
        }
      </p>
      <!-- Engine GET bindings/{id}/candidates (2026-12-23): what may be qualified, by qualify's own rules. -->
      <div class="small" data-testid="rs-qualify-candidates">
        @switch (candidatesState()) {
          @case ('loading') {
            <span class="muted">Reading the releasable candidates…</span>
          }
          @case ('failed') {
            <span class="muted"
              >The releasable candidates could not be read{{
                candidatesError() ? ': ' + candidatesError() : ''
              }}. A release id can still be typed.</span
            >
          }
          @case ('ready') {
            @if (candidates().length) {
              <span>Releasable now:</span>
              <ul class="plain">
                @for (c of candidates(); track c.releaseId) {
                  <li [attr.data-testid]="'rs-qualify-candidate-' + c.releaseId">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      (click)="pickCandidate(c)"
                      [attr.aria-label]="'Use release ' + c.releaseId"
                    >
                      #{{ c.releaseId }}
                    </button>
                    {{ candidateText(c) }}
                  </li>
                }
              </ul>
            } @else {
              <span class="muted"
                >No release can be qualified into this binding now ({{
                  candidatesConsidered()
                }}
                considered on {{ binding()?.symbol }} {{ binding()?.timeframe }}).</span
              >
            }
          }
        }
      </div>
      <button
        type="button"
        class="btn"
        [disabled]="!releaseOk() || previewing()"
        (click)="previewEvidence()"
        data-testid="rs-qualify-preview"
      >
        {{
          previewing()
            ? 'Reading evidence…'
            : preview()
              ? 'Re-read the gate evidence'
              : 'Preview the gate evidence'
        }}
      </button>
      @if (previewError()) {
        <p class="banner banner--error" role="alert">{{ previewError() }}</p>
      }
      @if (preview(); as pv) {
        <div
          [class]="'banner mt banner--' + (pv.wouldPass ? 'ok' : 'warn')"
          role="status"
          data-testid="rs-evidence-verdict"
        >
          <strong>{{
            pv.wouldPass
              ? 'The evidence gates would pass now'
              : 'The evidence gates would refuse now'
          }}</strong>
          · {{ pv.phase }}, release #{{
            pv.releaseId
          }}<!-- re-review B7: no whitespace before the comma -->
          @if (releaseLine(pv); as rl) {
            {{ ' ' }}<span data-testid="rs-evidence-release">({{ rl }})</span>
          }
          <span data-testid="rs-evidence-evaluated"
            >, evaluated {{ pv.evaluatedAtUtc | rsUtc: 'd MMM HH:mm' }}.</span
          >
          The contract and lifecycle checks run only on qualify.
          @if (decisionsText(pv); as dt) {
            <p class="small" data-testid="rs-evidence-decisions">{{ dt }}</p>
          }
          <ul class="gates" aria-label="Gates" data-testid="rs-evidence-gates">
            @for (g of gateChips(pv); track g.gate) {
              <li>
                <span>{{ g.gate }}</span>
                <rk-chip size="sm" [state]="g.state" />
              </li>
            }
          </ul>
          @if (pv.problems.length) {
            <ul class="list" data-testid="rs-evidence-problems">
              @for (p of pv.problems; track $index) {
                <li>{{ problemText(p, pv) }}</li>
              }
            </ul>
          }
        </div>
        <details>
          <summary>Evidence now (read-only): the full record</summary>
          <app-rs-qualification-record [record]="previewRecord()" />
        </details>
      }
    </app-rs-reason-dialog>

    @if (result(); as r) {
      <section
        [class]="'banner mt banner--' + toneOf(r.outcome)"
        role="status"
        aria-live="polite"
        [attr.data-testid]="'rs-qualify-result-' + r.outcome"
      >
        <strong>{{ outcomeTitle[r.outcome] }}</strong> — {{ r.text }}
        @if (r.message) {
          <p class="small">Engine: {{ r.message }}</p>
        }
        @if (r.record) {
          <details [open]="r.outcome !== 'staged'">
            <summary>Qualification record</summary>
            <app-rs-qualification-record [record]="r.record" />
          </details>
        }
        <button
          type="button"
          class="link"
          (click)="result.set(null)"
          aria-label="Dismiss the qualification result"
        >
          Dismiss
        </button>
      </section>
    }
  `,
})
export class QualifyPanelComponent {
  private readonly api = inject(StudioDeployApiService);
  private readonly studio = inject(ResearchStudioApiService);
  private readonly auth = inject(AuthService);

  readonly binding = input<ResearchBinding | null>(null);
  /** Prefilled release (e.g. a candidate just frozen). */
  readonly releaseId = input<number | null>(null);
  readonly label = input('Qualify a release…');
  readonly qualified = output<BindingQualification>();

  readonly open = signal(false);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly releaseText = signal('');
  readonly phase = signal<BindingPhase>('Paper');
  readonly policy = signal<'Auto' | 'HoldForReview'>('Auto');
  readonly previewing = signal(false);
  readonly preview = signal<BindingEvidencePreview | null>(null);
  /**
   * The release the preview is about. The engine's preview names its trial and bundle itself (review fix); only an OLD
   * answer without them falls back to `GET releases/{id}` (null when that read fails — then the record says
   * "not reported", never "#").
   */
  readonly previewRelease = signal<Pick<ResearchRelease, 'trialId' | 'bundleHash'> | null>(null);
  /** The preview's shadow/paper evidence through the record view (gates only; no refusals: nothing was attempted). */
  readonly previewRecord = computed<QualificationRecord | null>(() => {
    const pv = this.preview();
    return pv
      ? {
          kind: 'preview',
          phase: pv.phase,
          releaseId: pv.releaseId,
          trialId: pv.trialId !== undefined ? pv.trialId : this.previewRelease()?.trialId,
          trialKey: pv.trialKey ?? null,
          bundleHash:
            pv.trialId !== undefined
              ? (pv.bundleHash ?? null)
              : (this.previewRelease()?.bundleHash ?? null),
          shadow: pv.shadow,
          paper: pv.paper,
        }
      : null;
  });
  readonly previewError = signal<string | null>(null);
  readonly result = signal<{
    outcome: QualificationOutcome | 'pending' | 'stepup';
    text: string;
    message: string | null;
    record: QualificationRecord | null;
  } | null>(null);

  readonly canRelease = computed(() => this.auth.hasPermission('studio.release'));
  /** Releases this binding's revisions carry (newest first): offered in the release field, typed ids stay possible. */
  readonly knownReleases = computed(() => {
    const seen = new Map<number, string>();
    const revs = [...(this.binding()?.revisions ?? [])].sort((a, b) => b.id - a.id);
    for (const r of revs)
      if (!seen.has(r.releaseId))
        seen.set(
          r.releaseId,
          `${r.phase} rev ${r.revisionNumber} · trial #${r.trialId} · ${r.status}`,
        );
    return [...seen].map(([releaseId, text]) => ({ releaseId, text }));
  });
  /** Engine `GET bindings/{id}/candidates`, read when the dialog opens. */
  readonly candidates = signal<BindingCandidateRow[]>([]);
  readonly candidatesState = signal<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  readonly candidatesError = signal<string | null>(null);
  readonly candidatesConsidered = signal(0);
  /** The release field's suggestions: the engine's candidates first, then the releases the binding has served. */
  readonly offeredReleases = computed(() => {
    const out = this.candidates().map((c) => ({
      releaseId: c.releaseId,
      text: this.candidateText(c),
    }));
    for (const r of this.knownReleases())
      if (!out.some((x) => x.releaseId === r.releaseId)) out.push(r);
    return out;
  });
  readonly knownReleaseText = computed(() =>
    this.knownReleases()
      .map((r) => `#${r.releaseId} (${r.text})`)
      .join(', '),
  );
  private readonly autoPreviewMs = inject(QUALIFY_AUTO_PREVIEW_MS);
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPreviewKey: string | null = null;
  readonly releaseOk = computed(() => positiveInt(this.releaseText()));
  /** The typed word a Live qualification needs (Paper needs none). */
  readonly liveTyped = signal('');
  readonly problems = computed(() => [
    ...(this.releaseOk() ? [] : ['Enter the release id to qualify.']),
    ...(this.phase() === 'Live' && !typedMatches(this.liveTyped(), 'LIVE')
      ? ['Type LIVE to qualify for Live.']
      : []),
  ]);
  readonly outcomeTitle: Record<string, string> = {
    staged: 'Staged',
    held: 'Held',
    refused: 'Refused',
    unknown: 'Answered',
    pending: 'Sent for approval',
    stepup: 'Second factor needed',
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearAuto());
    effect(() => {
      const id = this.releaseId();
      untracked(() => {
        if (id != null) this.releaseText.set(String(id));
      });
    });
  }

  /** Runs the read-only preview on its own once the release id and phase have settled (dialog open only). */
  scheduleAutoPreview(): void {
    this.clearAuto();
    if (!this.open() || this.autoPreviewMs == null) return;
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null;
      if (!this.open() || !this.releaseOk() || this.previewing()) return;
      if (this.lastPreviewKey === this.previewKey()) return;
      this.previewEvidence();
    }, this.autoPreviewMs);
  }

  clearAuto(): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
  }

  private previewKey(): string {
    return `${Number(this.releaseText())}:${this.phase()}`;
  }

  /** The gates in the order the engine checks them; contract and lifecycle run only on qualify. */
  gateChips(pv: BindingEvidencePreview): { gate: string; state: RkState }[] {
    const verdict = (v: string | undefined | null): RkState =>
      v === 'Pass'
        ? { tone: 'ok', label: 'would pass' }
        : v
          ? { tone: 'bad', label: `would refuse (${v})` }
          : { tone: 'neutral', label: 'not reported' };
    const later: RkState = { tone: 'neutral', label: 'checked on qualify' };
    return [
      { gate: 'Contract', state: later },
      { gate: 'Shadow', state: verdict(pv.shadow?.verdict) },
      {
        gate: 'Paper',
        state:
          pv.phase === 'Live'
            ? verdict(pv.paper?.verdict)
            : { tone: 'neutral', label: 'not a gate for Paper' },
      },
      {
        gate: 'Lifecycle',
        state: pv.phase === 'Live' ? later : { tone: 'neutral', label: 'Live only' },
      },
    ];
  }

  toneOf(o: string): string {
    return o === 'staged'
      ? 'ok'
      : o === 'refused'
        ? 'error'
        : o === 'held' || o === 'stepup'
          ? 'warn'
          : 'info';
  }

  openDialog(): void {
    this.dialogError.set(null);
    this.liveTyped.set('');
    this.preview.set(null);
    this.previewError.set(null);
    this.lastPreviewKey = null;
    if (!this.releaseText() && this.releaseId() != null)
      this.releaseText.set(String(this.releaseId()));
    this.open.set(true);
    this.loadCandidates();
    if (this.releaseOk()) this.scheduleAutoPreview();
  }

  /** "Study Compression rev 3 · trial #501 · Paper release · Paper, Live" — one candidate as offered. */
  candidateText(c: BindingCandidateRow): string {
    const study = c.studyName
      ? `${c.studyName} rev ${c.revisionNumber}`
      : `study #${c.studyId} rev ${c.revisionNumber}`;
    return `${study} · trial #${c.trialId} · ${c.status} release · for ${c.qualifiesFor.join(', ')}`;
  }

  pickCandidate(c: BindingCandidateRow): void {
    this.releaseText.set(String(c.releaseId));
    if (!c.qualifiesFor.includes(this.phase()) && c.qualifiesFor.length)
      this.phase.set(c.qualifiesFor[0] as BindingPhase);
    this.scheduleAutoPreview();
  }

  loadCandidates(): void {
    const b = this.binding();
    if (!b) return;
    this.candidatesState.set('loading');
    this.candidatesError.set(null);
    this.api.bindingCandidates(b.id).subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.candidates.set(r.data.candidates);
          this.candidatesConsidered.set(r.data.considered);
          this.candidatesState.set('ready');
        } else {
          this.candidates.set([]);
          this.candidatesError.set(r.message ?? null);
          this.candidatesState.set('failed');
        }
      },
      error: (e: unknown) => {
        this.candidates.set([]);
        this.candidatesError.set(e instanceof Error ? e.message : null);
        this.candidatesState.set('failed');
      },
    });
  }

  previewEvidence(): void {
    const b = this.binding();
    if (!b || !this.releaseOk()) return;
    this.clearAuto();
    this.lastPreviewKey = this.previewKey();
    this.previewing.set(true);
    this.previewError.set(null);
    const releaseId = Number(this.releaseText());
    this.previewRelease.set(null);
    this.api
      .evidence(b.id, releaseId, this.phase())
      .pipe(
        // Old engines named the release by id only: read its trial and bundle from the release (fallback only).
        switchMap((r) =>
          r.status && r.data && r.data.trialId === undefined
            ? this.studio.release(releaseId).pipe(
                map((x) => ({ evidence: r, release: x.status && x.data ? x.data : null })),
                catchError(() => of({ evidence: r, release: null })),
              )
            : of({ evidence: r, release: null as ResearchRelease | null }),
        ),
      )
      .subscribe({
        next: ({ evidence: r, release }) => {
          this.previewing.set(false);
          this.previewRelease.set(
            release ? { trialId: release.trialId, bundleHash: release.bundleHash } : null,
          );
          if (r.status && r.data) this.preview.set(r.data);
          else this.previewError.set(r.message ?? 'The evidence could not be read.');
        },
        error: (e: unknown) => {
          this.previewing.set(false);
          this.previewError.set(writeErrorResult(e, 'The evidence could not be read.').message);
        },
      });
  }

  /** "Shadow, EURUSD H1" — the release's status and market as the preview names them (old answers: null). */
  releaseLine(pv: BindingEvidencePreview): string | null {
    const parts = [
      pv.releaseStatus,
      pv.symbol ? `${pv.symbol} ${pv.timeframe ?? ''}`.trim() : null,
    ];
    const out = parts.filter((x): x is string => !!x);
    return out.length ? out.join(', ') : null;
  }

  /** The decisions the gates counted, from the engine's own counts (absent on old answers → null). */
  decisionsText(pv: BindingEvidencePreview): string | null {
    if (pv.hasDecisions === false) return 'No decisions recorded yet in any gated phase.';
    if (pv.shadowDecisions === undefined) return null;
    const shadow = `${pv.shadowDecisions} shadow decision${pv.shadowDecisions === 1 ? '' : 's'}`;
    return pv.paperDecisions != null
      ? `${shadow} and ${pv.paperDecisions} paper decision${pv.paperDecisions === 1 ? '' : 's'} counted.`
      : `${shadow} counted.`;
  }

  /** A preview problem in words that hold at zero decisions (`evidenceProblemText`). */
  problemText(p: string, pv: BindingEvidencePreview): string {
    const decisions = p.startsWith('Paper: ')
      ? (pv.paperDecisions ?? pv.paper?.decisions)
      : (pv.shadowDecisions ?? pv.shadow.decisions);
    return evidenceProblemText(p, decisions);
  }

  qualify(reason: string): void {
    const b = this.binding();
    if (!b || !this.releaseOk()) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api
      .qualify(b.id, {
        releaseId: Number(this.releaseText()),
        phase: this.phase(),
        expectedVersion: b.version,
        reason,
        promotionPolicy: this.policy(),
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          const w = writeResult(res, 'The release was not qualified.');
          if (w.kind === 'pending') {
            this.open.set(false);
            this.result.set({ outcome: 'pending', text: w.message, message: null, record: null });
            return;
          }
          const q = (
            w.kind === 'ok' ? w.data : w.kind === 'refused' ? w.data : null
          ) as BindingQualification | null;
          if (!q) {
            // A refusal without a record (stale version, contract): keep the dialog open with the engine's words.
            this.dialogError.set(
              w.kind === 'refused' ? w.message : 'The engine answered without a record.',
            );
            return;
          }
          const outcome = qualificationOutcome(q);
          this.open.set(false);
          this.result.set({
            outcome,
            text: OUTCOME_TEXT[outcome],
            message: w.kind === 'refused' ? w.message : w.kind === 'ok' ? w.message : null,
            record: q.qualification,
          });
          this.qualified.emit(q);
        },
        error: (e: unknown) => {
          this.busy.set(false);
          const w = writeErrorResult(e, 'The release was not qualified.');
          if (w.kind === 'stepup' || w.kind === 'pending') {
            this.open.set(false);
            this.result.set({ outcome: w.kind, text: w.message, message: null, record: null });
          } else this.dialogError.set(w.message);
        },
      });
  }
}
