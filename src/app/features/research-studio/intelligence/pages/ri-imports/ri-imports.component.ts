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

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  IMPORT_NOTE_MAX,
  IMPORT_NUMBERS_MAX,
  IMPORT_STATEMENT_MAX,
  cleanExtraction,
  editableExtraction,
  extractionProblems,
  importChecks,
} from '../../model/ri-agents';
import { isRouteMissing, prettyJson } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import {
  IMPORT_STATUSES,
  type ExtractedNumber,
  type ImportExtraction,
  type ResearchImportCandidate,
} from '../../types/ri.types';

const PAGE = 20;
type Action = 'accept' | 'edit' | 'reject';

function statusTone(s: string): string {
  return s === 'Accepted' || s === 'Edited'
    ? 'ok'
    : s === 'Ambiguous'
      ? 'warn'
      : s === 'Rejected'
        ? 'bad'
        : 'info';
}

function extractedText(p: ImportExtraction): string {
  const lines = [
    `Title: ${p.title}`,
    p.trialId ? `Trial: ${p.trialId}` : '',
    p.hypothesis ? `Hypothesis: ${p.hypothesis}` : '',
    `Statement: ${p.statement}`,
    `  quote: “${p.statementQuote}”`,
    `Outcome: ${p.outcome}`,
    `  quote: “${p.outcomeQuote}”`,
    `Rule declared before results: ${p.ruleDeclaredBeforeResults ? 'yes' : 'no'}`,
    ...p.criteria.map(
      (c) => `Criterion ${c.variant} ${c.metric} ${c.op} ${c.threshold} — “${c.quote}”`,
    ),
    ...p.stages.map((s) => `Stage ${s.subject}: ${s.stage} — “${s.quote}”`),
    p.executedImplementation ? `Executed: ${p.executedImplementation}` : '',
    ...p.numbers.map(
      (n) =>
        `Number ${n.label} = ${n.value}${n.unit ? ' ' + n.unit : ''}${n.population ? ` (${n.population})` : ''} — “${n.quote}”`,
    ),
    p.references.length ? `References: ${p.references.join(', ')}` : '',
    p.limits ? `Limits: ${p.limits}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/**
 * The import review queue (plan §10 "Imports review queue", FR-06; engine A2 `imports/list`, `imports/{id}/override`):
 * structured records proposed from the repository research ledgers. A record is accepted AUTOMATICALLY when the source
 * anchor, two independent extractions and the verifier agree; disagreements stay `Ambiguous` and out of evidence (retried
 * with another model). The human override here is optional — the queue never waits for it. Extracted text came from
 * repository markdown and is shown as untrusted.
 */
@Component({
  selector: 'app-ri-imports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiPendingComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Imports review queue</h2>
      <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
    </div>
    <p class="muted small">
      Records from TRIALS.md, CHARTER programmes and findings files. Two independent extractions +
      the source anchor + the verifier decide; an override is optional — the queue never waits for
      it.
      @if (!canReview()) {
        Overriding needs <code>intel.review</code>.
      }
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-imports-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    @if (pending()) {
      <app-ri-pending
        detail="the engine does not publish the import queue yet."
        waitsOn="feat/ri-a2"
      />
    } @else {
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="status()"
            (ngModelChange)="setStatus($event)"
            data-testid="ri-imports-status"
          >
            <option value="">Any</option>
            @for (s of statuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
      </div>
      <app-rs-panel-state
        [state]="state()"
        emptyText="No import candidates match."
        (retry)="load()"
      />

      @if (state().data; as page) {
        @for (c of page.data; track c.id) {
          <article
            class="panel"
            [attr.aria-labelledby]="'ri-import-h-' + c.id"
            [attr.data-testid]="'ri-imports-item-' + c.id"
          >
            <div class="panel__head">
              <h3 [id]="'ri-import-h-' + c.id">
                #{{ c.id }} <code>{{ c.sourcePath }}</code>
                <span class="muted">{{ c.sourceAnchor }}</span>
              </h3>
              <span [class]="'pill tone-' + statusTone(c.status)">{{ c.status }}</span>
            </div>
            @if (c.injectionSuspected) {
              <p
                class="notice notice--bad"
                role="alert"
                [attr.data-testid]="'ri-imports-injection-' + c.id"
              >
                <span
                  ><strong>Injection suspected</strong> in the source section: its instructions were
                  ignored; the record is untrusted text.</span
                >
              </p>
            }
            <dl class="kv small">
              <dt>Record kind</dt>
              <dd>{{ c.recordKind }}</dd>
              @if (c.statusReason) {
                <dt>Why</dt>
                <dd>{{ c.statusReason }}</dd>
              }
              <dt>Attempts</dt>
              <dd>
                {{ c.attempts }}
                @if (c.nextAttemptAtUtc) {
                  · next {{ c.nextAttemptAtUtc | date: 'd MMM, HH:mm' : 'UTC' }} UTC
                }
              </dd>
              <dt>Extractions</dt>
              <dd>A: {{ c.modelA ?? '—' }} · B: {{ c.modelB ?? '—' }}</dd>
              @if (c.questionId || c.findingId || c.ledgerImportId || c.verifierReportId) {
                <dt>Produced</dt>
                <dd>
                  @if (c.questionId) {
                    <a [routerLink]="['..', 'questions', c.questionId]"
                      >question #{{ c.questionId }}</a
                    >
                  }
                  @if (c.findingId) {
                    ·
                    <a [routerLink]="['..', 'findings', c.findingId]">finding #{{ c.findingId }}</a>
                  }
                  @if (c.ledgerImportId) {
                    · ledger import #{{ c.ledgerImportId }}
                  }
                  @if (c.verifierReportId) {
                    · verifier report #{{ c.verifierReportId }}
                  }
                </dd>
              }
              @if (c.reviewedBy) {
                <dt>Reviewed</dt>
                <dd>
                  by {{ c.reviewedBy }}
                  @if (c.reviewedAtUtc) {
                    on {{ c.reviewedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
                  }
                  @if (c.reviewNote) {
                    — “{{ c.reviewNote }}”
                  }
                </dd>
              }
            </dl>

            @if (c.proposed; as p) {
              <app-ri-transcript
                [text]="extracted(p)"
                [allUntrusted]="true"
                untrustedLabel="Extracted from repository text — untrusted"
              />
            } @else {
              <p class="muted small">No record proposed.</p>
            }

            @if (c.check) {
              <h4>Checks that kept it out of evidence</h4>
              @if (checks(c); as rows) {
                <ul class="small" [attr.data-testid]="'ri-imports-checks-' + c.id">
                  @for (r of rows; track $index) {
                    <li>
                      <strong>{{ r.kind }}</strong> · <code>{{ r.field }}</code> — {{ r.detail }}
                    </li>
                  }
                </ul>
              } @else {
                <pre class="pre">{{ pretty(c.check) }}</pre>
              }
            }

            @if (canReview()) {
              <div class="row">
                <span class="small muted">Optional override:</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.data-testid]="'ri-imports-accept-' + c.id"
                  (click)="ask(c, 'accept')"
                >
                  Accept…
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.data-testid]="'ri-imports-edit-' + c.id"
                  (click)="startEdit(c)"
                >
                  Edit…
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  [attr.data-testid]="'ri-imports-reject-' + c.id"
                  (click)="ask(c, 'reject')"
                >
                  Reject…
                </button>
              </div>
            }

            @if (editing()?.id === c.id && draft(); as d) {
              <form
                class="panel edit"
                (submit)="$event.preventDefault()"
                [attr.data-testid]="'ri-imports-form-' + c.id"
                aria-label="Corrected record"
              >
                <h4>Corrected record</h4>
                <div class="grid2">
                  <label class="col"
                    >Title
                    <input
                      class="input"
                      name="title"
                      [ngModel]="d.title"
                      (ngModelChange)="patch({ title: $event })"
                      data-testid="ri-imports-f-title"
                  /></label>
                  <label class="col"
                    >Hypothesis
                    <input
                      class="input"
                      name="hypothesis"
                      [ngModel]="d.hypothesis ?? ''"
                      (ngModelChange)="patch({ hypothesis: $event })"
                  /></label>
                  <label class="col"
                    >Outcome
                    <input
                      class="input"
                      name="outcome"
                      [ngModel]="d.outcome"
                      (ngModelChange)="patch({ outcome: $event })"
                      data-testid="ri-imports-f-outcome"
                  /></label>
                  <label class="col"
                    >Outcome quote
                    <input
                      class="input"
                      name="outcomeQuote"
                      [ngModel]="d.outcomeQuote"
                      (ngModelChange)="patch({ outcomeQuote: $event })"
                  /></label>
                </div>
                <label class="col">
                  Statement (required, ≤ {{ statementMax }})
                  <textarea
                    rows="3"
                    name="statement"
                    [attr.maxlength]="statementMax"
                    [ngModel]="d.statement"
                    (ngModelChange)="patch({ statement: $event })"
                    data-testid="ri-imports-f-statement"
                  ></textarea>
                </label>
                <label class="col">
                  Statement quote
                  <textarea
                    rows="2"
                    name="statementQuote"
                    [ngModel]="d.statementQuote"
                    (ngModelChange)="patch({ statementQuote: $event })"
                  ></textarea>
                </label>
                <label class="row small">
                  <input
                    type="checkbox"
                    name="rule"
                    [ngModel]="d.ruleDeclaredBeforeResults"
                    (ngModelChange)="patch({ ruleDeclaredBeforeResults: $event })"
                  />
                  The decision rule was declared before results
                </label>
                <fieldset class="nums">
                  <legend>Numbers ({{ d.numbers.length }} / {{ numbersMax }})</legend>
                  @for (n of d.numbers; track $index; let i = $index) {
                    <div class="row" [attr.data-testid]="'ri-imports-f-number-' + i">
                      <label class="col"
                        >Label
                        <input
                          class="input"
                          [name]="'nl' + i"
                          [ngModel]="n.label"
                          (ngModelChange)="patchNumber(i, { label: $event })"
                      /></label>
                      <label class="col"
                        >Value
                        <input
                          class="input"
                          type="number"
                          step="any"
                          [name]="'nv' + i"
                          [ngModel]="n.value"
                          (ngModelChange)="
                            patchNumber(i, {
                              value: $event === null || $event === '' ? NaN : +$event,
                            })
                          "
                      /></label>
                      <label class="col"
                        >Unit
                        <input
                          class="input"
                          [name]="'nu' + i"
                          [ngModel]="n.unit ?? ''"
                          (ngModelChange)="patchNumber(i, { unit: $event })"
                      /></label>
                      <label class="col"
                        >Population
                        <input
                          class="input"
                          [name]="'np' + i"
                          [ngModel]="n.population ?? ''"
                          (ngModelChange)="patchNumber(i, { population: $event })"
                      /></label>
                      <label class="col"
                        >Quote
                        <input
                          class="input"
                          [name]="'nq' + i"
                          [ngModel]="n.quote"
                          (ngModelChange)="patchNumber(i, { quote: $event })"
                      /></label>
                      <button
                        type="button"
                        class="btn btn-sm"
                        [attr.aria-label]="'Remove number ' + (i + 1)"
                        (click)="removeNumber(i)"
                      >
                        Remove
                      </button>
                    </div>
                  }
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="d.numbers.length >= numbersMax"
                    data-testid="ri-imports-f-add-number"
                    (click)="addNumber()"
                  >
                    Add a number
                  </button>
                </fieldset>
                <label class="col">
                  References (comma-separated)
                  <input
                    class="input"
                    name="references"
                    [ngModel]="d.references.join(', ')"
                    (ngModelChange)="patch({ references: splitRefs($event) })"
                  />
                </label>
                <label class="col">
                  Limits
                  <textarea
                    rows="2"
                    name="limits"
                    [ngModel]="d.limits ?? ''"
                    (ngModelChange)="patch({ limits: $event })"
                  ></textarea>
                </label>
                @for (p of draftProblems(); track p) {
                  <p class="small tone-bad">{{ p }}</p>
                }
                <div class="row">
                  <button type="button" class="btn" (click)="cancelEdit()">Cancel</button>
                  <button
                    type="button"
                    class="btn btn-primary"
                    [disabled]="draftProblems().length > 0"
                    data-testid="ri-imports-f-save"
                    (click)="ask(c, 'edit')"
                  >
                    Save the correction…
                  </button>
                </div>
              </form>
            }
          </article>
        }
        @if (page.data.length) {
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page_() <= 1"
              (click)="go(page_() - 1)"
            >
              Previous
            </button>
            <span class="small"
              >Page {{ page_() }} of {{ pages(page.pager.totalItemCount) }} ·
              {{ page.pager.totalItemCount }} candidates</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page_() >= pages(page.pager.totalItemCount)"
              (click)="go(page_() + 1)"
            >
              Next
            </button>
          </div>
        }
      }
    }

    <app-rs-reason-dialog
      [open]="!!asking()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="asking()?.action === 'reject' ? 'danger' : 'primary'"
      reasonLabel="Note"
      [min]="1"
      [max]="noteMax"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    />
  `,
  styles: [
    `
      .nums {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 8px;
        margin: 6px 0;
        min-width: 0;
      }
      .edit .input {
        min-width: 0;
        max-width: 100%;
      }
    `,
  ],
})
export class RiImportsPageComponent implements OnInit {
  private readonly api = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = IMPORT_STATUSES;
  readonly statusTone = statusTone;
  readonly noteMax = IMPORT_NOTE_MAX;
  readonly statementMax = IMPORT_STATEMENT_MAX;
  readonly numbersMax = IMPORT_NUMBERS_MAX;
  readonly NaN = Number.NaN;

  readonly status = signal('');
  readonly page_ = signal(1);
  readonly state = signal<PanelState<PagedData<ResearchImportCandidate>>>(IDLE);
  readonly pending = signal(false);
  readonly canReview = computed(() => this.auth.hasPermission(Permission.IntelReview));

  readonly editing = signal<ResearchImportCandidate | null>(null);
  readonly draft = signal<ImportExtraction | null>(null);
  readonly draftProblems = computed(() => {
    const d = this.draft();
    return d ? extractionProblems(d) : [];
  });

  readonly asking = signal<{ candidate: ResearchImportCandidate; action: Action } | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly dialogTitle = computed(() => {
    const a = this.asking();
    if (!a) return '';
    const what =
      a.action === 'accept' ? 'Accept' : a.action === 'reject' ? 'Reject' : 'Save the corrected';
    return `${what} import candidate #${a.candidate.id}`;
  });
  readonly dialogMessage = computed(() => {
    const a = this.asking();
    if (!a) return '';
    if (a.action === 'accept')
      return 'The proposed record becomes evidence-eligible as extracted (the verifier still binds its numbers).';
    if (a.action === 'reject')
      return 'The record stays out of research memory; the original text stays linked.';
    return 'Your corrected record replaces the extraction (status Edited); the original text stays linked.';
  });
  readonly dialogConfirm = computed(() => {
    const a = this.asking()?.action;
    return a === 'accept' ? 'Accept' : a === 'reject' ? 'Reject' : 'Save';
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('imports').subscribe(() => {
        if (!this.asking() && !this.editing()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  extracted(p: ImportExtraction): string {
    return extractedText(p);
  }

  checks(c: ResearchImportCandidate) {
    return importChecks(c.check);
  }

  pretty(v: unknown): string {
    return prettyJson(v);
  }

  pages(total: number): number {
    return Math.max(1, Math.ceil(total / PAGE));
  }

  splitRefs(text: string): string[] {
    return text.split(',').map((s) => s.trim());
  }

  setStatus(s: string): void {
    this.status.set(s ?? '');
    this.page_.set(1);
    this.load();
  }

  go(p: number): void {
    this.page_.set(p);
    this.load();
  }

  load(quiet = false): void {
    const had = this.state().data;
    if (!quiet || !had) this.state.set(LOADING);
    this.api
      .imports({ status: this.status() || null, currentPage: this.page_(), itemCountPerPage: PAGE })
      .subscribe({
        next: (r) => {
          this.pending.set(false);
          const s = envelopeState<PagedData<ResearchImportCandidate>>(
            r,
            'The import queue could not be read.',
            (d) => !d.data?.length,
          );
          if (quiet && had && s.status !== 'ready' && s.status !== 'empty') return;
          this.state.set(s);
        },
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.pending.set(true);
            this.state.set(IDLE);
            return;
          }
          if (quiet && had) return;
          this.state.set(failureState(e, 'The import queue could not be read.'));
        },
      });
  }

  startEdit(c: ResearchImportCandidate): void {
    this.editing.set(c);
    this.draft.set(editableExtraction(c));
  }

  cancelEdit(): void {
    this.editing.set(null);
    this.draft.set(null);
  }

  patch(p: Partial<ImportExtraction>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  patchNumber(i: number, p: Partial<ExtractedNumber>): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, numbers: d.numbers.map((n, k) => (k === i ? { ...n, ...p } : n)) });
  }

  addNumber(): void {
    const d = this.draft();
    if (d && d.numbers.length < IMPORT_NUMBERS_MAX)
      this.draft.set({
        ...d,
        numbers: [...d.numbers, { label: '', value: 0, unit: null, population: null, quote: '' }],
      });
  }

  removeNumber(i: number): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, numbers: d.numbers.filter((_, k) => k !== i) });
  }

  ask(candidate: ResearchImportCandidate, action: Action): void {
    if (action === 'edit' && this.draftProblems().length) return;
    this.dialogError.set(null);
    this.asking.set({ candidate, action });
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.asking.set(null);
  }

  send(note: string): void {
    const a = this.asking();
    if (!a) return;
    const d = this.draft();
    this.busy.set(true);
    this.dialogError.set(null);
    this.api
      .overrideImport(a.candidate.id, {
        action: a.action,
        note,
        ...(a.action === 'edit' && d ? { record: cleanExtraction(d) } : {}),
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (r.responseCode === AuthResponseCode.ApprovalPending) {
            this.asking.set(null);
            this.notice.set({
              tone: 'warn',
              text: r.message ?? 'Sent for a second approver; nothing changed yet.',
            });
            return;
          }
          if (!r.status) {
            this.dialogError.set(r.message ?? 'The override was refused.');
            return;
          }
          this.asking.set(null);
          if (a.action === 'edit') this.cancelEdit();
          this.notice.set({
            tone: 'ok',
            text: r.message ?? `Candidate #${a.candidate.id}: ${r.data ?? 'done'}.`,
          });
          this.load(true);
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.dialogError.set(writeFailure(e, 'The override was refused.').message);
        },
      });
  }
}
