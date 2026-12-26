import { ChartLabDesignRecordComponent } from '../design/chart-lab-design-record.component';
import type { RecordedDesign } from '../design/design-record.logic';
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
import { RouterLink } from '@angular/router';

import type { ResponseData } from '@core/api/api.types';
import { budgetRows } from '@features/research-studio/intelligence/model/ri-logic';
import type { ResearchMandate } from '@features/research-studio/intelligence/types/ri.types';
import {
  budgetText,
  outcomeState,
  priorText,
  statusState,
  writeOutcome,
} from '@features/research-studio/laboratory/model/lab.logic';
import {
  LabCommandsService,
  type AttributeLabCommand,
  type LabAttributionAnswer,
  type LabOpenResult,
} from '@features/research-studio/laboratory/services/lab-commands.service';
import { LabActivityService } from '@features/research-studio/laboratory/services/lab-context.service';
import type {
  LabAttribution,
  LabInvestigationSummary,
} from '@features/research-studio/laboratory/types/lab.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { SelectValueDirective } from '@shared/directives/select-value.directive';

import type { ChartLabPort, ChartSelection } from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { ChartLabClient } from './chart-lab-client';
import {
  AL2_TEXT,
  DEVELOPMENT_DATA,
  WITHHELD_PRIOR,
  attributionTerminal,
  isAttributionBusy,
  UNKNOWN_OUTCOME_TEXT,
  attributeBody,
  cancelReasonProblem,
  capabilityText,
  designsOfQuestion,
  envelopeFailure,
  freshnessHeadline,
  freshnessRows,
  openBody,
  subjectChoices,
  thrownFailure,
  utcText,
  windowText,
  type ClientCapability,
  type Failure,
} from './chart-lab-client.logic';

type ExplainPhase =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; text: string }
  | { kind: 'failed'; text: string }
  /** E11: another request holds the key and runs it; polled every 3 s and on `lab.attribution.completed`. */
  | { kind: 'running'; id: number; text: string }
  /** E11 `attribution-busy`: nothing ran; a MANUAL "Try again" re-sends the same body and key. */
  | { kind: 'try-again'; text: string }
  | { kind: 'unknown'; text: string; note: string | null; found: number[]; rereading: boolean };

type OpenPhase =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'answered'; tone: 'ok' | 'warn' | 'bad'; text: string };

interface ExplainAttempt {
  sel: ChartSelection;
  strategyId: number;
  investigationId: number | null;
  before: number[];
  /** The exact body sent (with its request key): a resume or a manual try again re-sends it unchanged. */
  body: AttributeLabCommand;
}

/** How often a Running attribution (E11 `existing` while another request runs it) is re-read. */
export const ATTRIBUTION_POLL_MS = 3000;

/**
 * P2-B · the Laboratory tab on the chart (behind `chart-lab`, mounted only by `ChartLabPanelComponent`). Shows the
 * trials already spent on the selection's window, explains it (an attribution — a synchronous engine run of 2ⁿ recorded
 * coalition replays), opens an investigation on it, lists the question's investigations (select / cancel) and says
 * "Find similar" waits for AL-2. Every evaluation is the laboratory's: this tab builds requests and words answers.
 */
@Component({
  selector: 'app-chart-lab-client',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ConfirmDialogComponent,
    ChartLabDesignRecordComponent,
    SelectValueDirective,
  ],
  providers: [LabActivityService, ChartLabClient],
  styles: `
    :host {
      display: block;
      font-size: 12px;
      color: var(--text, #1f2328);
    }
    section {
      border-top: 1px solid var(--border, #c9ced6);
      padding: 8px 0;
    }
    section:first-of-type {
      border-top: 0;
      padding-top: 0;
    }
    h4 {
      margin: 0 0 4px;
      font-size: 12px;
      font-weight: 600;
    }
    p {
      margin: 2px 0;
    }
    .muted {
      color: var(--text-muted, #6b7280);
    }
    .state {
      color: var(--text-muted, #6b7280);
      font-style: italic;
    }
    .warn {
      color: var(--warning, #9a6700);
    }
    .bad {
      color: var(--danger, #cf222e);
    }
    .ok {
      color: var(--success, #1a7f37);
    }
    .chip {
      display: inline-block;
      padding: 0 6px;
      border-radius: 999px;
      border: 1px solid var(--border, #c9ced6);
      font-size: 11px;
    }
    label {
      display: block;
      margin: 4px 0 2px;
    }
    select,
    input,
    textarea {
      font: inherit;
      width: 100%;
      box-sizing: border-box;
      padding: 2px 4px;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface, #fff);
      color: inherit;
    }
    button {
      font: inherit;
      padding: 2px 8px;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface-2, #f6f8fa);
      color: inherit;
      cursor: pointer;
      margin-top: 4px;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    th,
    td {
      text-align: left;
      padding: 1px 3px;
      border-bottom: 1px solid var(--border, #e1e4e8);
      vertical-align: top;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li button {
      width: 100%;
      text-align: left;
    }
    li button[aria-pressed='true'] {
      border-color: var(--accent, #2962ff);
    }
    a {
      color: var(--accent, #2962ff);
    }
  `,
  template: `
    <div data-testid="chart-lab-client">
      <p data-testid="chart-lab-client-selection">
        @if (selection(); as s) {
          Selection: {{ s.symbol }} {{ s.timeframe }} · {{ windowOf(s) }} ·
          <span class="chip">{{ devData }}</span>
        } @else {
          <span class="state">No selection yet: capture one on the Selection tab.</span>
        }
      </p>

      <!-- Trials already spent on this window (RI freshness: the engine's counts) -->
      <section data-testid="chart-lab-freshness" aria-label="Trials already spent on this window">
        <h4>Trials already spent on this window</h4>
        @if (notReady(client.freshnessCapability()); as why) {
          <p class="state" data-testid="chart-lab-freshness-state">{{ why }}</p>
        } @else if (!selection()) {
          <p class="state" data-testid="chart-lab-freshness-state">Capture a selection first.</p>
        } @else {
          @let f = client.freshness();
          @if (f.status === 'loading' && !f.data) {
            <p class="state" data-testid="chart-lab-freshness-state">Loading…</p>
          } @else if (f.status === 'failed' && !f.data) {
            <p class="bad" data-testid="chart-lab-freshness-state">{{ failureText(f.failure) }}</p>
          } @else if (f.data; as r) {
            @if (f.status === 'failed') {
              <p class="warn"
                >The refresh failed ({{ failureText(f.failure) }}); showing the last read.</p
              >
            }
            <p data-testid="chart-lab-freshness-headline">{{ headline(r) }}</p>
            @if (r.confirmationAllowed === false) {
              <p class="warn">The engine says a confirmation may not use this window.</p>
            }
            @if (rows(r).length) {
              <table data-testid="chart-lab-freshness-buckets">
                <thead>
                  <tr>
                    <th scope="col">Month (UTC)</th>
                    <th scope="col">Family</th>
                    <th scope="col">State</th>
                    <th scope="col">Effective trials</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of rows(r); track b.key) {
                    <tr>
                      <td>{{ b.period }} {{ b.timeframe }}</td>
                      <td>{{ b.family }}</td>
                      <td>{{ b.state }}{{ b.confirmationSpent ? ' · confirmation spent' : '' }}</td>
                      <td>
                        {{ b.effectiveTrialCount }}{{ b.lowerBound ? ' (lower bound)' : '' }}
                        <span class="muted"
                          >({{ b.trialCount }} own, {{ b.inheritedTrialCount }} inherited)</span
                        >
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="state">No bucket recorded on this window.</p>
            }
          } @else if (f.status === 'empty') {
            <p class="state" data-testid="chart-lab-freshness-state">The engine sent no report.</p>
          }
        }
      </section>

      <!-- Explain this window (POST alpha-lab/attributions) -->
      <section data-testid="chart-lab-explain" aria-label="Explain this window">
        <h4>Explain this window</h4>
        @if (notReady(client.explainCapability()); as why) {
          <p class="state" data-testid="chart-lab-explain-state">{{ why }}</p>
        } @else if (!selection()) {
          <p class="state" data-testid="chart-lab-explain-state">Capture a selection first.</p>
        } @else if (!subjects().length) {
          <p class="state" data-testid="chart-lab-explain-state"
            >Isolate a strategy first: the laboratory explains one strategy at a time.</p
          >
        } @else {
          <label for="chart-lab-explain-subject">Strategy</label>
          <select
            id="chart-lab-explain-subject"
            data-testid="chart-lab-explain-subject"
            [appSelectValue]="subject()"
            (change)="pickSubject($event)"
          >
            @for (id of subjects(); track id) {
              <option [value]="String(id)">Strategy #{{ id }}</option>
            }
          </select>
          <p class="muted" data-testid="chart-lab-explain-under">
            @if (state.investigationId(); as inv) {
              Under investigation #{{ inv }}.
            } @else {
              Not under an investigation (choose one below to charge it).
            }
          </p>
          <button
            type="button"
            data-testid="chart-lab-explain-run"
            [disabled]="
              explain().kind === 'busy' ||
              explain().kind === 'running' ||
              (explain().kind === 'unknown' && rereadBusy())
            "
            (click)="explainConfirm.set(true)"
          >
            Explain this window…
          </button>
        }
        @switch (explain().kind) {
          @case ('busy') {
            <p class="state" data-testid="chart-lab-explain-outcome" aria-live="polite">
              Running: the laboratory replays every recorded coalition inside this request. It may
              take a while; it is never retried.
            </p>
          }
          @case ('done') {
            <p class="ok" data-testid="chart-lab-explain-outcome">{{ explainText() }}</p>
          }
          @case ('running') {
            <p class="state" data-testid="chart-lab-explain-outcome" aria-live="polite">{{
              explainText()
            }}</p>
          }
          @case ('try-again') {
            <div class="warn" data-testid="chart-lab-explain-outcome">
              <p>{{ explainText() }}</p>
              <button type="button" data-testid="chart-lab-explain-try-again" (click)="resend()"
                >Try again</button
              >
            </div>
          }
          @case ('failed') {
            <p class="bad" data-testid="chart-lab-explain-outcome">{{ explainText() }}</p>
          }
          @case ('unknown') {
            @let u = unknown();
            <div data-testid="chart-lab-explain-outcome" class="warn" aria-live="polite">
              <p>{{ unknownText }}</p>
              @if (u) {
                @if (u.rereading) {
                  <p class="state">Re-reading…</p>
                } @else if (u.note) {
                  <p data-testid="chart-lab-explain-reread-note">{{ u.note }}</p>
                }
                @for (a of u.found; track a) {
                  <button
                    type="button"
                    [attr.data-testid]="'chart-lab-explain-found-' + a"
                    (click)="showAttribution(a)"
                  >
                    Recorded: attribution #{{ a }} — show it in Results
                  </button>
                }
                <button
                  type="button"
                  data-testid="chart-lab-explain-reread"
                  [disabled]="u.rereading"
                  (click)="reread()"
                >
                  Re-read
                </button>
                <button
                  type="button"
                  data-testid="chart-lab-explain-resume"
                  [disabled]="u.rereading"
                  (click)="resend()"
                >
                  Resume with the same key
                </button>
              }
            </div>
          }
        }
      </section>

      <!-- Open an investigation (POST alpha-lab/investigations) -->
      <section data-testid="chart-lab-open" aria-label="Open an investigation">
        <h4>Open an investigation</h4>
        @if (notReady(client.openCapability()); as why) {
          <p class="state" data-testid="chart-lab-open-state">{{ why }}</p>
        } @else if (!selection()) {
          <p class="state" data-testid="chart-lab-open-state">Capture a selection first.</p>
        } @else {
          @if (state.questionId(); as q) {
            <p data-testid="chart-lab-open-question"
              >Question #{{ q }} (recorded from this selection).</p
            >
          } @else {
            <label for="chart-lab-open-question-search">Question</label>
            <input
              id="chart-lab-open-question-search"
              data-testid="chart-lab-open-question-search"
              type="search"
              placeholder="Search questions"
              (change)="searchQuestions($event)"
            />
            @let qs = client.questions();
            @if (qs.status === 'loading' && !qs.data) {
              <p class="state">Loading questions…</p>
            } @else if (qs.status === 'failed' && !qs.data) {
              <p class="bad">{{ failureText(qs.failure) }}</p>
            } @else if (qs.status === 'empty') {
              <p class="state" data-testid="chart-lab-open-no-question"
                >No question found: record one on the Selection tab.</p
              >
            } @else {
              <select
                data-testid="chart-lab-open-question"
                [appSelectValue]="pickedQuestion()"
                (change)="pickQuestion($event)"
              >
                <option value="">Choose a question</option>
                @for (q of qs.data ?? []; track q.id) {
                  <option [value]="String(q.id)">#{{ q.id }} {{ q.title }}</option>
                }
              </select>
            }
          }

          <label for="chart-lab-open-mandate">Active mandate</label>
          @let ms = client.mandates();
          @if (ms.status === 'loading' && !ms.data) {
            <p class="state">Loading mandates…</p>
          } @else if (ms.status === 'failed' && !ms.data) {
            <p class="bad" data-testid="chart-lab-open-mandate-state">{{
              failureText(ms.failure)
            }}</p>
          } @else if (ms.status === 'empty') {
            <p class="state" data-testid="chart-lab-open-mandate-state"
              >No active mandate: a mandate is issued in Research Intelligence (intel.mandate).</p
            >
            <a
              data-testid="chart-lab-open-mandate-link"
              routerLink="/research-studio/intelligence/programmes"
              >Programmes &amp; mandates</a
            >
          } @else {
            <select
              id="chart-lab-open-mandate"
              data-testid="chart-lab-open-mandate"
              [appSelectValue]="mandateId()"
              (change)="pickMandate($event)"
            >
              <option value="">Choose a mandate</option>
              @for (m of ms.data ?? []; track m.id) {
                <option [value]="String(m.id)"
                  >#{{ m.id }} {{ m.title
                  }}{{ m.questionId === questionId() ? ' (this question)' : '' }}</option
                >
              }
            </select>
            @if (mandate(); as m) {
              <p class="muted" data-testid="chart-lab-open-budget">Remaining: {{ budgetOf(m) }}</p>
            }
          }

          <label for="chart-lab-open-design">Frozen design record of this question</label>
          @if (questionId() === null) {
            <p class="state">Choose a question first.</p>
          } @else {
            @let ds = client.designs();
            @if (ds.status === 'loading' && !ds.data) {
              <p class="state">Loading design records…</p>
            } @else if (ds.status === 'failed' && !ds.data) {
              <p class="bad" data-testid="chart-lab-open-design-state">{{
                failureText(ds.failure)
              }}</p>
            } @else {
              @let dq = designsView();
              @if (dq.rows.length) {
                <select
                  id="chart-lab-open-design"
                  data-testid="chart-lab-open-design"
                  [appSelectValue]="designId()"
                  (change)="pickDesign($event)"
                >
                  <option value="">Choose a design record</option>
                  @for (d of dq.rows; track d.id) {
                    <option [value]="String(d.id)">#{{ d.id }} {{ d.title }}</option>
                  }
                </select>
              } @else if (ds.status !== 'loading') {
                <p class="state" data-testid="chart-lab-open-design-state">{{
                  moreDesigns()
                    ? 'None of this question in the ' + dq.read + ' read: show more.'
                    : 'No frozen design record for this question yet.'
                }}</p>
              }
              @if (dq.filteredInBrowser) {
                <p class="muted" data-testid="chart-lab-open-design-note"
                  >Filtered in the browser over {{ dq.read }} read.</p
                >
              }
              @if (moreDesigns()) {
                <button
                  type="button"
                  data-testid="chart-lab-open-design-more"
                  (click)="client.loadDesigns(questionId()!, true)"
                  >Show more</button
                >
              }
            }
          }

          <!-- P2-E (round 6 route): record a design for this question; the engine's rules set its status. -->
          <app-chart-lab-design-record
            [questionId]="questionId()"
            [selection]="selection()"
            (recorded)="onDesignRecorded($event)"
          />

          @if (!subjects().length) {
            <p class="state" data-testid="chart-lab-open-subject-state"
              >Isolate a strategy first: the subject is a strategy.</p
            >
          } @else {
            <p class="muted">Subject: strategy #{{ subject() }} (pick it above).</p>
          }
          <button
            type="button"
            data-testid="chart-lab-open-run"
            [disabled]="!openReady() || open().kind === 'busy'"
            (click)="openConfirm.set(true)"
          >
            Open an investigation…
          </button>
        }
        @switch (open().kind) {
          @case ('busy') {
            <p class="state" data-testid="chart-lab-open-outcome">Opening…</p>
          }
          @case ('answered') {
            <p [class]="openTone()" data-testid="chart-lab-open-outcome">{{ openText() }}</p>
          }
        }
      </section>

      <!-- This question's investigations -->
      <section data-testid="chart-lab-investigations" aria-label="This question's investigations">
        <h4>This question's investigations</h4>
        @if (notReady(client.listCapability()); as why) {
          <p class="state" data-testid="chart-lab-investigations-state">{{ why }}</p>
        } @else if (questionId() === null) {
          <p class="state" data-testid="chart-lab-investigations-state"
            >Choose or record a question first.</p
          >
        } @else {
          @let l = client.investigations();
          @if (l.status === 'loading' && !l.data) {
            <p class="state" data-testid="chart-lab-investigations-state">Loading…</p>
          } @else if (l.status === 'failed' && !l.data) {
            <p class="bad" data-testid="chart-lab-investigations-state">{{
              failureText(l.failure)
            }}</p>
          } @else if (l.status === 'empty') {
            <p class="state" data-testid="chart-lab-investigations-state"
              >None yet for question #{{ questionId() }}.</p
            >
          } @else {
            @if (l.status === 'failed') {
              <p class="warn"
                >The refresh failed ({{ failureText(l.failure) }}); showing the last read.</p
              >
            }
            <ul>
              @for (r of l.data ?? []; track r.investigationId) {
                <li>
                  <button
                    type="button"
                    [attr.data-testid]="'chart-lab-investigation-' + r.investigationId"
                    [attr.aria-pressed]="state.investigationId() === r.investigationId"
                    (click)="state.investigationId.set(r.investigationId)"
                  >
                    #{{ r.investigationId }} · {{ status(r.status) }} · {{ outcome(r) }} ·
                    {{ r.trialCount ?? 'not recorded' }} trials · budget {{ budget(r) }} · prior:
                    {{ prior(r) }}
                  </button>
                </li>
              }
            </ul>
          }
          @if (state.investigationId(); as id) {
            @let d = client.investigation();
            <div data-testid="chart-lab-investigation-detail">
              @if (d.status === 'loading' && !d.data) {
                <p class="state">Loading investigation #{{ id }}…</p>
              } @else if (d.status === 'failed' && !d.data) {
                <p class="bad">{{ failureText(d.failure) }}</p>
              } @else if (d.data; as inv) {
                <p>
                  #{{ inv.investigationId }} · {{ status(inv.status)
                  }}{{ inv.statusReason ? ': ' + inv.statusReason : '' }} ·
                  {{ inv.attributionIds.length }} attribution(s)
                </p>
                @let t = client.trials();
                <p class="muted" data-testid="chart-lab-investigation-trials">
                  @if (t.status === 'ready' && t.data) {
                    {{ t.data.pager.totalItemCount }} trial(s) recorded (the engine's count).
                  } @else if (t.status === 'empty') {
                    No trial recorded yet.
                  } @else if (t.status === 'failed') {
                    Trials: {{ failureText(t.failure) }}
                  } @else {
                    Reading trials…
                  }
                </p>
                <a
                  data-testid="chart-lab-open-in-lab"
                  [routerLink]="['/research-studio/lab/investigations', inv.investigationId]"
                >
                  Open in the laboratory
                </a>
                @if (cancelBlock(inv.status); as why) {
                  <p class="state" data-testid="chart-lab-cancel-state">{{ why }}</p>
                } @else {
                  <button type="button" data-testid="chart-lab-cancel" (click)="startCancel()"
                    >Cancel…</button
                  >
                }
                @if (cancelResult(); as c) {
                  <p [class]="c.ok ? 'ok' : 'bad'" data-testid="chart-lab-cancel-outcome">{{
                    c.text
                  }}</p>
                }
              }
            </div>
          }
        }
      </section>

      <!-- Find similar: AL-2 -->
      <section data-testid="chart-lab-find-similar-section" aria-label="Find similar">
        <h4>Find similar</h4>
        <button
          type="button"
          data-testid="chart-lab-find-similar"
          disabled
          aria-describedby="chart-lab-find-similar-why"
          >Find similar</button
        >
        <p
          class="state"
          id="chart-lab-find-similar-why"
          data-testid="chart-lab-find-similar-state"
          >{{ al2 }}</p
        >
      </section>
    </div>

    <app-confirm-dialog
      [open]="explainConfirm()"
      title="Explain this window"
      [message]="explainMessage()"
      confirmLabel="Explain"
      confirmTestId="chart-lab-explain-confirm"
      (confirm)="runExplain()"
      (cancelled)="explainConfirm.set(false)"
    />
    <app-confirm-dialog
      [open]="openConfirm()"
      title="Open an investigation"
      [message]="openMessage()"
      confirmLabel="Open"
      confirmTestId="chart-lab-open-confirm"
      (confirm)="runOpen()"
      (cancelled)="openConfirm.set(false)"
    />
    <app-confirm-dialog
      [open]="cancelOpen()"
      title="Cancel the investigation"
      [message]="cancelMessage()"
      confirmLabel="Cancel the investigation"
      cancelLabel="Keep it running"
      confirmVariant="destructive"
      confirmTestId="chart-lab-cancel-confirm"
      [loading]="cancelBusy()"
      [confirmDisabled]="!!cancelProblem()"
      (confirm)="runCancel()"
      (cancelled)="cancelOpen.set(false)"
    >
      <label for="chart-lab-cancel-reason">Reason (at least 5 characters)</label>
      <textarea
        id="chart-lab-cancel-reason"
        data-testid="chart-lab-cancel-reason"
        rows="2"
        [value]="cancelReason()"
        (input)="cancelReason.set($any($event.target).value)"
      ></textarea>
      @if (cancelProblem(); as p) {
        <p class="muted">{{ p }}</p>
      }
    </app-confirm-dialog>
  `,
})
export class ChartLabActionsComponent {
  readonly port = input.required<ChartLabPort>();
  readonly state = inject(ChartLabState);
  readonly client = inject(ChartLabClient);
  private readonly commands = inject(LabCommandsService);

  readonly al2 = AL2_TEXT;
  readonly devData = DEVELOPMENT_DATA;
  readonly unknownText = UNKNOWN_OUTCOME_TEXT;
  readonly String = String;

  readonly selection = this.state.selection;
  readonly subjects = computed(() =>
    subjectChoices(this.selection(), this.port().isolatedStrategyIds()),
  );
  private readonly chosenSubject = signal<number | null>(null);
  readonly subject = computed(() => {
    const list = this.subjects();
    const c = this.chosenSubject();
    return c !== null && list.includes(c) ? c : (list[0] ?? null);
  });

  readonly pickedQuestion = signal<number | null>(null);
  readonly questionId = computed(() => this.state.questionId() ?? this.pickedQuestion());
  readonly mandateId = signal<number | null>(null);
  readonly designId = signal<number | null>(null);
  readonly mandate = computed(
    () => this.client.mandates().data?.find((m) => m.id === this.mandateId()) ?? null,
  );
  readonly designsView = computed(() => {
    const q = this.questionId();
    return designsOfQuestion(this.client.designs().data ?? [], q ?? -1);
  });
  readonly moreDesigns = computed(() => {
    const total = this.client.designsTotal();
    return total !== null && total > (this.client.designs().data?.length ?? 0);
  });

  readonly explain = signal<ExplainPhase>({ kind: 'idle' });
  readonly explainConfirm = signal(false);
  private attempt: ExplainAttempt | null = null;
  readonly unknown = computed(() => {
    const e = this.explain();
    return e.kind === 'unknown' ? e : null;
  });
  readonly rereadBusy = computed(() => this.unknown()?.rereading ?? false);

  readonly open = signal<OpenPhase>({ kind: 'idle' });
  readonly openConfirm = signal(false);

  readonly cancelOpen = signal(false);
  readonly cancelReason = signal('');
  readonly cancelBusy = signal(false);
  readonly cancelResult = signal<{ ok: boolean; text: string } | null>(null);
  readonly cancelProblem = computed(() => cancelReasonProblem(this.cancelReason()));

  readonly openReady = computed(
    () =>
      !!this.selection() &&
      this.questionId() !== null &&
      this.mandateId() !== null &&
      this.designId() !== null &&
      this.subject() !== null,
  );

  constructor() {
    // Reads start only once the person opens the Laboratory tab.
    effect(() => {
      if (this.state.tab() === 'lab') untracked(() => this.client.activate());
    });
    effect(() => {
      const s = this.selection();
      if (!this.client.active()) return;
      untracked(() =>
        this.client.loadFreshness(
          s ? { symbol: s.symbol, timeframe: s.timeframe, fromMs: s.fromMs, toMs: s.toMs } : null,
        ),
      );
    });
    effect(() => {
      const q = this.questionId();
      if (!this.client.active()) return;
      untracked(() => {
        this.designId.set(null);
        this.client.followQuestion(q);
        if (q !== null && this.client.has('intel.read')) this.client.loadDesigns(q);
      });
    });
    effect(() => {
      const id = this.state.investigationId();
      if (!this.client.active()) return;
      untracked(() => {
        this.cancelResult.set(null);
        this.client.followInvestigation(id);
      });
    });
    // An attribution push while the outcome is unknown: read the attribution it names and keep it when it is ours.
    effect(() => {
      const pushes = this.client.attributionPushes();
      const id = pushes[pushes.length - 1];
      if (id === undefined) return;
      untracked(() => {
        const e = this.explain();
        if (e.kind === 'unknown') this.checkPushed(id);
        else if (e.kind === 'running' && e.id === id) this.pollOnce(id);
      });
    });
    inject(DestroyRef).onDestroy(() => this.stopPoll());
  }

  // ── view helpers ──

  windowOf(s: ChartSelection): string {
    return windowText(s);
  }
  headline = freshnessHeadline;
  rows = freshnessRows;
  status(s: string): string {
    return statusState(s).label;
  }
  outcome(r: LabInvestigationSummary): string {
    return outcomeState(r.outcome, r.outcomeRaw, r.status).label;
  }
  budget = budgetText;
  /** U42: a withheld prior is worded, never linked (the engine sends a null id and a neutral summary). */
  prior(r: LabInvestigationSummary & { priorWithheld?: boolean }): string {
    return r.priorWithheld ? WITHHELD_PRIOR : priorText(r.closestPrior);
  }
  budgetOf(m: ResearchMandate): string {
    return budgetRows(m)
      .filter((r) => r.key === 'trials' || r.key === 'computeSeconds')
      .map((r) => `${r.label}: ${r.text}`)
      .join(' · ');
  }

  notReady(c: ClientCapability): string | null {
    return c.kind === 'ready' ? null : capabilityText(c);
  }

  failureText(f: Failure | null): string {
    if (!f) return 'Unreadable.';
    if (f.kind === 'not-on-engine') return capabilityText({ kind: 'not-on-engine' });
    if (f.kind === 'switched-off') return `Switched off: ${f.text}`;
    return f.text;
  }

  cancelBlock(status: string): string | null {
    if (status !== 'Queued' && status !== 'Running')
      return `It is ${status.toLowerCase()}: nothing left to stop.`;
    if (!this.client.has('lab.investigate')) return 'Cancelling needs lab.investigate.';
    return null;
  }

  // ── pickers ──

  private num(e: Event): number | null {
    const v = Number((e.target as HTMLSelectElement).value);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  pickSubject(e: Event): void {
    this.chosenSubject.set(this.num(e));
  }
  pickQuestion(e: Event): void {
    this.pickedQuestion.set(this.num(e));
  }
  pickMandate(e: Event): void {
    this.mandateId.set(this.num(e));
  }
  pickDesign(e: Event): void {
    this.designId.set(this.num(e));
  }
  /** A design recorded from the chart: a Frozen one is re-listed and chosen; any other status cannot open. */
  onDesignRecorded(d: RecordedDesign): void {
    const q = this.questionId();
    if (q !== null) this.client.loadDesigns(q);
    if (d.status === 'Frozen') this.designId.set(d.id);
  }
  searchQuestions(e: Event): void {
    this.client.loadQuestions((e.target as HTMLInputElement).value ?? '');
  }

  // ── explain ──

  readonly explainMessage = computed(() => {
    const s = this.selection();
    const id = this.subject();
    if (!s || id === null) return '';
    const inv = this.state.investigationId();
    return (
      `Explain strategy #${id} on ${s.symbol} ${s.timeframe}, ${windowText(s)}. ` +
      `The laboratory replays 2ⁿ recorded coalitions (one per subset of the n interventions in its intervention set, n set by the engine); ` +
      `each replay is recorded as a trial in this strategy's trial family on ${s.symbol} ${s.timeframe}` +
      (inv !== null
        ? `, charged to investigation #${inv}'s mandate. `
        : ', under no investigation. ') +
      `The window is ${DEVELOPMENT_DATA}: you have seen it on the chart. This window can never be a confirmation window, nor a holdout. ` +
      `It runs inside the request and may take a while; it is never retried automatically. ` +
      `Its request key is built from this request, so sending the same request again re-finds it instead of running it twice.`
    );
  });

  readonly explainText = computed(() => {
    const e = this.explain();
    return e.kind === 'done' ||
      e.kind === 'failed' ||
      e.kind === 'running' ||
      e.kind === 'try-again'
      ? e.text
      : '';
  });

  runExplain(): void {
    this.explainConfirm.set(false);
    const s = this.selection();
    const id = this.subject();
    if (!s || id === null || this.explain().kind === 'busy' || this.explain().kind === 'running')
      return;
    const investigationId = this.state.investigationId();
    this.attempt = {
      sel: s,
      strategyId: id,
      investigationId,
      before: [...(this.client.investigation().data?.attributionIds ?? [])],
      body: attributeBody(s, id, investigationId),
    };
    this.send(this.attempt.body);
  }

  /** A MANUAL re-send of the identical body and request key ("Try again" after `attribution-busy`, "Resume" after a timeout). */
  resend(): void {
    const at = this.attempt;
    const k = this.explain().kind;
    if (!at || k === 'busy' || k === 'running') return;
    this.send(at.body);
  }

  private send(body: AttributeLabCommand): void {
    this.stopPoll();
    this.explain.set({ kind: 'busy' });
    this.commands.attribute(body).subscribe({
      next: (r) => this.explained(r),
      error: (e) => this.explainFailed(thrownFailure(e, 'The attribution failed.', true)),
    });
  }

  private explained(r: ResponseData<LabAttributionAnswer>): void {
    if (isAttributionBusy(r)) {
      this.explain.set({
        kind: 'try-again',
        text: `${(r.message ?? '').trim()} — nothing ran. Try again when the other request has stored it (same request key).`,
      });
      return;
    }
    if (!r || r.status === false || !r.data) {
      this.explainFailed(envelopeFailure(r, 'The engine refused the attribution.'));
      return;
    }
    this.settle(r.data, r.data.existing);
  }

  /** The attribution as recorded: Running (another request runs it: poll), Completed, Refused or Failed. */
  private settle(a: LabAttribution, existing: boolean): void {
    const already = existing ? 'Already recorded: ' : '';
    if (!attributionTerminal(a.status)) {
      this.explain.set({
        kind: 'running',
        id: a.attributionId,
        text: `${already}attribution #${a.attributionId} is still running under another request with the same key; read again every ${ATTRIBUTION_POLL_MS / 1000} s.`,
      });
      this.startPoll(a.attributionId);
      return;
    }
    this.stopPoll();
    this.state.attributionId.set(a.attributionId);
    if (a.status === 'Refused' || (a.refusal && a.status !== 'Failed')) {
      const why = a.refusal
        ? `${a.refusal.code ? a.refusal.code + ': ' : ''}${a.refusal.reason}`
        : 'no reason sent';
      this.explain.set({
        kind: 'failed',
        text: `${already}attribution #${a.attributionId} was refused: ${why}`,
      });
      return;
    }
    if (a.status === 'Failed') {
      const why = a.refusal
        ? `: ${a.refusal.code ? a.refusal.code + ': ' : ''}${a.refusal.reason}`
        : '';
      this.explain.set({
        kind: 'failed',
        text: `${already}attribution #${a.attributionId} failed after recording trials${why}`,
      });
      return;
    }
    this.explain.set({
      kind: 'done',
      text: existing
        ? `Already recorded: attribution #${a.attributionId} (this same request was made before; nothing new ran). Showing it in Results.`
        : `Attribution #${a.attributionId} recorded (${DEVELOPMENT_DATA}). Showing it in Results.`,
    });
    this.state.tab.set('results');
  }

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private startPoll(id: number): void {
    this.stopPoll();
    this.pollTimer = setInterval(() => this.pollOnce(id), ATTRIBUTION_POLL_MS);
  }

  private stopPoll(): void {
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** `GET alpha-lab/attributions/{id}` while it runs elsewhere; a terminal status settles it. */
  private pollOnce(id: number): void {
    this.client.attribution(id).subscribe({
      next: (r) => {
        const e = this.explain();
        const a = r?.status !== false ? r?.data : null;
        if (!a || e.kind !== 'running' || e.id !== id || !attributionTerminal(a.status)) return;
        this.settle(a, true);
      },
      error: () => undefined,
    });
  }

  private explainFailed(f: Failure): void {
    if (f.kind === 'unknown-outcome') {
      this.explain.set({ kind: 'unknown', text: f.text, note: null, found: [], rereading: false });
      this.reread();
      return;
    }
    this.explain.set({ kind: 'failed', text: this.failureText(f) });
  }

  showAttribution(id: number): void {
    this.state.attributionId.set(id);
    this.state.tab.set('results');
  }

  private setUnknown(patch: Partial<Extract<ExplainPhase, { kind: 'unknown' }>>): void {
    const u = this.unknown();
    if (u) this.explain.set({ ...u, ...patch });
  }

  private matches(a: LabAttribution, at: ExplainAttempt): boolean {
    const ms = (v: string | null) => (v ? Date.parse(v) : NaN);
    return (
      (a.strategyId === null || a.strategyId === at.strategyId) &&
      ms(a.windowFromUtc) === at.sel.fromMs &&
      ms(a.windowToUtc) === at.sel.toMs
    );
  }

  /** The re-read after an outcome-unknown attribution: the E11 list when served, else the investigation's ids. Never a re-post. */
  reread(): void {
    const at = this.attempt;
    if (!at || !this.unknown()) return;
    this.setUnknown({ rereading: true, note: null });
    this.client
      .attributionsFor({
        investigationId: at.investigationId,
        subjectKind: 'Strategy',
        subjectId: at.strategyId,
      })
      .subscribe({
        next: (r) => {
          if (!r || r.status === false) return this.rereadInvestigation(at);
          const found = (r.data?.data ?? [])
            .map((w) => this.client.mapAttribution(w))
            .filter((a) => this.matches(a, at))
            .map((a) => a.attributionId);
          this.setUnknown({
            rereading: false,
            found,
            note: found.length
              ? null
              : 'No attribution of this strategy on this window is recorded yet. It may still be running: re-read later.',
          });
        },
        error: (e) => {
          const f = thrownFailure(e, 'The re-read failed.');
          if (f.kind === 'not-on-engine') this.rereadInvestigation(at);
          else this.setUnknown({ rereading: false, note: this.failureText(f) });
        },
      });
  }

  private rereadInvestigation(at: ExplainAttempt): void {
    if (at.investigationId === null) {
      this.setUnknown({
        rereading: false,
        note: 'This engine has no attribution list yet (E11) and no investigation was chosen, so it cannot be re-read here: look in the laboratory before explaining again.',
      });
      return;
    }
    const inv = at.investigationId;
    this.client.readInvestigationOnce(inv).subscribe({
      next: (r) => {
        if (!r || r.status === false || !r.data) {
          this.setUnknown({
            rereading: false,
            note: this.failureText(envelopeFailure(r, 'The investigation could not be read.')),
          });
          return;
        }
        const found = r.data.attributionIds.filter((id) => !at.before.includes(id));
        this.setUnknown({
          rereading: false,
          found,
          note: found.length
            ? null
            : `No new attribution under investigation #${inv} yet. It may still be running: re-read later.`,
        });
      },
      error: (e) =>
        this.setUnknown({
          rereading: false,
          note: this.failureText(thrownFailure(e, 'The investigation could not be read.')),
        }),
    });
  }

  private checkPushed(id: number): void {
    const at = this.attempt;
    if (!at) return;
    this.client.attribution(id).subscribe({
      next: (r) => {
        const a = r?.status !== false ? r?.data : null;
        const u = this.unknown();
        if (!a || !u || !this.matches(a, at) || u.found.includes(id)) return;
        this.setUnknown({ found: [...u.found, id], note: null });
      },
      error: () => undefined,
    });
  }

  // ── open ──

  readonly openMessage = computed(() => {
    const s = this.selection();
    const q = this.questionId();
    const m = this.mandate();
    const d = this.designId();
    const id = this.subject();
    if (!s || q === null || !m || d === null || id === null) return '';
    return (
      `Open a failure-attribution investigation of strategy #${id} for question #${q}, with design record #${d}, ` +
      `on ${s.symbol} ${s.timeframe}, ${windowText(s)} (${DEVELOPMENT_DATA}: never a confirmation or holdout window). ` +
      `Every trial it runs is charged to mandate #${m.id} “${m.title}” (${this.budgetOf(m)}) and recorded in this strategy's trial family. ` +
      `A duplicate question is refused by the engine and never runs.`
    );
  });

  runOpen(): void {
    this.openConfirm.set(false);
    const s = this.selection();
    const q = this.questionId();
    const m = this.mandateId();
    const d = this.designId();
    const id = this.subject();
    if (!s || q === null || m === null || d === null || id === null || this.open().kind === 'busy')
      return;
    this.open.set({ kind: 'busy' });
    this.commands
      .openInvestigation(
        openBody(s, { questionId: q, mandateId: m, designRecordId: d, strategyId: id }),
      )
      .subscribe({
        next: (r) => this.opened(r),
        error: (e) =>
          this.open.set({
            kind: 'answered',
            tone: 'bad',
            text: this.failureText(thrownFailure(e, 'The investigation was not opened.')),
          }),
      });
  }

  private opened(r: ResponseData<LabOpenResult>): void {
    const res = r?.data ?? null;
    if (res && res.status === 'Refused') {
      this.open.set({
        kind: 'answered',
        tone: 'warn',
        text: `Refused as a duplicate: ${res.reason ?? r.message ?? 'the precheck refused the question'}. Investigation #${res.investigationId} is stored Refused and never runs.`,
      });
      this.client.loadInvestigations();
      return;
    }
    if (!r || r.status === false || !res) {
      this.open.set({
        kind: 'answered',
        tone: 'bad',
        text: this.failureText(envelopeFailure(r, 'The investigation was not opened.')),
      });
      return;
    }
    this.open.set({
      kind: 'answered',
      tone: 'ok',
      text: res.existing
        ? `Already open: investigation #${res.investigationId} was opened by this same request before; nothing new was opened.`
        : `Queued: investigation #${res.investigationId} waits for a laboratory slot.`,
    });
    this.state.investigationId.set(res.investigationId);
    this.client.loadInvestigations();
  }

  readonly openText = computed(() => {
    const o = this.open();
    return o.kind === 'answered' ? o.text : '';
  });
  readonly openTone = computed(() => {
    const o = this.open();
    return o.kind === 'answered' ? o.tone : '';
  });

  // ── cancel ──

  readonly cancelMessage = computed(() => {
    const inv = this.client.investigation().data;
    return inv
      ? `Cancel investigation #${inv.investigationId}: no new evaluation starts under it. Trials already recorded stay recorded.`
      : '';
  });

  startCancel(): void {
    this.cancelReason.set('');
    this.cancelResult.set(null);
    this.cancelOpen.set(true);
  }

  runCancel(): void {
    const inv = this.client.investigation().data;
    if (!inv || this.cancelProblem() || this.cancelBusy()) return;
    this.cancelBusy.set(true);
    this.client.cancel(inv.investigationId, this.cancelReason(), inv.version).subscribe({
      next: (r) => {
        this.cancelBusy.set(false);
        this.cancelOpen.set(false);
        const o = writeOutcome(r);
        this.cancelResult.set(
          o.kind === 'done'
            ? { ok: true, text: `Investigation #${inv.investigationId} cancelled.` }
            : { ok: false, text: o.text },
        );
        this.client.loadInvestigation(inv.investigationId, false);
        this.client.loadInvestigations();
      },
      error: (e) => {
        this.cancelBusy.set(false);
        this.cancelOpen.set(false);
        this.cancelResult.set({
          ok: false,
          text: this.failureText(thrownFailure(e, 'The cancel failed.')),
        });
      },
    });
  }
}
