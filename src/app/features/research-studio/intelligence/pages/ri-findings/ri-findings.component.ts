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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { RiIdentityKeysComponent } from '../../components/ri-identity-keys/ri-identity-keys.component';
import { RiQuestionFormComponent } from '../../components/ri-question-form/ri-question-form.component';
import { evidenceLabel } from '../../model/ri-logic';
import { SEALED_BADGE, visibleToViewer } from '../../model/ri-judgment';
import { INTEL, riRef, riRoute } from '../../model/ri-links';
import { orderHits } from '../../model/ri-memory';
import { riOptions, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { matchState, numbersText, priorityText } from '../../model/ri-view-memory';
import {
  countOf,
  type FindingTotals,
  type QuestionTotals,
  type RiPage,
} from '../../types/ri-totals.types';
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

type Drawer = 'ask' | 'record' | null;

/**
 * Research memory (engine wave A2): search by identity key or text (contradictions always shown, never merged), the
 * findings with their rule-assigned evidence state and verified vs suppressed number counts, the questions, and two
 * OPTIONAL writes in a side drawer — "ask a question" and "record a question" (intel.review) — the research loop may pick
 * up; it never waits for one. Filters, pages and the search live in the URL (`?q=` / `?search=` deep-link a search —
 * entry points from studies, backtests and strategies).
 */
@Component({
  selector: 'app-ri-findings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RiIdentityKeysComponent,
    RiPagerComponent,
    RiQuestionFormComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .idle {
        margin: 6px 0 0;
        padding: 10px 12px;
        border: 1px dashed var(--rk-hairline-strong);
        border-radius: 8px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .idle strong {
        color: var(--text-primary);
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 12px;
        margin: 0;
      }
      .bar label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
        min-width: 0;
      }
      .bar label.check {
        flex-direction: row;
        align-items: center;
        gap: 6px;
        text-transform: none;
        letter-spacing: 0;
        font-size: 12.5px;
        color: var(--text-primary);
      }
      .bar select,
      .bar input:not([type='checkbox']) {
        min-width: 0;
        max-width: 100%;
      }
      .bar .q {
        width: min(100%, 22rem);
      }
      .keys {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0 0 6px;
        font-size: 12.5px;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .caption {
        margin: 0 0 8px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      tr.contra {
        background: color-mix(in srgb, var(--rk-tone-bad) var(--rk-tint, 11%), transparent);
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      td.stmt,
      td.title {
        min-width: 240px;
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .writes {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .need {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .col label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 12.5px;
      }
      .col textarea,
      .col input {
        width: 100%;
        min-width: 0;
      }
      .dintro {
        margin: 0 0 10px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .rail-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .rail-list li {
        padding: 5px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .rail-list li:first-child {
        border-top: 0;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research memory"
      title="Findings and questions"
      [kpis]="kpis()"
      kpiLabel="Research memory at a glance"
      [asOf]="readAt()"
      source="findings/list · questions/list · search"
      testId="ri-findings-shell"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="anyLoading()" (refresh)="refreshAll()" />
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="!canReview()"
          data-testid="ri-findings-ask-open"
          (click)="drawer.set('ask')"
        >
          Ask a question…
        </button>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="!canReview()"
          data-testid="ri-findings-record-open"
          (click)="drawer.set('record')"
        >
          Record a question…
        </button>
      </ng-container>
      <div rkLede>
        <p class="lede">
          Evidence states are assigned by rules from verified numbers and the pre-registered
          decision rule, never by the LLM. The loop frames its own questions — asking or recording
          one is optional and nothing waits for it.
        </p>
        @if (!canReview()) {
          <p class="need" data-testid="ri-findings-need">
            Asking needs <code>intel.review</code> (granted by an organisation administrator in
            Roles). Reading memory needs only <code>intel.read</code>.
          </p>
        }
      </div>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-findings-notice"
          >
            <span>{{ n.tone === 'bad' ? '■' : n.tone === 'warn' ? '▲' : '●' }} {{ n.text }}</span>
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
        @if (asked(); as t) {
          <p class="notice notice--ok" role="status" data-testid="ri-findings-asked">
            <span>
              ● Trigger #{{ t.id }} ({{ words(t.kind) }}, {{ words(t.status) }}): {{ t.summary }}
              @if (t.investigationId) {
                —
                <a [routerLink]="investigationRoute(t.investigationId)"
                  >investigation #{{ t.investigationId }}</a
                >
              }
            </span>
          </p>
        }
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="refreshAll()" />
      </ng-container>

      <rk-split-view
        [open]="drawer() !== null"
        [title]="drawer() === 'ask' ? 'Ask a question (optional)' : 'Record a question (optional)'"
        eyebrow="Optional · intel.review"
        testId="ri-findings-drawer"
        (closed)="drawer.set(null)"
      >
        <rk-section
          title="Search the research memory"
          [count]="searchState().data ? hits().length : null"
          countNoun="matches"
          hint="Identity keys match exactly (study:7, T19, EURUSD/H1, backtest:123, family:direction:intraday); other words search the text. Contradicting records are always shown, first."
          [flush]="hits().length > 0"
          testId="ri-findings-search-section"
        >
          <form rkToolbar class="bar" (submit)="$event.preventDefault(); search()">
            <label>
              Search
              <input
                class="input q"
                type="search"
                [ngModel]="query()"
                (ngModelChange)="query.set($event)"
                name="q"
                data-testid="ri-findings-q"
              />
            </label>
            <button
              type="submit"
              class="btn btn-sm btn-primary"
              [disabled]="!query().trim()"
              data-testid="ri-findings-search"
            >
              Search
            </button>
          </form>
          @if (searchState().status === 'idle') {
            <p class="idle" data-testid="ri-findings-search-idle">
              ◌ <strong>Search by key or words.</strong> Try an identity key such as study:7 or a
              phrase from a finding.
            </p>
          } @else if (searchState().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" label="Searching the research memory…" />
          } @else {
            <rk-state
              [panel]="searchState()"
              emptyText="Nothing in memory matches."
              (retry)="search()"
            />
          }
          @if (searchState().data; as r) {
            <div data-testid="ri-findings-results">
              <p class="keys">
                <span class="k">Identity keys read</span>
                @if (r.identityKeys.length) {
                  <app-ri-identity-keys [keys]="r.identityKeys" />
                } @else {
                  <span class="muted">none (text search only)</span>
                }
              </p>
              <p class="caption">
                Searched “{{ r.query }}” ·
                {{ r.embeddingsUsed ? 'semantic matching used' : 'semantic matching not used' }}
                @if (r.note) {
                  · <span data-testid="ri-findings-note">{{ r.note }}</span>
                }
              </p>
              @if (!hits().length) {
                <rk-state status="empty" [compact]="true" title="No records match." />
              } @else {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Search results table"
                >
                  <table class="rk-table" data-testid="ri-findings-hits">
                    <caption class="sr-only">
                      Search results, contradictions first
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Match</th>
                        <th scope="col">Record</th>
                        <th scope="col">Title</th>
                        <th scope="col">Evidence</th>
                        <th scope="col">Question</th>
                        <th scope="col">Via · matched keys</th>
                        <th scope="col" class="num">Rank</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (h of hits(); track h.kind + h.id) {
                        <tr
                          [class.contra]="h.match === 'contradicts'"
                          [attr.data-testid]="'ri-findings-hit-' + h.kind + '-' + h.id"
                        >
                          <td>
                            <rk-chip [state]="matchState(h.match)" size="sm" />
                            @if (h.match === 'contradicts') {
                              <div class="sub">Contradicts — always shown, never merged</div>
                            }
                          </td>
                          <th scope="row">
                            <app-ri-ref [kind]="h.kind" [id]="h.id" />
                            @if (h.sealed) {
                              <rk-chip
                                tone="warn"
                                size="sm"
                                label="Sealed"
                                [hint]="sealedBadge"
                                data-testid="ri-sealed-badge"
                              />
                            }
                          </th>
                          <td class="title">{{ h.title }}</td>
                          <td>
                            @if (h.evidenceState) {
                              <rk-chip [state]="riState('evidence', h.evidenceState)" size="sm" />
                            } @else {
                              <span class="muted">—</span>
                            }
                          </td>
                          <td>
                            @if (h.questionId && h.kind !== 'question') {
                              <app-ri-ref kind="question" [id]="h.questionId" />
                            } @else {
                              <span class="muted">—</span>
                            }
                          </td>
                          <td>
                            @if (h.via) {
                              <span>via {{ viaText(h.via) }}</span>
                            }
                            @if (h.matchedKeys.length) {
                              <app-ri-identity-keys [keys]="h.matchedKeys" />
                            }
                            @if (!h.via && !h.matchedKeys.length) {
                              <span class="muted">—</span>
                            }
                          </td>
                          <td class="num">{{ num(h.rank, 2) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>
          }
        </rk-section>

        <rk-section
          title="Findings"
          [count]="findingsState().data ? findingsState().data!.pager.totalItemCount : null"
          countNoun="findings"
          hint="Suppressed numbers are unverified and excluded from recommendations."
          [flush]="findingRows().length > 0"
          testId="ri-findings-list"
        >
          <div rkToolbar class="bar">
            <label>
              Evidence state
              <select
                class="input"
                [ngModel]="evidenceState()"
                (ngModelChange)="evidenceState.set($event); findingsPage.set(1); onFindingsFilter()"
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
                class="input"
                [ngModel]="flagged()"
                (ngModelChange)="flagged.set($event); findingsPage.set(1); onFindingsFilter()"
                data-testid="ri-findings-flagged"
              >
                <option value="">Any</option>
                <option value="true">Flagged</option>
                <option value="false">Clear</option>
              </select>
            </label>
            <label class="check">
              <input
                type="checkbox"
                [ngModel]="currentOnly()"
                (ngModelChange)="currentOnly.set($event); findingsPage.set(1); onFindingsFilter()"
                data-testid="ri-findings-current"
              />
              Current versions only
            </label>
          </div>
          @if (findingsState().status === 'loading') {
            <rk-skeleton shape="table" [count]="6" label="Reading the findings…" />
          }
          <rk-state
            [panel]="findingsState()"
            emptyText="No findings match."
            (retry)="loadFindings()"
          />
          @if (findingsState().data; as p) {
            @if (findingRows().length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Findings table">
                <table class="rk-table" data-testid="ri-findings-table">
                  <caption class="sr-only">
                    Findings
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Finding</th>
                      <th scope="col">Statement</th>
                      <th scope="col">Evidence</th>
                      <th scope="col" class="num">Numbers</th>
                      <th scope="col">Dependencies</th>
                      <th scope="col">Question</th>
                      <th scope="col">Recorded (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (f of findingRows(); track f.id) {
                      <tr [attr.data-testid]="'ri-findings-row-' + f.id">
                        <th scope="row">
                          <a [routerLink]="findingRoute(f.id)">#{{ f.id }}</a>
                          <div class="sub">
                            v{{ f.version }}{{ f.isCurrent ? ' · current' : ' · earlier version' }}
                          </div>
                          @if (f.sealedForEvaluation) {
                            <rk-chip
                              tone="warn"
                              size="sm"
                              label="Sealed"
                              [hint]="sealedBadge"
                              data-testid="ri-sealed-badge"
                            />
                          }
                        </th>
                        <td class="stmt">{{ f.statement }}</td>
                        <td>
                          <rk-chip [state]="riState('evidence', f.evidenceState)" size="sm" />
                        </td>
                        <td class="num">{{ numbers(f) }}</td>
                        <td>
                          <rk-chip [state]="riState('dependency', f.dependencyStatus)" size="sm" />
                          @if (f.flagReason) {
                            <div class="sub" [attr.data-testid]="'ri-findings-flag-' + f.id">
                              {{ f.flagReason }}
                              @if (f.flagSourceKey) {
                                <span class="mono"> · {{ f.flagSourceKey }}</span>
                              }
                              @if ((f.openFlags ?? 0) > 1) {
                                <span> · {{ f.openFlags }} open flags</span>
                              }
                            </div>
                          }
                        </td>
                        <td>
                          <app-ri-ref
                            kind="question"
                            [id]="f.questionId"
                            [testId]="'ri-findings-question-' + f.id"
                          />
                        </td>
                        <td>{{ stamp(f.createdAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else if (p.data.length) {
              <rk-state
                status="empty"
                [compact]="true"
                title="No findings on this page are visible to you."
              />
            }
            <app-ri-pager
              [page]="findingsPage()"
              [size]="pageSize"
              [shown]="findingRows().length"
              [total]="p.pager.totalItemCount"
              label="Findings pages"
              testId="ri-findings-pager"
              (go)="findingsPage.set($event); onFindingsFilter()"
            />
          }
        </rk-section>

        <rk-section
          title="Questions"
          [count]="questionsState().data ? questionsState().data!.pager.totalItemCount : null"
          countNoun="questions"
          hint="Priority is the engine's −100…100 scale (higher first). The loop opens and closes its own questions."
          [flush]="questionRows().length > 0"
          testId="ri-findings-questions-section"
        >
          <form
            rkToolbar
            class="bar"
            (submit)="$event.preventDefault(); questionsPage.set(1); onQuestionsFilter()"
          >
            <label>
              Status
              <select
                class="input"
                [ngModel]="questionStatus()"
                (ngModelChange)="
                  questionStatus.set($event); questionsPage.set(1); onQuestionsFilter()
                "
                name="qs"
                data-testid="ri-findings-qstatus"
              >
                <option value="">Any</option>
                @for (s of questionStatusOptions; track s.value) {
                  <option [value]="s.value">{{ s.label }}</option>
                }
              </select>
            </label>
            <label>
              Title contains
              <input
                class="input"
                [ngModel]="questionSearch()"
                (ngModelChange)="questionSearch.set($event); debounceQuestions()"
                name="qsearch"
                data-testid="ri-findings-qsearch"
              />
            </label>
            <label>
              Programme id
              <input
                class="input"
                inputmode="numeric"
                placeholder="any"
                [ngModel]="questionProgramme()"
                (ngModelChange)="questionProgramme.set($event); debounceQuestions()"
                name="qprogramme"
                data-testid="ri-findings-qprogramme"
              />
            </label>
            @if (questionProgrammeProblem()) {
              <span
                class="small tone-bad"
                role="alert"
                data-testid="ri-findings-qprogramme-problem"
                >{{ questionProgrammeProblem() }}</span
              >
            }
          </form>
          @if (questionsState().status === 'loading') {
            <rk-skeleton shape="table" [count]="5" label="Reading the questions…" />
          }
          <rk-state
            [panel]="questionsState()"
            emptyText="No questions match."
            (retry)="loadQuestions()"
          />
          @if (questionsState().data; as p) {
            @if (questionRows().length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Questions table">
                <table class="rk-table" data-testid="ri-findings-questions">
                  <caption class="sr-only">
                    Questions
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Question</th>
                      <th scope="col">Title</th>
                      <th scope="col">Status</th>
                      <th scope="col">Owner</th>
                      <th scope="col">Programme</th>
                      <th scope="col" class="num">Priority (−100…100)</th>
                      <th scope="col" class="num">Findings</th>
                      <th scope="col">Identity keys</th>
                      <th scope="col">Created (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of questionRows(); track x.id) {
                      <tr [attr.data-testid]="'ri-findings-qrow-' + x.id">
                        <th scope="row">
                          <a [routerLink]="questionRoute(x.id)">#{{ x.id }}</a>
                          @if (x.sealedForEvaluation) {
                            <rk-chip
                              tone="warn"
                              size="sm"
                              label="Sealed"
                              [hint]="sealedBadge"
                              data-testid="ri-sealed-badge"
                            />
                          }
                        </th>
                        <td class="title">{{ x.title }}</td>
                        <td><rk-chip [state]="riState('question', x.status)" size="sm" /></td>
                        <td>{{ x.decisionOwner }}</td>
                        <td>
                          @if (x.programmeId) {
                            <app-ri-ref kind="programme" [id]="x.programmeId" />
                          } @else if (x.programmeId === null) {
                            <span class="muted">none</span>
                          } @else {
                            <span class="muted">not sent</span>
                          }
                        </td>
                        <td class="num">{{ priority(x.priority) }}</td>
                        <td class="num">{{ num(x.findingCount) }}</td>
                        <td><app-ri-identity-keys [keys]="x.identityKeys" /></td>
                        <td>{{ stamp(x.createdAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else if (p.data.length) {
              <rk-state
                status="empty"
                [compact]="true"
                title="No questions on this page are visible to you."
              />
            }
            <app-ri-pager
              [page]="questionsPage()"
              [size]="pageSize"
              [shown]="questionRows().length"
              [total]="p.pager.totalItemCount"
              label="Questions pages"
              testId="ri-findings-qpager"
              (go)="questionsPage.set($event); onQuestionsFilter()"
            />
          }
        </rk-section>

        <rk-section title="Related" hint="Where memory is checked and filled on its own.">
          <ul class="rail-list">
            <li>
              <a [routerLink]="dependenciesRoute">Dependencies</a> — flagged findings and what rests
              on a record
            </li>
            <li><a [routerLink]="importsRoute">Imports</a> — records proposed from the ledgers</li>
            <li>
              <a [routerLink]="freshnessRoute">Freshness</a> — how much unseen history is left
            </li>
          </ul>
        </rk-section>

        <div rkDetail>
          @if (drawer() === 'ask') {
            <p class="dintro">
              Research never waits for this: the loop frames its own questions. A question asked
              here becomes a trigger the Director ranks like any other.
            </p>
            @if (canReview()) {
              <div class="col">
                <label>
                  Question ({{ askQuestion().trim().length }}/2000)
                  <textarea
                    class="input"
                    rows="3"
                    maxlength="2000"
                    [ngModel]="askQuestion()"
                    (ngModelChange)="askQuestion.set($event)"
                    data-testid="ri-findings-ask-q"
                  ></textarea>
                </label>
                <label>
                  Context (optional, {{ askContext().length }}/4000)
                  <textarea
                    class="input"
                    rows="3"
                    maxlength="4000"
                    [ngModel]="askContext()"
                    (ngModelChange)="askContext.set($event)"
                    data-testid="ri-findings-ask-context"
                  ></textarea>
                </label>
                <label>
                  Programme id (optional — see Programmes &amp; mandates)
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
                @if (askProgrammeId(); as pid) {
                  <p class="need">Programme: <app-ri-ref kind="programme" [id]="pid" /></p>
                }
                <div class="writes">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    [disabled]="!askValid() || askBusy()"
                    data-testid="ri-findings-ask"
                    (click)="askOpen.set(true)"
                  >
                    Ask…
                  </button>
                </div>
              </div>
            } @else {
              <p class="need">Asking needs <code>intel.review</code>.</p>
            }
          } @else if (drawer() === 'record') {
            <p class="dintro">
              A question with the decision it serves and, optionally, a decision rule declared
              before any result. The loop frames its own questions; this is never required.
            </p>
            <app-ri-question-form (created)="loadQuestions(true)" />
          }
        </div>
      </rk-split-view>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="askOpen()"
      title="Ask the research system"
      [message]="
        '“' +
        askQuestion().trim() +
        '” is recorded as a trigger; the Director decides whether and when to investigate it. Nothing else changes, and research does not wait for it.'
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
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceStates = EVIDENCE_STATES;
  readonly questionStatuses = QUESTION_STATUSES;
  readonly questionStatusOptions = riOptions('question', QUESTION_STATUSES);
  readonly evidenceLabel = evidenceLabel;
  readonly riState = riState;
  readonly matchState = matchState;
  readonly num = num;
  readonly pageSize = PAGE;
  readonly dependenciesRoute = [INTEL, 'dependencies'];
  readonly importsRoute = [INTEL, 'imports'];
  readonly freshnessRoute = [INTEL, 'freshness'];

  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly drawer = signal<Drawer>(null);
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh (push / Refresh) failed: rows stay, the bar says so. */
  readonly refreshError = signal<string | null>(null);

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
  readonly findingsState = signal<PanelState<RiPage<ResearchFindingSummary, FindingTotals>>>(IDLE);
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
  /** Gaps round 2: `questions/list?programmeId=` (the engine filters; `?qprogramme=` in the URL). */
  readonly questionProgramme = signal('');
  readonly questionProgrammeId = computed(() => {
    const t = String(this.questionProgramme() ?? '')
      .trim()
      .replace(/^#/, '');
    return /^[1-9]\d*$/.test(t) ? Number(t) : null;
  });
  readonly questionProgrammeProblem = computed(() =>
    String(this.questionProgramme() ?? '').trim() !== '' && this.questionProgrammeId() === null
      ? 'The programme id must be a positive whole number.'
      : null,
  );
  readonly questionsPage = signal(1);
  readonly questionsState =
    signal<PanelState<RiPage<ResearchQuestionSummary, QuestionTotals>>>(IDLE);
  readonly questionsLoading = signal(false);
  readonly questionRows = computed(() =>
    visibleToViewer(
      this.questionsState().data?.data ?? [],
      this.isAdmin(),
      (q) => !!q.sealedForEvaluation,
    ),
  );
  private debounce: ReturnType<typeof setTimeout> | null = null;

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
  readonly askProgrammeId = computed(() => {
    const n = Number(this.askProgramme());
    return Number.isInteger(n) && n > 0 ? n : null;
  });

  readonly anyLoading = computed(
    () =>
      this.findingsLoading() || this.questionsLoading() || this.searchState().status === 'loading',
  );

  /** Figures from the pager totals and the rows on screen — each caption says which. */
  readonly kpis = computed<RkKpi[]>(() => {
    const f = this.findingsState().data;
    const q = this.questionsState().data;
    const ft = f?.totals ?? null;
    const qt = q?.totals ?? null;
    const filtered = !!this.evidenceState() || !!this.flagged() || !this.currentOnly();
    const out: RkKpi[] = [
      {
        label: 'Findings',
        value: f ? f.pager.totalItemCount : null,
        caption: filtered ? 'matching the filters' : 'current versions, in total',
        testId: 'ri-findings-kpi-findings',
      },
      {
        label: 'Flagged',
        value: ft ? ft.flagged : null,
        caption: ft
          ? 'matching the filters, all pages — why is on each row'
          : 'not counted by the engine',
        tone: ft?.flagged ? 'warn' : undefined,
      },
      {
        label: 'Suppressed numbers',
        value: ft ? ft.suppressedNumbers : null,
        caption: ft
          ? `of ${num(ft.verifiedNumbers + ft.suppressedNumbers)} matching the filters — unverified, not evidence`
          : 'not counted by the engine',
      },
      {
        label: 'Questions',
        value: q ? q.pager.totalItemCount : null,
        caption:
          this.questionStatus() || this.questionSearch() || this.questionProgrammeId()
            ? 'matching the filters'
            : 'in total',
      },
      {
        label: 'Open questions',
        value: qt ? countOf(qt.byStatus, 'Open') : null,
        caption: qt ? 'matching the filters, all pages' : 'not counted by the engine',
      },
    ];
    if (this.searchState().data) {
      const contra = this.hits().filter((h) => h.match === 'contradicts').length;
      out.push({
        label: 'Contradicting',
        value: contra,
        caption: `of ${this.hits().length} search matches`,
        tone: contra > 0 ? 'bad' : undefined,
      });
    }
    return out;
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParams;
    const initial = readStr(qp, 'q') || readStr(qp, 'search');
    this.evidenceState.set(readStr(qp, 'state'));
    const fl = readStr(qp, 'flagged');
    if (fl === 'true' || fl === 'false') this.flagged.set(fl);
    if (readStr(qp, 'current') === '0') this.currentOnly.set(false);
    this.findingsPage.set(readInt(qp, 'page', 1) ?? 1);
    this.questionStatus.set(readStr(qp, 'qstatus'));
    this.questionSearch.set(readStr(qp, 'qsearch'));
    this.questionProgramme.set(readStr(qp, 'qprogramme'));
    this.questionsPage.set(readInt(qp, 'qpage', 1) ?? 1);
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
    this.destroyRef.onDestroy(() => {
      if (this.debounce) clearTimeout(this.debounce);
    });
  }

  words(v: string): string {
    return riState('trigger', v).label;
  }

  viaText(via: string): string {
    return /^[A-Z][A-Za-z]+$/.test(via) ? riState('linkRelation', via).label : via;
  }

  numbers(f: ResearchFindingSummary): string {
    return numbersText(f.verifiedNumbers, f.suppressedNumbers);
  }

  priority(p: number): string {
    return priorityText(p);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  findingRoute(id: number) {
    return riRoute('finding', id);
  }

  questionRoute(id: number) {
    return riRoute('question', id);
  }

  investigationRoute(id: number) {
    return riRoute('investigation', id);
  }

  target(kind: string, id: number) {
    return riRef(`${kind}:${id}`);
  }

  refreshAll(): void {
    this.refreshError.set(null);
    this.loadFindings(true);
    this.loadQuestions(true);
    if (this.searchState().data) this.search(true);
  }

  onFindingsFilter(): void {
    this.writeUrl();
    this.loadFindings();
  }

  onQuestionsFilter(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.writeUrl();
    this.loadQuestions();
  }

  /** Text filter: applied 300 ms after the last keystroke (Enter applies at once). */
  debounceQuestions(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      this.questionsPage.set(1);
      this.onQuestionsFilter();
    }, 300);
  }

  private writeUrl(): void {
    writeQuery(this.router, this.route, {
      state: this.evidenceState(),
      flagged: this.flagged(),
      current: this.currentOnly() ? null : '0',
      page: this.findingsPage() > 1 ? this.findingsPage() : null,
      qstatus: this.questionStatus(),
      qsearch: this.questionSearch().trim(),
      qprogramme: this.questionProgrammeId(),
      qpage: this.questionsPage() > 1 ? this.questionsPage() : null,
    });
  }

  search(quiet = false): void {
    const q = this.query().trim();
    if (!q) return;
    if (!quiet) {
      this.searchState.set(LOADING);
      writeQuery(this.router, this.route, { q, search: null });
    }
    this.memory.search(q, 50).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The search was refused.', () => false);
        if (quiet && s.status !== 'ready' && this.searchState().data) {
          this.refreshError.set(s.message ?? 'The search was refused.');
          return;
        }
        this.searchState.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.searchState().data) {
          this.refreshError.set(failureState(e, 'The search failed.').message ?? null);
          return;
        }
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
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.findingsState().data) {
            this.refreshError.set(s.message ?? 'The findings could not be read.');
            return;
          }
          this.findingsState.set(s);
          this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
        },
        error: (e: unknown) => {
          this.findingsLoading.set(false);
          if (quiet && this.findingsState().data) {
            this.refreshError.set(
              failureState(e, 'The findings could not be read.').message ?? null,
            );
            return;
          }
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
        programmeId: this.questionProgrammeId(),
        currentPage: this.questionsPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.questionsLoading.set(false);
          const s = envelopeState(r, 'The questions could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.questionsState().data) {
            this.refreshError.set(s.message ?? 'The questions could not be read.');
            return;
          }
          this.questionsState.set(s);
          if (!this.readAt()) this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
        },
        error: (e: unknown) => {
          this.questionsLoading.set(false);
          if (quiet && this.questionsState().data) {
            this.refreshError.set(
              failureState(e, 'The questions could not be read.').message ?? null,
            );
            return;
          }
          this.questionsState.set(failureState(e, 'The questions could not be read.'));
        },
      });
  }

  ask(): void {
    if (!this.askValid()) return;
    this.askBusy.set(true);
    this.agents
      .ask({
        question: this.askQuestion().trim(),
        context: this.askContext().trim() || null,
        programmeId: this.askProgrammeId(),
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
          this.drawer.set(null);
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
