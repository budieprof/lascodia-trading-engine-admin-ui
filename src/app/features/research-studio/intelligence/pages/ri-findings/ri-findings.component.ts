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
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { evidenceLabel, evidenceTone, linkTarget } from '../../model/ri-logic';
import { SEALED_BADGE, visibleToViewer } from '../../model/ri-judgment';
import { orderHits } from '../../model/ri-memory';
import { RiQuestionFormComponent } from '../../components/ri-question-form/ri-question-form.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiMemoryApiService } from '../../services/ri-api.service';
import {
  EVIDENCE_STATES,
  QUESTION_STATUSES,
  type ResearchFindingSummary,
  type ResearchQuestionSummary,
  type ResearchSearchResult,
  type ResearchTrigger,
} from '../../types/ri.types';

const PAGE = 20;

/**
 * Research memory (engine wave A2): search by identity key or text (contradictions always shown, never merged), the
 * findings with their rule-assigned evidence state and verified vs suppressed number counts, the questions, and an
 * OPTIONAL "ask a question" (intel.review) the research loop may pick up — it never waits for one. `?q=` / `?search=`
 * deep-link a search (entry points from studies, backtests and strategies).
 */
@Component({
  selector: 'app-ri-findings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    RiQuestionFormComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-findings-notice"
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

    <section class="panel" aria-labelledby="ri-findings-search-h">
      <h2 id="ri-findings-search-h">Search the research memory</h2>
      <p class="muted small">
        Identity keys match exactly (<code>study:7</code>, <code>T19</code>, <code>EURUSD/H1</code>,
        <code>backtest:123</code>, <code>family:direction:intraday</code>); other words search the
        text. Contradicting records are always shown.
      </p>
      <form class="filters" (submit)="$event.preventDefault(); search()">
        <label>
          Search
          <input
            class="input"
            type="search"
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
            name="q"
            data-testid="ri-findings-q"
          />
        </label>
        <button
          type="submit"
          class="btn"
          [disabled]="!query().trim()"
          data-testid="ri-findings-search"
        >
          Search
        </button>
      </form>
      <app-rs-panel-state
        [state]="searchState()"
        emptyText="Nothing in memory matches."
        (retry)="search()"
      />
      @if (searchState().data; as r) {
        <div data-testid="ri-findings-results">
          <p class="small">
            Identity keys read:
            @for (k of r.identityKeys; track k) {
              <code class="pill">{{ k }}</code>
            } @empty {
              <span class="muted">none (text search only)</span>
            }
          </p>
          @if (r.note) {
            <p class="muted small" data-testid="ri-findings-note">{{ r.note }}</p>
          }
          @if (!hits().length) {
            <p class="muted" role="status">No records match.</p>
          } @else {
            <ul class="plain">
              @for (h of hits(); track h.kind + h.id) {
                <li
                  [class.untrusted]="h.match === 'contradicts'"
                  [attr.data-testid]="'ri-findings-hit-' + h.kind + '-' + h.id"
                >
                  @if (h.match === 'contradicts') {
                    <span class="untrusted__label">Contradicts — always shown, never merged</span>
                  }
                  <span
                    class="pill"
                    [class]="'pill ' + (h.match === 'contradicts' ? 'tone-bad' : 'tone-info')"
                    >{{ h.match }}</span
                  >
                  @if (target(h.kind, h.id).route; as route) {
                    <a [routerLink]="route">{{ h.kind }} #{{ h.id }}</a>
                  } @else {
                    <span>{{ h.kind }} #{{ h.id }}</span>
                  }
                  — {{ h.title }}
                  @if (h.sealed) {
                    <span
                      class="pill tone-warn"
                      [attr.title]="sealedBadge"
                      data-testid="ri-sealed-badge"
                      >Sealed</span
                    >
                  }
                  @if (h.evidenceState) {
                    <span [class]="'tone-' + evidenceTone(h.evidenceState)"
                      >({{ evidenceLabel(h.evidenceState) }})</span
                    >
                  }
                  @if (h.via) {
                    <span class="muted small">via {{ h.via }}</span>
                  }
                  @if (h.matchedKeys.length) {
                    <span class="muted small">matched {{ h.matchedKeys.join(', ') }}</span>
                  }
                </li>
              }
            </ul>
          }
        </div>
      }
    </section>

    <section class="panel" aria-labelledby="ri-findings-list-h">
      <div class="panel__head">
        <h2 id="ri-findings-list-h">Findings</h2>
        <app-refresh-button [refreshing]="findingsLoading()" (refresh)="loadFindings()" />
      </div>
      <p class="muted small">
        Evidence states are assigned by rules from verified numbers and the pre-registered decision
        rule, never by the LLM. Suppressed numbers are unverified and excluded from recommendations.
      </p>
      <div class="filters">
        <label>
          Evidence state
          <select
            [ngModel]="evidenceState()"
            (ngModelChange)="evidenceState.set($event); findingsPage.set(1); loadFindings()"
            data-testid="ri-findings-state"
          >
            <option value="">Any</option>
            @for (s of evidenceStates; track s) {
              <option [value]="s">{{ evidenceLabel(s) }}</option>
            }
          </select>
        </label>
        <label>
          Dependencies
          <select
            [ngModel]="flagged()"
            (ngModelChange)="flagged.set($event); findingsPage.set(1); loadFindings()"
            data-testid="ri-findings-flagged"
          >
            <option value="">Any</option>
            <option value="true">Flagged</option>
            <option value="false">Clear</option>
          </select>
        </label>
        <label class="row small">
          <input
            type="checkbox"
            [ngModel]="currentOnly()"
            (ngModelChange)="currentOnly.set($event); findingsPage.set(1); loadFindings()"
            data-testid="ri-findings-current"
          />
          Current versions only
        </label>
      </div>
      <app-rs-panel-state
        [state]="findingsState()"
        emptyText="No findings match."
        (retry)="loadFindings()"
      />
      @if (findingsState().data; as p) {
        @if (p.data.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-findings-table">
              <caption class="sr-only">
                Findings
              </caption>
              <thead>
                <tr>
                  <th scope="col">Finding</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Numbers</th>
                  <th scope="col">Dependencies</th>
                  <th scope="col">Recorded</th>
                </tr>
              </thead>
              <tbody>
                @for (f of findingRows(); track f.id) {
                  <tr [attr.data-testid]="'ri-findings-row-' + f.id">
                    <th scope="row" class="clip">
                      <a [routerLink]="['/research-studio/intelligence/findings', f.id]"
                        >#{{ f.id }}</a
                      >
                      <span class="muted small"
                        >v{{ f.version }}{{ f.isCurrent ? '' : ' (old)' }}</span
                      >
                      @if (f.sealedForEvaluation) {
                        <span
                          class="pill tone-warn"
                          [attr.title]="sealedBadge"
                          data-testid="ri-sealed-badge"
                          >Sealed</span
                        >
                      }
                      <div>{{ f.statement }}</div>
                    </th>
                    <td [class]="'tone-' + evidenceTone(f.evidenceState)">
                      {{ evidenceLabel(f.evidenceState) }}
                    </td>
                    <td class="small">
                      <span class="tone-ok">{{ f.verifiedNumbers }} verified</span>
                      @if (f.suppressedNumbers) {
                        · <span class="tone-warn">{{ f.suppressedNumbers }} suppressed</span>
                      }
                    </td>
                    <td [class]="f.dependencyStatus === 'Flagged' ? 'tone-bad' : 'tone-ok'">
                      {{ f.dependencyStatus }}
                    </td>
                    <td class="small">{{ f.createdAtUtc | date: 'd MMM y, HH:mm' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="findingsPage() <= 1"
              (click)="findingsPage.set(findingsPage() - 1); loadFindings()"
            >
              Previous
            </button>
            <span class="small"
              >Page {{ findingsPage() }} of {{ pages(p) }} ·
              {{ p.pager.totalItemCount }} findings</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="findingsPage() >= pages(p)"
              data-testid="ri-findings-next"
              (click)="findingsPage.set(findingsPage() + 1); loadFindings()"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-findings-q-h">
      <div class="panel__head">
        <h2 id="ri-findings-q-h">Questions</h2>
        <app-refresh-button [refreshing]="questionsLoading()" (refresh)="loadQuestions()" />
      </div>
      <form
        class="filters"
        (submit)="$event.preventDefault(); questionsPage.set(1); loadQuestions()"
      >
        <label>
          Status
          <select
            [ngModel]="questionStatus()"
            (ngModelChange)="questionStatus.set($event); questionsPage.set(1); loadQuestions()"
            name="qs"
            data-testid="ri-findings-qstatus"
          >
            <option value="">Any</option>
            @for (s of questionStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          Title contains
          <input
            class="input"
            [ngModel]="questionSearch()"
            (ngModelChange)="questionSearch.set($event)"
            name="qsearch"
            data-testid="ri-findings-qsearch"
          />
        </label>
        <button type="submit" class="btn btn-sm">Filter</button>
      </form>
      <app-rs-panel-state
        [state]="questionsState()"
        emptyText="No questions match."
        (retry)="loadQuestions()"
      />
      @if (questionsState().data; as p) {
        @if (p.data.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-findings-questions">
              <caption class="sr-only">
                Questions
              </caption>
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Status</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Findings</th>
                </tr>
              </thead>
              <tbody>
                @for (x of questionRows(); track x.id) {
                  <tr [attr.data-testid]="'ri-findings-qrow-' + x.id">
                    <th scope="row" class="clip">
                      <a [routerLink]="['/research-studio/intelligence/questions', x.id]"
                        >#{{ x.id }}</a
                      >
                      {{ x.title }}
                      @if (x.sealedForEvaluation) {
                        <span
                          class="pill tone-warn"
                          [attr.title]="sealedBadge"
                          data-testid="ri-sealed-badge"
                          >Sealed</span
                        >
                      }
                    </th>
                    <td>{{ x.status }}</td>
                    <td>{{ x.decisionOwner }}</td>
                    <td>{{ x.priority }}</td>
                    <td>{{ x.findingCount }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="questionsPage() <= 1"
              (click)="questionsPage.set(questionsPage() - 1); loadQuestions()"
            >
              Previous
            </button>
            <span class="small">Page {{ questionsPage() }} of {{ pages(p) }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="questionsPage() >= pages(p)"
              (click)="questionsPage.set(questionsPage() + 1); loadQuestions()"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-findings-ask-h">
      <h2 id="ri-findings-ask-h">Ask a question (optional)</h2>
      <p class="muted small">
        Research never waits for this: the loop frames its own questions. A question asked here
        becomes a trigger the Director ranks like any other.
      </p>
      @if (canReview()) {
        <div class="col">
          <label class="col">
            Question ({{ askQuestion().trim().length }}/2000)
            <textarea
              rows="2"
              maxlength="2000"
              [ngModel]="askQuestion()"
              (ngModelChange)="askQuestion.set($event)"
              data-testid="ri-findings-ask-q"
            ></textarea>
          </label>
          <label class="col">
            Context (optional, {{ askContext().length }}/4000)
            <textarea
              rows="2"
              maxlength="4000"
              [ngModel]="askContext()"
              (ngModelChange)="askContext.set($event)"
              data-testid="ri-findings-ask-context"
            ></textarea>
          </label>
          <label class="col">
            Programme id (optional)
            <input
              class="input"
              type="number"
              min="1"
              step="1"
              [ngModel]="askProgramme()"
              (ngModelChange)="askProgramme.set($event)"
              data-testid="ri-findings-ask-programme"
            />
          </label>
          <div class="row">
            <button
              type="button"
              class="btn"
              [disabled]="!askValid()"
              data-testid="ri-findings-ask"
              (click)="askOpen.set(true)"
            >
              Ask…
            </button>
          </div>
        </div>
        @if (asked(); as t) {
          <p class="notice notice--ok" role="status" data-testid="ri-findings-asked">
            <span>
              Trigger #{{ t.id }} ({{ t.kind }}, {{ t.status }}): {{ t.summary }}
              @if (t.investigationId) {
                —
                <a
                  [routerLink]="['/research-studio/intelligence/investigations', t.investigationId]"
                  >investigation #{{ t.investigationId }}</a
                >
              }
            </span>
          </p>
        }
      } @else {
        <p class="muted small">Asking needs <code>intel.review</code>.</p>
      }
    </section>

    <section class="panel" aria-labelledby="ri-findings-new-h">
      <h2 id="ri-findings-new-h">Record a question (optional)</h2>
      <p class="muted small">
        A question with the decision it serves and, optionally, a decision rule declared before any
        result. The loop frames its own questions; this is never required.
      </p>
      <app-ri-question-form (created)="loadQuestions(true)" />
    </section>

    <app-confirm-dialog
      [open]="askOpen()"
      title="Ask the research system"
      [message]="
        '“' +
        askQuestion().trim() +
        '” is recorded as a trigger; the Director decides whether and when to investigate it.'
      "
      confirmLabel="Ask"
      [loading]="askBusy()"
      (confirm)="ask()"
      (cancelled)="askOpen.set(false)"
    />
  `,
})
export class RiFindingsPageComponent implements OnInit {
  private readonly memory = inject(RiMemoryApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceStates = EVIDENCE_STATES;
  readonly questionStatuses = QUESTION_STATUSES;
  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;

  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  // Search
  readonly query = signal('');
  readonly searchState = signal<PanelState<ResearchSearchResult>>(IDLE);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly sealedBadge = SEALED_BADGE;
  /** Defence in depth (FR-26): sealed records render only for intel.admin (the engine already removed them otherwise). */
  readonly hits = computed(() =>
    orderHits(
      visibleToViewer(this.searchState().data?.hits ?? [], this.isAdmin(), (h) => !!h.sealed),
    ),
  );

  // Findings
  readonly evidenceState = signal('');
  readonly flagged = signal('');
  readonly currentOnly = signal(true);
  readonly findingsPage = signal(1);
  readonly findingsState = signal<PanelState<PagedData<ResearchFindingSummary>>>(IDLE);
  readonly findingsLoading = signal(false);
  readonly findingRows = computed(() =>
    visibleToViewer(
      this.findingsState().data?.data ?? [],
      this.isAdmin(),
      (f) => !!f.sealedForEvaluation,
    ),
  );

  // Questions
  readonly questionStatus = signal('');
  readonly questionSearch = signal('');
  readonly questionsPage = signal(1);
  readonly questionsState = signal<PanelState<PagedData<ResearchQuestionSummary>>>(IDLE);
  readonly questionsLoading = signal(false);
  readonly questionRows = computed(() =>
    visibleToViewer(
      this.questionsState().data?.data ?? [],
      this.isAdmin(),
      (q) => !!q.sealedForEvaluation,
    ),
  );

  // Ask
  readonly askQuestion = signal('');
  readonly askContext = signal('');
  readonly askProgramme = signal<number | null>(null);
  readonly askOpen = signal(false);
  readonly askBusy = signal(false);
  readonly asked = signal<ResearchTrigger | null>(null);
  readonly askValid = computed(() => {
    const q = this.askQuestion().trim();
    return q.length > 0 && q.length <= 2000 && this.askContext().length <= 4000;
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const initial = qp.get('q') ?? qp.get('search');
    if (initial) {
      this.query.set(initial);
      this.search();
    }
    this.loadFindings();
    this.loadQuestions();
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => {
        this.loadFindings(true);
        this.loadQuestions(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  target(kind: string, id: number) {
    return linkTarget(kind, id);
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  search(): void {
    const q = this.query().trim();
    if (!q) return;
    this.searchState.set(LOADING);
    this.memory.search(q, 50).subscribe({
      next: (r) => this.searchState.set(envelopeState(r, 'The search was refused.', () => false)),
      error: (e: unknown) => {
        this.searchState.set(failureState(e, 'The search failed.'));
      },
    });
  }

  loadFindings(quiet = false): void {
    this.findingsLoading.set(true);
    if (!quiet || !this.findingsState().data) this.findingsState.set(LOADING);
    const flagged = this.flagged() === '' ? null : this.flagged() === 'true';
    this.memory
      .findings({
        evidenceState: this.evidenceState() || null,
        currentOnly: this.currentOnly(),
        flagged,
        currentPage: this.findingsPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.findingsLoading.set(false);
          const s = envelopeState(r, 'The findings could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.findingsState().data) return;
          this.findingsState.set(s);
        },
        error: (e: unknown) => {
          this.findingsLoading.set(false);
          if (quiet && this.findingsState().data) return;
          this.findingsState.set(failureState(e, 'The findings could not be read.'));
        },
      });
  }

  loadQuestions(quiet = false): void {
    this.questionsLoading.set(true);
    if (!quiet || !this.questionsState().data) this.questionsState.set(LOADING);
    this.memory
      .questions({
        status: this.questionStatus() || null,
        search: this.questionSearch().trim() || null,
        currentPage: this.questionsPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.questionsLoading.set(false);
          const s = envelopeState(r, 'The questions could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.questionsState().data) return;
          this.questionsState.set(s);
        },
        error: (e: unknown) => {
          this.questionsLoading.set(false);
          if (quiet && this.questionsState().data) return;
          this.questionsState.set(failureState(e, 'The questions could not be read.'));
        },
      });
  }

  ask(): void {
    if (!this.askValid()) return;
    this.askBusy.set(true);
    const programmeId = Number(this.askProgramme());
    this.agents
      .ask({
        question: this.askQuestion().trim(),
        context: this.askContext().trim() || null,
        programmeId: Number.isInteger(programmeId) && programmeId > 0 ? programmeId : null,
      })
      .subscribe({
        next: (r) => {
          this.askBusy.set(false);
          this.askOpen.set(false);
          if (r.responseCode === AuthResponseCode.ApprovalPending) {
            this.notice.set({
              tone: 'warn',
              text: r.message ?? 'Sent for a second approver; nothing changed yet.',
            });
            return;
          }
          if (!r.status) {
            this.notice.set({ tone: 'bad', text: r.message ?? 'The question was refused.' });
            return;
          }
          this.asked.set(r.data);
          this.askQuestion.set('');
          this.askContext.set('');
        },
        error: (e: unknown) => {
          this.askBusy.set(false);
          this.askOpen.set(false);
          this.notice.set({
            tone: 'bad',
            text: writeFailure(e, 'The question was refused.').message,
          });
        },
      });
  }
}
