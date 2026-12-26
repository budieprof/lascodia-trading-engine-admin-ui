import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';

import { AuthService } from '@core/auth/auth.service';
import { RiMemoryApiService } from '@features/research-studio/intelligence/services/ri-api.service';
import type { ResearchQuestionSummary } from '@features/research-studio/intelligence/types/ri.types';
import { labFailure, labEnvelope } from '@features/research-studio/laboratory/model/lab.logic';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { CHART_LAB_PERMISSIONS, type ChartSelection } from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import {
  SelectionEngineService,
  writePathOf,
  writePathText,
  type EngineKind,
} from './selection-engine';
import {
  DEVELOPMENT_HISTORY_SENTENCE,
  NOT_STORED_TEXT,
  createBody,
  decisionText,
  formProblems,
  initialForm,
  recordFailure,
  recordOutcome,
  type QuestionForm,
  type RecordOutcome,
} from './selection-question';
import { selectionOfQuestion } from './selection-wire';

type ListState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; rows: ResearchQuestionSummary[] }
  | { kind: 'empty' }
  | { kind: 'failed'; text: string };

/**
 * P2-A · "Record as a research question" (intel.review) and "Use an existing question" (intel.read) for the captured
 * selection. The form shows the exact decision text that is saved, machine-readable line included (E7 fallback).
 */
@Component({
  selector: 'app-chart-lab-selection-question',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialogComponent],
  styles: `
    :host {
      display: block;
      margin-top: 8px;
    }
    h4 {
      margin: 8px 0 4px;
      font-size: 12px;
    }
    label {
      display: block;
      margin: 4px 0 2px;
      color: var(--text-muted, #57606a);
    }
    input,
    textarea {
      font: inherit;
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface, #fff);
      color: inherit;
      padding: 3px 5px;
    }
    textarea {
      min-height: 44px;
      resize: vertical;
    }
    pre {
      white-space: pre-wrap;
      word-break: break-all;
      font-size: 11px;
      background: var(--surface-2, #f6f8fa);
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      padding: 4px 6px;
      margin: 2px 0;
    }
    button {
      font: inherit;
      margin: 4px 4px 0 0;
      padding: 2px 8px;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface, #fff);
      color: inherit;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .note {
      color: var(--text-muted, #57606a);
      margin: 2px 0;
    }
    .warn {
      color: var(--warning, #9a6700);
    }
    .bad {
      color: var(--danger, #cf222e);
    }
    ul {
      margin: 2px 0;
      padding-left: 16px;
    }
    .row {
      display: flex;
      gap: 4px;
      align-items: center;
    }
  `,
  template: `
    @if (state.questionId(); as qid) {
      <p data-testid="chart-lab-selection-question-id">
        Linked to research question #{{ qid }}.
        <a [href]="'/research-studio/intelligence/questions/' + qid"
          >Open in Research Intelligence</a
        >
      </p>
    }

    <h4>Record as a research question</h4>
    @if (!canReview()) {
      <p class="note" data-testid="chart-lab-selection-needs-review">
        Recording a question needs intel.review.
      </p>
    } @else if (!formOpen()) {
      <button type="button" data-testid="chart-lab-selection-record-open" (click)="openForm()">
        Record as a research question…
      </button>
    } @else {
      <label for="clq-title">Title</label>
      <input
        id="clq-title"
        data-testid="chart-lab-selection-q-title"
        [value]="form().title"
        (input)="patch('title', $any($event.target).value)"
      />
      <label for="clq-decision">Decision this informs</label>
      <textarea
        id="clq-decision"
        data-testid="chart-lab-selection-q-decision"
        [value]="form().decision"
        (input)="patch('decision', $any($event.target).value)"
      ></textarea>
      <label for="clq-ex">Competing explanations (one per line, optional)</label>
      <textarea
        id="clq-ex"
        data-testid="chart-lab-selection-q-explanations"
        [value]="form().explanations"
        (input)="patch('explanations', $any($event.target).value)"
      ></textarea>
      <label for="clq-stop">Stop rule (optional)</label>
      <input
        id="clq-stop"
        data-testid="chart-lab-selection-q-stop"
        [value]="form().stopRule"
        (input)="patch('stopRule', $any($event.target).value)"
      />
      <label for="clq-preview">Decision text that will be saved</label>
      <pre id="clq-preview" data-testid="chart-lab-selection-q-preview">{{ preview() }}</pre>
      @if (engine(); as k) {
        <p class="note" data-testid="chart-lab-selection-q-path">{{ pathText() }}</p>
        @if (path() === 'text') {
          <p class="note">
            The last line is machine-readable: it keeps the chart selection in the question's text.
          </p>
        }
      } @else {
        <p class="note" data-testid="chart-lab-selection-q-path-checking">
          Checking how this engine stores a selection…
        </p>
      }
      <p class="note" data-testid="chart-lab-selection-q-history">{{ historySentence }}</p>
      @if (problems().length) {
        <ul class="warn" data-testid="chart-lab-selection-q-problems">
          @for (p of problems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }
      <button
        type="button"
        data-testid="chart-lab-selection-record"
        [disabled]="problems().length > 0 || busy() || engine() === null"
        (click)="confirmOpen.set(true)"
      >
        Record…
      </button>
      <button type="button" (click)="formOpen.set(false)">Close</button>
    }
    @if (outcome(); as o) {
      <div
        data-testid="chart-lab-selection-q-outcome"
        [class.bad]="o.kind !== 'recorded' && o.kind !== 'pending'"
        role="status"
      >
        {{ o.text }}
        @if (o.kind === 'recorded') {
          @switch (stored()) {
            @case ('checking') {
              <span data-testid="chart-lab-selection-q-stored-checking"
                >Checking the stored selection…</span
              >
            }
            @case ('stored') {
              <span data-testid="chart-lab-selection-q-stored"
                >Selection saved as a structured field.</span
              >
            }
            @case ('not-stored') {
              <span class="bad" data-testid="chart-lab-selection-q-not-stored">{{
                notStoredText
              }}</span>
            }
            @case ('unchecked') {
              <span class="bad" data-testid="chart-lab-selection-q-unchecked"
                >The stored selection could not be read back: open the question to check it.</span
              >
            }
            @case ('text') {
              <span data-testid="chart-lab-selection-q-stored-text"
                >Selection kept in the question's text.</span
              >
            }
          }
        }
        @if (o.kind === 'invalid' && o.fields.length) {
          <ul>
            @for (f of o.fields; track f) {
              <li>{{ f }}</li>
            }
          </ul>
        }
      </div>
    }

    <h4>Use an existing question</h4>
    @if (!canRead()) {
      <p class="note" data-testid="chart-lab-selection-needs-read">
        Finding a question needs intel.read.
      </p>
    } @else {
      <div class="row">
        <input
          aria-label="Search questions"
          data-testid="chart-lab-selection-q-search"
          placeholder="Search questions"
          [value]="search()"
          (input)="search.set($any($event.target).value)"
          (keydown.enter)="find()"
        />
        <button type="button" data-testid="chart-lab-selection-q-find" (click)="find()"
          >Find</button
        >
      </div>
      @switch (list().kind) {
        @case ('loading') {
          <p class="note">Loading questions…</p>
        }
        @case ('empty') {
          <p class="note" data-testid="chart-lab-selection-q-none">No question matches.</p>
        }
        @case ('failed') {
          <p class="bad" data-testid="chart-lab-selection-q-list-failed">{{ listText() }}</p>
        }
        @case ('ready') {
          <ul data-testid="chart-lab-selection-q-list">
            @for (q of rows(); track q.id) {
              <li>
                #{{ q.id }} {{ q.title }}
                @if (hasSelection(q)) {
                  <span class="note">· carries a chart selection</span>
                }
                <button
                  type="button"
                  [attr.data-testid]="'chart-lab-selection-q-use-' + q.id"
                  (click)="use(q.id)"
                >
                  Use
                </button>
              </li>
            }
          </ul>
          <p class="note">
            Using a question links it in this view only: the question's text is not changed.
          </p>
        }
      }
    }

    <app-confirm-dialog
      [open]="confirmOpen()"
      title="Record this research question?"
      message="This records a research question in Research Intelligence with the chart selection. The selection is development data: the window has been seen, so it can never be a confirmation window."
      confirmLabel="Record question"
      confirmTestId="chart-lab-selection-record-confirm"
      [loading]="busy()"
      (confirm)="record()"
      (cancelled)="confirmOpen.set(false)"
    >
      <p>{{ historySentence }}</p>
      <p>{{ pathText() }}</p>
      <pre>{{ preview() }}</pre>
    </app-confirm-dialog>
  `,
})
export class ChartLabSelectionQuestionComponent {
  readonly selection = input.required<ChartSelection>();
  readonly state = inject(ChartLabState);
  private readonly auth = inject(AuthService);
  private readonly ri = inject(RiMemoryApiService);
  private readonly engines = inject(SelectionEngineService);

  readonly historySentence = DEVELOPMENT_HISTORY_SENTENCE;
  readonly notStoredText = NOT_STORED_TEXT;
  /** The detected engine (null while checking). */
  readonly engine = signal<EngineKind | null>(null);
  readonly path = computed(() => writePathOf(this.engine() ?? 'unknown'));
  readonly pathText = computed(() => writePathText(this.engine() ?? 'unknown'));
  /** After a structured create: is the selection on the stored question? */
  readonly stored = signal<'checking' | 'stored' | 'not-stored' | 'unchecked' | 'text' | null>(
    null,
  );

  readonly canReview = computed(() => this.auth.hasPermission(CHART_LAB_PERMISSIONS.intelReview));
  readonly canRead = computed(() => this.auth.hasPermission(CHART_LAB_PERMISSIONS.intelRead));

  readonly formOpen = signal(false);
  readonly confirmOpen = signal(false);
  readonly busy = signal(false);
  readonly form = signal<QuestionForm>({ title: '', decision: '', explanations: '', stopRule: '' });
  readonly outcome = signal<RecordOutcome | null>(null);
  readonly preview = computed(() => decisionText(this.form(), this.selection(), this.path()));
  readonly problems = computed(() => formProblems(this.form(), this.selection(), this.path()));

  readonly search = signal('');
  readonly list = signal<ListState>({ kind: 'idle' });
  readonly rows = computed(() => {
    const l = this.list();
    return l.kind === 'ready' ? l.rows : [];
  });
  readonly listText = computed(() => {
    const l = this.list();
    return l.kind === 'failed' ? l.text : '';
  });

  openForm(): void {
    this.form.set(initialForm(this.selection()));
    this.outcome.set(null);
    this.stored.set(null);
    this.formOpen.set(true);
    if (this.engine() === null) this.engines.detect().subscribe((k) => this.engine.set(k));
  }

  patch(key: keyof QuestionForm, value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  record(): void {
    if (this.busy() || this.problems().length || this.engine() === null) return;
    const path = this.path();
    const sel = this.selection();
    const body = createBody(this.form(), sel, path);
    this.busy.set(true);
    this.ri.createQuestion(body).subscribe({
      next: (r) => this.settle(recordOutcome(r), path, sel.digest),
      error: (e: unknown) => this.settle(recordFailure(e), path, sel.digest),
    });
  }

  private settle(o: RecordOutcome, path: 'structured' | 'text', digest: string): void {
    this.busy.set(false);
    this.confirmOpen.set(false);
    this.outcome.set(o);
    if (o.kind !== 'recorded') return;
    this.state.questionId.set(o.id);
    this.formOpen.set(false);
    if (path === 'text') {
      this.stored.set('text');
      return;
    }
    // Structured path: read the question back; never re-post on our own.
    this.stored.set('checking');
    this.ri.question(o.id).subscribe({
      next: async (r) => {
        if (!r?.status || !r.data) return this.stored.set('unchecked');
        const got = await selectionOfQuestion(r.data);
        this.stored.set(
          got?.source === 'structured' && got.selection.digest === digest ? 'stored' : 'not-stored',
        );
      },
      error: () => this.stored.set('unchecked'),
    });
  }

  hasSelection(q: ResearchQuestionSummary): boolean {
    return (q as { hasChartSelection?: unknown }).hasChartSelection === true;
  }

  find(): void {
    this.list.set({ kind: 'loading' });
    this.ri.questions({ search: this.search().trim() || null, itemCountPerPage: 20 }).subscribe({
      next: (r) => {
        const s = labEnvelope(r, 'This question list', 'The questions could not be read.');
        if (s.status === 'ready' || s.status === 'empty') {
          const rows = s.data?.data ?? [];
          this.list.set(rows.length ? { kind: 'ready', rows } : { kind: 'empty' });
        } else this.list.set({ kind: 'failed', text: listWords(s.status, s.message) });
      },
      error: (e: unknown) => {
        const s = labFailure(e, 'This question list', 'The questions could not be read.');
        this.list.set({ kind: 'failed', text: listWords(s.status, s.message) });
      },
    });
  }

  use(id: number): void {
    this.state.questionId.set(id);
  }
}

function listWords(status: string, message: string | null): string {
  if (status === 'unavailable')
    return 'This engine does not serve Research Intelligence questions.';
  if (status === 'disabled')
    return `Research Intelligence is switched off: ${message ?? ''}`.trim();
  if (status === 'forbidden') return `Refused: ${message ?? 'needs intel.read'}`;
  return message ?? 'The questions could not be read.';
}
