import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import {
  RiDocFactsComponent,
  RiPagerComponent,
  RiRefComponent,
  RiStaleComponent,
} from '../../components/ri-kit';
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
import { visibleToViewer } from '../../model/ri-judgment';
import { riOptions, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import {
  IMPORT_STATUSES,
  type ExtractedNumber,
  type ImportExtraction,
  type ResearchImportCandidate,
} from '../../types/ri.types';
import { countOf, type ImportTotals, type RiPage } from '../../types/ri-totals.types';

const PAGE = 20;
type Action = 'accept' | 'edit' | 'reject';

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
    FormsModule,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · research memory · imports"
      title="Imports review queue"
      [kpis]="kpis()"
      kpiLabel="Import queue at a glance"
      [asOf]="readAt()"
      source="imports/list"
      testId="ri-imports-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
      </ng-container>
      <p rkLede class="lede">
        Records from TRIALS.md, CHARTER programmes and findings files. A record is accepted on its
        own when the source anchor, two independent extractions and the verifier agree;
        disagreements stay Ambiguous and out of evidence. An override is optional — the queue never
        waits for it.
        @if (!canReview()) {
          Overriding needs <code>intel.review</code>.
        }
      </p>
      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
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
      </ng-container>

      <rk-section
        title="Candidates"
        [count]="state().data?.pager?.totalItemCount ?? null"
        countNoun="candidates"
        hint="One compact panel per candidate. Ambiguous, proposed and flagged ones open on their own; open any other for its extraction, checks and review."
      >
        <div rkToolbar class="tb">
          <label>
            Status
            <select
              class="input"
              [ngModel]="status()"
              (ngModelChange)="setStatus($event)"
              data-testid="ri-imports-status"
            >
              <option value="">Any</option>
              @for (s of statusOptions; track s.value) {
                <option [value]="s.value">{{ s.label }}</option>
              }
            </select>
          </label>
        </div>
        @if (state().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="6" label="Loading the import queue…" />
          </div>
        } @else {
          <rk-state
            [panel]="state()"
            [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
            [emptyText]="
              status()
                ? 'No import candidates match this status.'
                : 'No import candidates. The importer proposes one per ledger section it scans.'
            "
            (retry)="load()"
          />
        }

        @if (state().data; as page) {
          <ul class="cands">
            @if (pinnedMissing()) {
              <p class="sub" data-testid="ri-imports-not-here">
                Candidate #{{ candidateId() }} is hidden from you or does not exist.
              </p>
            }
            @for (c of rowsOf(page.data); track c.id) {
              <li
                class="cand"
                [class.flag]="c.injectionSuspected"
                [class.sel]="candidateId() === c.id"
                [id]="'ri-import-' + c.id"
                [attr.data-testid]="'ri-imports-item-' + c.id"
              >
                <div class="cand__head">
                  <button
                    type="button"
                    class="cand__toggle"
                    [attr.aria-expanded]="isOpen(c)"
                    [attr.aria-controls]="'ri-import-body-' + c.id"
                    [attr.data-testid]="'ri-imports-toggle-' + c.id"
                    (click)="toggle(c)"
                  >
                    <span aria-hidden="true">{{ isOpen(c) ? '▾' : '▸' }}</span>
                    <span class="cid">#{{ c.id }}</span>
                    <code class="src" [id]="'ri-import-h-' + c.id"
                      >{{ c.sourcePath }}<span class="anchor"> {{ c.sourceAnchor }}</span></code
                    >
                  </button>
                  <rk-chip [state]="chip(c.status)" size="sm" />
                  <rk-chip kind="fact" key="kind" [label]="c.recordKind" size="sm" />
                  @if (c.sealedForEvaluation) {
                    <span
                      data-testid="ri-sealed-badge"
                      title="Sealed for evaluation — visible only to intel.admin"
                      ><rk-chip tone="warn" label="Sealed" size="sm"
                    /></span>
                  }
                  <span class="meta">
                    {{ c.attempts }} {{ c.attempts === 1 ? 'attempt' : 'attempts' }}
                    @if (c.nextAttemptAtUtc) {
                      · next {{ stamp(c.nextAttemptAtUtc) }}
                    }
                    · updated {{ stamp(c.updatedAtUtc) }}
                  </span>
                  <span class="produced">
                    @if (c.questionId) {
                      <app-ri-ref kind="question" [id]="c.questionId" />
                    }
                    @if (c.findingId) {
                      <app-ri-ref kind="finding" [id]="c.findingId" />
                    }
                  </span>
                </div>
                @if (c.injectionSuspected) {
                  <p
                    class="notice notice--bad inj"
                    role="alert"
                    [attr.data-testid]="'ri-imports-injection-' + c.id"
                  >
                    <span
                      ><strong>Injection suspected</strong> in the source section: its instructions
                      were ignored; the record is untrusted text.</span
                    >
                  </p>
                }
                @if (isOpen(c)) {
                  <div class="cand__body" [id]="'ri-import-body-' + c.id">
                    <rk-fact-grid [facts]="facts(c)" [columns]="4" />

                    <div class="pair">
                      <div>
                        <h4>Proposed record</h4>
                        @if (c.proposed; as p) {
                          <app-ri-transcript
                            [text]="extracted(p)"
                            [allUntrusted]="true"
                            untrustedLabel="Extracted from repository text — untrusted"
                          />
                        } @else {
                          <p class="sub">No record proposed.</p>
                        }
                      </div>
                      @if (c.check) {
                        <div>
                          <h4>Checks that kept it out of evidence</h4>
                          @if (checks(c); as rows) {
                            <div
                              class="rk-table-wrap"
                              tabindex="0"
                              role="region"
                              [attr.aria-label]="'Failed checks of candidate ' + c.id + ' table'"
                            >
                              <table
                                class="rk-table"
                                [attr.data-testid]="'ri-imports-checks-' + c.id"
                              >
                                <caption class="sr-only"> Failed checks </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Check</th>
                                    <th scope="col">Field</th>
                                    <th scope="col">Detail</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  @for (r of rows; track $index) {
                                    <tr>
                                      <th scope="row">{{ r.kind }}</th>
                                      <td
                                        ><code>{{ r.field }}</code></td
                                      >
                                      <td>{{ r.detail }}</td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          } @else {
                            <app-ri-doc-facts
                              [doc]="c.check"
                              [columns]="2"
                              rawLabel="As recorded (verifier check)"
                            />
                          }
                        </div>
                      }
                    </div>

                    @if (decided(c)) {
                      <p class="sub" [attr.data-testid]="'ri-imports-decided-' + c.id">
                        Already decided ({{ chip(c.status).label.toLowerCase() }}){{
                          c.reviewedBy ? ' by ' + c.reviewedBy : ''
                        }}. No override is offered on a decided candidate.
                      </p>
                    } @else if (canReview()) {
                      <div class="row">
                        <span class="sub">Optional override:</span>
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
                    } @else {
                      <p class="sub">
                        Optional override (accept, edit, reject) needs <code>intel.review</code>.
                      </p>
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
                  </div>
                }
              </li>
            }
          </ul>
          <app-ri-pager
            [page]="page_()"
            [size]="size"
            [shown]="page.data.length"
            [total]="page.pager.totalItemCount"
            label="Import candidate pages"
            testId="ri-imports-pager"
            (go)="go($event)"
          />
        }
      </rk-section>
    </rk-page-shell>

    <app-rs-reason-dialog
      [open]="!!asking()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="asking()?.action === 'reject' ? 'danger' : 'primary'"
      reasonLabel="Note"
      [max]="noteMax"
      [focusCancel]="asking()?.action === 'reject'"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    />
  `,
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tb label {
        display: grid;
        gap: 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cands {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .cand {
        border-top: 1px solid var(--rk-hairline);
        padding: 4px 0;
      }
      .cand:first-child {
        border-top: 0;
      }
      .cand.flag {
        box-shadow: inset 3px 0 0 var(--rk-tone-bad);
        padding-left: 6px;
      }
      .cand.sel {
        background: color-mix(in srgb, var(--rk-tone-info) 7%, transparent);
      }
      .cand__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        min-width: 0;
      }
      .cand__toggle {
        display: inline-flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
        padding: 4px;
        border: 0;
        border-radius: 6px;
        background: none;
        font: inherit;
        color: inherit;
        text-align: left;
        cursor: pointer;
      }
      .cand__toggle:hover {
        background: var(--rk-surface-hover);
      }
      .cand__toggle:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .cid {
        font-weight: 650;
      }
      .src {
        overflow-wrap: anywhere;
        font-size: 12px;
      }
      .anchor {
        color: var(--text-secondary);
      }
      .meta {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .produced {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-left: auto;
      }
      .inj {
        margin: 4px 0 0;
        padding: 4px 8px;
        font-size: 12.5px;
      }
      .cand__body {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 8px 4px 10px 22px;
        min-width: 0;
      }
      .cand__body h4 {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .sub {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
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
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statusOptions = riOptions('import', IMPORT_STATUSES);
  readonly size = PAGE;
  readonly noteMax = IMPORT_NOTE_MAX;
  readonly statementMax = IMPORT_STATEMENT_MAX;
  readonly numbersMax = IMPORT_NUMBERS_MAX;
  readonly NaN = Number.NaN;

  readonly status = signal('');
  readonly page_ = signal(1);
  /** `?candidate=<id>` (links from findings, questions, the briefing): that candidate opens and scrolls into view. */
  readonly candidateId = signal<number | null>(null);
  /** Explicit open / closed choices; otherwise a candidate that needs a look opens on its own. */
  private readonly openChoice = signal<ReadonlyMap<number, boolean>>(new Map());
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly state = signal<PanelState<RiPage<ResearchImportCandidate, ImportTotals>>>(IDLE);
  /** `?candidate=` not on this page of the list: read on its own (`GET imports/{id}`, engine gaps/ri) and shown first. */
  readonly pinned = signal<PanelState<ResearchImportCandidate>>(IDLE);
  readonly pinnedMissing = computed(() => {
    const s = this.pinned().status;
    return s === 'notFound' || s === 'empty' || s === 'error' || s === 'forbidden';
  });

  /** The rows shown: the page (sealed rows dropped for a viewer without intel.admin), the deep-linked candidate first when it is not on it. */
  rowsOf(rows: ResearchImportCandidate[]): ResearchImportCandidate[] {
    const shown = this.visible(rows);
    const extra = this.pinned().data;
    return extra && !shown.some((c) => c.id === extra.id)
      ? [...this.visible([extra]), ...shown]
      : shown;
  }
  readonly canReview = computed(() => this.auth.hasPermission(Permission.IntelReview));
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));

  /** Defence in depth (FR-26): sealed candidates render only for intel.admin (the engine already removed them otherwise). */
  visible(rows: ResearchImportCandidate[]): ResearchImportCandidate[] {
    return visibleToViewer(rows, this.isAdmin(), (c) => !!c.sealedForEvaluation);
  }

  /** KPIs over EVERY candidate that matches the filter — the engine's totals, never the page shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    const t = this.state().data?.totals ?? null;
    const n = (st: string) => (t ? countOf(t.byStatus, st) : null);
    const of = t ? 'matching the filter, all pages' : 'not counted by the engine';
    return [
      { label: 'Proposed', value: n('Proposed'), caption: of },
      {
        label: 'Ambiguous',
        value: n('Ambiguous'),
        caption: `out of evidence, ${of}`,
        tone: n('Ambiguous') ? 'warn' : undefined,
      },
      { label: 'Accepted', value: n('Accepted'), caption: of },
      { label: 'Edited', value: n('Edited'), caption: `accepted with edits, ${of}` },
      { label: 'Rejected', value: n('Rejected'), caption: of },
      {
        label: 'Injection suspected',
        value: t ? t.injectionSuspected : null,
        caption: of,
        tone: t?.injectionSuspected ? 'bad' : undefined,
        testId: 'ri-imports-kpi-injection',
      },
    ];
  });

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
    const qp = this.route.snapshot.queryParams;
    this.status.set(readStr(qp, 'status'));
    this.page_.set(readInt(qp, 'page', 1) ?? 1);
    this.candidateId.set(readInt(qp, 'candidate'));
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('imports').subscribe(() => {
        if (!this.asking() && !this.editing()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  chip(status: string): RkState {
    return riState('import', status);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  /** Accepted, edited or rejected: no override is offered (the engine's decision stands). */
  decided(c: ResearchImportCandidate): boolean {
    return c.status === 'Accepted' || c.status === 'Edited' || c.status === 'Rejected';
  }

  isOpen(c: ResearchImportCandidate): boolean {
    const choice = this.openChoice().get(c.id);
    if (choice !== undefined) return choice;
    return (
      this.candidateId() === c.id ||
      c.injectionSuspected ||
      c.status === 'Ambiguous' ||
      c.status === 'Proposed' ||
      this.editing()?.id === c.id
    );
  }

  toggle(c: ResearchImportCandidate): void {
    const next = new Map(this.openChoice());
    next.set(c.id, !this.isOpen(c));
    this.openChoice.set(next);
  }

  facts(c: ResearchImportCandidate): RkFact[] {
    return [
      { label: 'Why', value: c.statusReason, wide: !!c.statusReason, empty: 'no reason recorded' },
      { label: 'Extraction A', value: c.modelA, empty: 'not run' },
      { label: 'Extraction B', value: c.modelB, empty: 'not run' },
      {
        label: 'Attempts',
        value: c.attempts,
        aside: c.nextAttemptAtUtc ? `next ${utcStamp(c.nextAttemptAtUtc)}` : undefined,
      },
      { label: 'Section hash', value: shortSha(c.sectionHash), mono: true, hint: c.sectionHash },
      {
        label: 'Ledger import',
        value: c.ledgerImportId !== null ? `#${c.ledgerImportId}` : null,
        mono: true,
        empty: 'none',
      },
      {
        label: 'Verifier report',
        value: c.verifierReportId !== null ? `#${c.verifierReportId}` : null,
        mono: true,
        empty: 'none',
      },
      {
        label: 'Reviewed',
        value: c.reviewedBy,
        aside:
          [
            c.reviewedAtUtc ? utcStamp(c.reviewedAtUtc) : '',
            c.reviewNote ? `“${c.reviewNote}”` : '',
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        empty: 'not reviewed by a person',
      },
      { label: 'Created', value: utcStamp(c.createdAtUtc) },
      { label: 'Updated', value: utcStamp(c.updatedAtUtc) },
    ];
  }

  extracted(p: ImportExtraction): string {
    return extractedText(p);
  }

  checks(c: ResearchImportCandidate) {
    return importChecks(c.check);
  }

  splitRefs(text: string): string[] {
    return text.split(',').map((s) => s.trim());
  }

  setStatus(s: string): void {
    this.status.set(s ?? '');
    this.page_.set(1);
    this.sync();
    this.load();
  }

  go(p: number): void {
    this.page_.set(p);
    this.sync();
    this.load();
  }

  private sync(): void {
    writeQuery(this.router, this.route, {
      status: this.status() || null,
      page: this.page_() > 1 ? this.page_() : null,
    });
  }

  /** The deep-linked candidate when it is not on this page: `GET imports/{id}` (-14 = hidden or missing). */
  private readPinned(): void {
    const id = this.candidateId();
    const page = this.state().data?.data ?? [];
    if (
      !id ||
      page.some((c) => c.id === id) ||
      this.pinned().data?.id === id ||
      this.pinned().status === 'loading'
    )
      return;
    this.pinned.set(LOADING);
    this.api.importCandidate(id).subscribe({
      next: (r) => {
        this.pinned.set(envelopeState(r, 'The candidate could not be read.'));
        this.scrollToCandidate();
      },
      error: (e: unknown) => this.pinned.set(failureState(e, 'The candidate could not be read.')),
    });
  }

  /** Bring the deep-linked candidate into view once it is on screen. */
  private scrollToCandidate(): void {
    const id = this.candidateId();
    if (!id) return;
    setTimeout(() => {
      const el =
        typeof document !== 'undefined' ? document.getElementById(`ri-import-${id}`) : null;
      el?.scrollIntoView?.({ block: 'start' });
    });
  }

  load(quiet = false): void {
    const had = this.state().data;
    if (!quiet) this.refreshError.set(null);
    if (!quiet || !had) this.state.set(LOADING);
    this.api
      .imports({ status: this.status() || null, currentPage: this.page_(), itemCountPerPage: PAGE })
      .subscribe({
        next: (r) => {
          const s = envelopeState<RiPage<ResearchImportCandidate, ImportTotals>>(
            r,
            'The import queue could not be read.',
            (d) => !d.data?.length,
          );
          if (quiet && had && s.status !== 'ready' && s.status !== 'empty') {
            this.refreshError.set(s.message ?? 'The import queue could not be read.');
            return;
          }
          this.state.set(s);
          this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
          this.refreshError.set(null);
          this.readPinned();
          if (!quiet) this.scrollToCandidate();
        },
        error: (e: unknown) => {
          if (quiet && had) {
            this.refreshError.set(failureState(e, 'The import queue could not be read.').message);
            return;
          }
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
