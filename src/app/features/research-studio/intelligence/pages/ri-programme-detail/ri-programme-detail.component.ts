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
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  age,
  count,
  num,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
  type RkTone,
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
import { RiBudgetComponent } from '../../components/ri-budget/ri-budget.component';
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import { RiRailComponent, type RiHint } from '../../components/ri-kit/ri-rail.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import {
  budgetRows,
  formatSeconds,
  compactNumber,
  isVersionConflict,
  levelLabel,
  prettyJson,
  typedMatches,
} from '../../model/ri-logic';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { budgetSummary, programmeActions, type MandateAction } from '../../model/ri-mandates';
import {
  WATCH_SOURCE_TEXT,
  parseWatches,
  programmeState,
  rowOf,
  watchProblems,
  watchesChanged,
  watchesOf,
  type WatchRow,
  type WatchSource,
} from '../../model/ri-programme-watch';
import { riLabel, riState, rkToneOf } from '../../model/ri-states';
import { RiWatchesEditorComponent } from './ri-watches-editor.component';
import { RiActivityService } from '../../services/ri-activity.service';
import {
  RiAgentsApiService,
  RiGovernanceApiService,
  RiMemoryApiService,
} from '../../services/ri-api.service';
import type {
  ResearchAutonomyChange,
  ResearchInvestigation,
  ResearchMandate,
  ResearchProgramme,
  ResearchQuestionSummary,
  ResearchTrigger,
} from '../../types/ri.types';

const pagedEmpty = <T>(d: PagedData<T>) => !d.data?.length;

/**
 * One research programme (plan FR-13, L3): the persistent question, its owner, triggers (as stored and as detected), its
 * mandate with budgets spent vs remaining, the mandates and investigations it holds and its autonomy history. Optional
 * controls (`intel.mandate`): edit name / question / mandate, pause (Dormant: its mandates pause — typed PAUSE), resume,
 * close (revoke: its mandates are revoked — final, typed REVOKE). Kit page anatomy (rk-page-shell, related trail and rail).
 */
@Component({
  selector: 'app-ri-programme-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RiBudgetComponent,
    RiDocFactsComponent,
    RiRailComponent,
    RiRefComponent,
    RiStaleComponent,
    RiWatchesEditorComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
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
        overflow-wrap: anywhere;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .refs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .cap {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .needs {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .form {
        display: grid;
        gap: 8px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the programme…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!programme()) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        emptyText="The engine returned no programme."
        (retry)="load()"
      />
    }

    @if (programme(); as p) {
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="p.name"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Programme at a glance"
        [asOf]="readAt()"
        [source]="'engine record v' + p.version + ' · updated ' + stamp(p.updatedAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-programme-detail"
      >
        <ng-container rkStatus>
          <span data-testid="ri-programme-status"><rk-chip [state]="statusState()" /></span>
          @if (p.pausedAtUtc) {
            <rk-chip tone="warn" [label]="'Paused by ' + (p.pausedBy ?? 'a person')" />
          }
          <rk-chip tone="neutral" [label]="levelLabel(p.level)" />
        </ng-container>
        <ng-container rkActions>
          @if (canMandate() && p.status !== 'Closed') {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-programme-edit-open"
              (click)="openEdit()"
            >
              Edit…
            </button>
            @for (a of actions(); track a) {
              <button
                type="button"
                class="btn btn-sm"
                [class.btn-danger]="a === 'revoke'"
                [attr.data-testid]="'ri-programme-' + a"
                (click)="ask(a)"
              >
                {{ actionText(a) }}…
              </button>
            }
          }
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div rkLede>
          <p class="lede">{{ p.question }}</p>
          <p class="lede">
            The Director works this question on its own within its mandate and the policy; every
            control here is an optional override.
            @if (!canMandate()) {
              <span class="needs">Changing a programme needs <code>intel.mandate</code>.</span>
            }
          </p>
        </div>

        <ng-container rkNotice>
          @if (notice(); as n) {
            <p
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="ri-programme-notice"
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
          @if (p.status === 'Closed') {
            <p class="notice notice--info" role="status" data-testid="ri-programme-closed">
              <span>The programme is closed; nothing can reopen it.</span>
            </p>
          }
          <app-ri-stale [message]="staleMessage()" [readAt]="readAt()" (retry)="load()" />
        </ng-container>

        @if (editing()) {
          <rk-section title="Edit programme" testId="ri-programme-edit" tone="info">
            <div class="form">
              <label class="col">
                Name
                <input
                  class="input"
                  maxlength="300"
                  [ngModel]="editName()"
                  (ngModelChange)="editName.set($event)"
                  data-testid="ri-programme-edit-name"
                />
              </label>
              <label class="col">
                Question
                <textarea
                  rows="3"
                  maxlength="4000"
                  [ngModel]="editQuestion()"
                  (ngModelChange)="editQuestion.set($event)"
                ></textarea>
              </label>
              <label class="col">
                Mandate id (empty = none)
                <input
                  class="input"
                  type="number"
                  min="1"
                  step="1"
                  [ngModel]="editMandate()"
                  (ngModelChange)="editMandate.set($event)"
                />
              </label>
              <h4>Watches</h4>
              <app-ri-watches-editor [(rows)]="editWatches" testId="ri-programme-edit-watches" />
              @if (editOwnProblems().length) {
                <ul class="small tone-bad" role="alert">
                  @for (x of editOwnProblems(); track x) {
                    <li>{{ x }}</li>
                  }
                </ul>
              }
              <div class="row">
                <button type="button" class="btn btn-sm" (click)="editing.set(false)">
                  Cancel
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [disabled]="!!editProblems().length"
                  data-testid="ri-programme-edit-send"
                  (click)="editConfirm.set(true)"
                >
                  Save…
                </button>
              </div>
            </div>
          </rk-section>
        }

        <div class="pair">
          <rk-section
            title="Watches"
            [count]="watches().length"
            countNoun="watches"
            hint="Events that wake this programme. A person's pause keeps it asleep."
            [flush]="watches().length > 0"
          >
            @if (watches().length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Watches table">
                <table class="rk-table" data-testid="ri-programme-watches">
                  <caption class="sr-only">
                    Event watches of this programme
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Trigger</th>
                      <th scope="col">Symbols · timeframe · family</th>
                      <th scope="col">Studies · strategies</th>
                      <th scope="col">Sources</th>
                      <th scope="col" class="num">Every (h)</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (w of watches(); track $index) {
                      <tr>
                        <th scope="row">{{ triggerKind(w.kind) }}</th>
                        <td>
                          {{ w.symbols.length ? w.symbols.join(', ') : 'any symbol' }}
                          <div class="cell-sub">
                            {{ w.timeframe || 'any timeframe' }} · {{ w.family || 'any family' }}
                          </div>
                        </td>
                        <td>
                          <span class="refs">
                            @for (sid of w.studyIds; track sid) {
                              <app-ri-ref kind="study" [id]="sid" />
                            }
                            @for (gid of w.strategyIds; track gid) {
                              <app-ri-ref kind="strategy" [id]="gid" />
                            }
                            @if (!w.studyIds.length && !w.strategyIds.length) {
                              <span class="muted">—</span>
                            }
                          </span>
                        </td>
                        <td>{{ sourcesText(w.sources) }}</td>
                        <td class="num">
                          {{ w.kind === 'Periodic' && w.everyHours ? w.everyHours : '—' }}
                        </td>
                        <td class="small">{{ w.note ?? '' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted small" role="status" data-testid="ri-programme-no-watches">
                No event watches: it runs only when its mandate's work is scheduled.
              </p>
            }
            @if (triggersText() !== '[]') {
              <h4 class="cap">Schedule triggers</h4>
              <app-ri-doc-facts
                [doc]="p.triggersJson"
                rawLabel="Schedule triggers (as stored)"
                testId="ri-programme-triggers-json"
              />
            }
          </rk-section>

          <rk-section
            title="Programme mandate — budgets spent vs remaining"
            hint="Spent plus reserved against the budget, per dimension."
          >
            @if (mandateState().status === 'idle') {
              <p class="muted small">
                No mandate funds this programme; the Director issues one when it starts work.
              </p>
            } @else if (mandateState().status === 'loading') {
              <rk-skeleton shape="table" [count]="4" label="Loading the mandate…" />
            } @else {
              <rk-state
                [panel]="mandateState()"
                [title]="
                  mandateState().status === 'notFound' ? 'Hidden from you or does not exist' : null
                "
                (retry)="loadMandate()"
              />
            }
            @if (mandateState().data; as m) {
              <p class="row">
                <app-ri-ref kind="mandate" [id]="m.id" [title]="m.title" />
                <rk-chip [state]="mandateChip(m.status)" size="sm" />
                <span class="small muted">expires {{ stamp(m.expiresAtUtc) }}</span>
              </p>
              <app-ri-budget [budget]="m.budget" [spent]="m.spent" [reserved]="m.reserved" />
            }
          </rk-section>
        </div>

        <rk-section
          title="Investigations"
          [count]="investigationsState().data?.pager?.totalItemCount ?? null"
          countNoun="investigations"
          hint="What the Director is working on under this programme, newest first."
          [flush]="!!investigationsState().data?.data?.length"
        >
          @if (investigationsState().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" label="Loading investigations…" />
          } @else {
            <rk-state
              [panel]="investigationsState()"
              emptyText="No investigations under this programme yet."
              (retry)="loadInvestigations()"
            />
          }
          @if (investigationsState().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Investigations table">
              <table class="rk-table" data-testid="ri-programme-investigations">
                <caption class="sr-only">
                  Investigations of this programme
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Investigation</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Owner role · run</th>
                    <th scope="col">Question</th>
                    <th scope="col">Last finding</th>
                    <th scope="col" class="num">Priority</th>
                    <th scope="col" class="num">Decision value (0–1)</th>
                    <th scope="col">Updated (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of investigationsState().data!.data; track i.id) {
                    <tr>
                      <th scope="row">
                        <a [routerLink]="['/research-studio/intelligence/investigations', i.id]"
                          >#{{ i.id }} {{ i.title }}</a
                        >
                        @if (i.exploration) {
                          <div><rk-chip tone="info" label="Exploration" size="sm" /></div>
                        }
                      </th>
                      <td><rk-chip [state]="stageChip(i.stage)" size="sm" /></td>
                      <td>
                        <rk-chip
                          [state]="outcomeChip(i.outcome)"
                          size="sm"
                          [hint]="i.outcomeReason"
                        />
                      </td>
                      <td>
                        {{ i.activeRole ?? '—' }}
                        @if (i.activeRunId) {
                          <div class="cell-sub"><app-ri-ref kind="run" [id]="i.activeRunId" /></div>
                        }
                      </td>
                      <td>
                        @if (i.questionId) {
                          <app-ri-ref kind="question" [id]="i.questionId" />
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>
                        @if (i.lastFindingId) {
                          <app-ri-ref kind="finding" [id]="i.lastFindingId" />
                          <div class="cell-sub">
                            <rk-chip [state]="evidenceChip(i.lastFindingEvidenceState)" size="sm" />
                          </div>
                        } @else {
                          <span class="muted">none yet</span>
                        }
                      </td>
                      <td class="num">{{ i.priority.toFixed(2) }}</td>
                      <td class="num">{{ i.decisionValue.toFixed(2) }}</td>
                      <td class="muted">{{ stamp(i.updatedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (
              capNote(
                investigationsState().data!.data.length,
                investigationsState().data!.pager.totalItemCount,
                25,
                'investigations'
              );
              as c
            ) {
              <p class="cap" data-testid="ri-programme-investigations-cap">{{ c }}</p>
            }
          }
        </rk-section>

        <rk-section
          title="Questions"
          [count]="questionsState().data?.pager?.totalItemCount ?? null"
          countNoun="questions"
          hint="The research questions of this programme (questions/list?programmeId=), newest first."
          [flush]="!!questionsState().data?.data?.length"
          testId="ri-programme-questions-section"
        >
          @if (questionsState().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" label="Loading questions…" />
          } @else {
            <rk-state
              [panel]="questionsState()"
              emptyText="No questions under this programme yet — the loop frames its own."
              (retry)="loadQuestions()"
            />
          }
          @if (questionsState().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Questions table">
              <table class="rk-table" data-testid="ri-programme-questions">
                <caption class="sr-only">
                  Questions of this programme
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Question</th>
                    <th scope="col">Status</th>
                    <th scope="col">Owner</th>
                    <th scope="col" class="num">Findings</th>
                    <th scope="col">Created (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (q of questionsState().data!.data; track q.id) {
                    <tr [attr.data-testid]="'ri-programme-question-' + q.id">
                      <th scope="row">
                        <a [routerLink]="['/research-studio/intelligence/questions', q.id]"
                          >#{{ q.id }} {{ q.title }}</a
                        >
                        @if (q.sealedForEvaluation) {
                          <div><rk-chip tone="warn" label="Sealed for evaluation" size="sm" /></div>
                        }
                      </th>
                      <td><rk-chip [state]="questionChip(q.status)" size="sm" /></td>
                      <td>{{ q.decisionOwner }}</td>
                      <td class="num">{{ q.findingCount }}</td>
                      <td class="muted">{{ stamp(q.createdAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (questionsState().data!.pager.totalItemCount > questionsState().data!.data.length) {
              <p class="cap" data-testid="ri-programme-questions-cap">
                {{ questionsState().data!.data.length }} of
                {{ questionsState().data!.pager.totalItemCount }}
                questions shown — the latest 25.
                <a
                  [routerLink]="['/research-studio/intelligence/findings']"
                  [queryParams]="{ qprogramme: id() }"
                  data-testid="ri-programme-questions-all"
                  >All of them in memory</a
                >
              </p>
            }
          }
        </rk-section>

        <div class="pair">
          <rk-section
            title="Detected triggers"
            [count]="triggersState().data?.pager?.totalItemCount ?? null"
            countNoun="triggers"
            hint="What woke this programme, newest first."
            [flush]="!!triggersState().data?.data?.length"
          >
            @if (triggersState().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" label="Loading triggers…" />
            } @else {
              <rk-state
                [panel]="triggersState()"
                emptyText="No triggers detected yet."
                (retry)="loadTriggers()"
              />
            }
            @if (triggersState().data?.data?.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Detected triggers table"
              >
                <table class="rk-table" data-testid="ri-programme-trigger-rows">
                  <caption class="sr-only">
                    Triggers detected for this programme
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Detected (UTC)</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Summary · subject</th>
                      <th scope="col">Status</th>
                      <th scope="col">Investigation</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (t of triggersState().data!.data; track t.id) {
                      <tr>
                        <td class="muted">{{ stamp(t.detectedAtUtc) }}</td>
                        <th scope="row">{{ triggerKind(t.kind) }}</th>
                        <td class="clip">
                          {{ t.summary }}
                          <div class="cell-sub"><app-ri-ref [ref]="t.subjectRef" /></div>
                        </td>
                        <td>
                          <rk-chip [state]="triggerChip(t.status)" size="sm" />
                          @if (t.statusReason) {
                            <div class="cell-sub">{{ t.statusReason }}</div>
                          }
                          @if (t.consumedAtUtc) {
                            <div class="cell-sub">consumed {{ stamp(t.consumedAtUtc) }}</div>
                          }
                        </td>
                        <td>
                          @if (t.investigationId) {
                            <app-ri-ref kind="investigation" [id]="t.investigationId" />
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (
                capNote(
                  triggersState().data!.data.length,
                  triggersState().data!.pager.totalItemCount,
                  25,
                  'triggers'
                );
                as c
              ) {
                <p class="cap">{{ c }}</p>
              }
            }
          </rk-section>

          <rk-section
            title="Mandates of this programme"
            [count]="mandatesState().data?.pager?.totalItemCount ?? null"
            countNoun="mandates"
            [flush]="!!mandatesState().data?.data?.length"
          >
            @if (mandatesState().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" label="Loading mandates…" />
            } @else {
              <rk-state
                [panel]="mandatesState()"
                emptyText="No mandates under this programme."
                (retry)="loadMandates()"
              />
            }
            @if (mandatesState().data?.data?.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Mandates table">
                <table class="rk-table" data-testid="ri-programme-mandates">
                  <caption class="sr-only">
                    Mandates of this programme
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Mandate</th>
                      <th scope="col">Status</th>
                      <th scope="col">Level</th>
                      <th scope="col">Issued by</th>
                      <th scope="col">Budget</th>
                      <th scope="col">Expires (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of mandatesState().data!.data; track m.id) {
                      <tr>
                        <th scope="row">
                          <a [routerLink]="['/research-studio/intelligence/mandates', m.id]"
                            >#{{ m.id }} {{ m.title }}</a
                          >
                        </th>
                        <td><rk-chip [state]="mandateChip(m.status)" size="sm" /></td>
                        <td>{{ levelLabel(m.level) }}</td>
                        <td class="small">
                          {{ m.issuedBy }}
                          <div class="cell-sub">{{ m.issuedByAgent ? 'agent' : 'person' }}</div>
                        </td>
                        <td>
                          <rk-chip
                            [tone]="toneOf(summary(m).tone)"
                            [label]="summary(m).text"
                            size="sm"
                          />
                        </td>
                        <td class="muted">{{ stamp(m.expiresAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (
                capNote(
                  mandatesState().data!.data.length,
                  mandatesState().data!.pager.totalItemCount,
                  50,
                  'mandates'
                );
                as c
              ) {
                <p class="cap">{{ c }}</p>
              }
            }
          </rk-section>
        </div>

        <rk-section
          title="Autonomy promotions and demotions"
          [count]="autonomyState().status === 'ready' ? programmeChanges().length : null"
          countNoun="level changes"
          hint="Levels are earned and lost by measured criteria; the policy only sets the ceiling."
        >
          @if (autonomyState().status === 'loading') {
            <rk-skeleton shape="table" [count]="2" label="Loading the autonomy history…" />
          } @else {
            <rk-state [panel]="autonomyState()" (retry)="loadAutonomy()" />
          }
          @if (autonomyState().status === 'ready') {
            <rk-timeline
              [items]="autonomyItems()"
              emptyText="No level change recorded for this programme."
              data-testid="ri-programme-autonomy-rows"
            />
          }
        </rk-section>

        <ng-container rkRail>
          <app-ri-rail
            [related]="related()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-programme-rail"
          />
        </ng-container>
      </rk-page-shell>
    }

    <app-confirm-dialog
      [open]="editConfirm()"
      title="Save programme"
      [message]="
        'Name “' +
        editName().trim() +
        '”, ' +
        (editMandateId() ? 'mandate #' + editMandateId() : 'no mandate') +
        '. Watches are sent only when they changed.'
      "
      confirmLabel="Save"
      [loading]="busy()"
      (confirm)="sendEdit()"
      (cancelled)="editConfirm.set(false)"
    />

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="pending() ? actionText(pending()!) : 'Apply'"
      [tone]="pending() === 'resume' ? 'primary' : 'danger'"
      [max]="1000"
      [problems]="problems()"
      [blocked]="typedBlocked()"
      [focusCancel]="!!typedWord()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="close()"
    >
      @if (typedWord(); as w) {
        <app-typed-confirm [word]="w" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiProgrammeDetailPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly memory = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly levelLabel = levelLabel;

  readonly id = signal(0);
  /** When this page last read the programme (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh failed while the programme stayed on screen. */
  readonly staleMessage = signal<string | null>(null);
  readonly state = signal<PanelState<ResearchProgramme>>(IDLE);
  readonly programme = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly mandateState = signal<PanelState<ResearchMandate>>(IDLE);
  readonly mandatesState = signal<PanelState<PagedData<ResearchMandate>>>(IDLE);
  readonly triggersState = signal<PanelState<PagedData<ResearchTrigger>>>(IDLE);
  readonly investigationsState = signal<PanelState<PagedData<ResearchInvestigation>>>(IDLE);
  /** Gaps round 2: the programme's own questions (`questions/list?programmeId=`, the engine filters). */
  readonly questionsState = signal<PanelState<PagedData<ResearchQuestionSummary>>>(IDLE);
  readonly autonomyState = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly canMandate = computed(() => this.auth.hasPermission('intel.mandate'));
  readonly actions = computed(() => programmeActions(String(this.programme()?.status ?? '')));
  readonly triggersText = computed(
    () => prettyJson(this.programme()?.triggersJson ?? '[]') || '[]',
  );
  readonly programmeChanges = computed(() =>
    (this.autonomyState().data ?? []).filter(
      (c) => c.subject === 'Programme' && c.subjectKey === String(this.id()),
    ),
  );

  // edit
  readonly editing = signal(false);
  readonly editName = signal('');
  readonly editQuestion = signal('');
  readonly editMandate = signal<number | string | null>(null);
  readonly editConfirm = signal(false);
  readonly editMandateId = computed(() => {
    const v = Number(this.editMandate());
    return Number.isInteger(v) && v > 0 ? v : null;
  });
  readonly editOwnProblems = computed(() => {
    const p: string[] = [];
    const n = this.editName().trim();
    const q = this.editQuestion().trim();
    if (!n) p.push('Give the programme a name.');
    if (n.length > 300) p.push('The name is longer than 300 characters.');
    if (!q) p.push('Give the programme its question.');
    if (q.length > 4000) p.push('The question is longer than 4000 characters.');
    const raw = this.editMandate();
    if (raw !== null && raw !== '' && this.editMandateId() === null)
      p.push('The mandate id must be a positive whole number.');
    return p;
  });
  /** Watch problems are shown by the editor itself; the host lists only its own fields' problems. */
  readonly editProblems = computed(() => [
    ...this.editOwnProblems(),
    ...watchProblems(this.editWatches()),
  ]);
  readonly editWatches = signal<WatchRow[]>([]);
  readonly watches = computed(() => parseWatches(this.programme()?.watchesJson));
  readonly stateLines = computed(() => {
    const p = this.programme();
    return p ? programmeState(p) : [];
  });

  readonly statusState = computed<RkState>(() => {
    const p = this.programme();
    if (p?.pausedAtUtc && p.status !== 'Closed')
      return {
        tone: 'warn',
        label: 'Paused',
        hint: `${riLabel('programme', p.status)} — paused by a person`,
      };
    return riState('programme', p?.status ?? null);
  });
  readonly eyebrow = computed(() => {
    const p = this.programme();
    if (!p) return '';
    return [
      `Programme #${p.id}`,
      p.definitionKey ? `built-in ${p.definitionKey}` : 'custom',
      `policy v${p.policyVersion}`,
    ].join(' · ');
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const p = this.programme();
    if (!p) return [];
    return riTrail(
      [
        { kind: 'Governance', label: 'Programmes & mandates', route: `${INTEL}/programmes` },
        crumb('mandate', p.mandateId),
      ],
      { kind: 'programme', label: `#${p.id}` },
    );
  });
  readonly facts = computed<RkFact[]>(() => {
    const p = this.programme();
    if (!p) return [];
    return [
      {
        label: 'State',
        value: this.stateLines().join(' · '),
        wide: true,
        testId: 'ri-programme-state',
      },
      { label: 'Owner', value: p.owner },
      {
        label: 'Mandate',
        value: p.mandateId ? `Mandate #${p.mandateId}` : null,
        route: p.mandateId ? [INTEL, 'mandates', p.mandateId] : undefined,
        empty: 'none',
      },
      {
        label: 'Level',
        value: levelLabel(p.level),
        hint: 'Earned by measured criteria; capped by the policy.',
      },
      {
        label: 'Built-in definition',
        value: p.definitionKey,
        mono: true,
        empty: 'custom programme',
      },
      {
        label: 'Last triggered',
        value: p.lastTriggeredAtUtc ? utcStamp(p.lastTriggeredAtUtc) : null,
        aside: p.lastTriggeredAtUtc ? age(p.lastTriggeredAtUtc) : undefined,
        empty: 'never',
      },
      {
        label: 'Paused',
        value: p.pausedAtUtc ? utcStamp(p.pausedAtUtc) : null,
        aside: p.pausedAtUtc ? `by ${p.pausedBy ?? 'a person'}` : undefined,
        empty: 'not paused',
      },
      {
        label: 'Dormant since',
        value: p.dormantSinceUtc ? utcStamp(p.dormantSinceUtc) : null,
        empty: 'not dormant',
      },
      {
        label: 'Recovered after restart',
        value: p.recoveredAtUtc ? utcStamp(p.recoveredAtUtc) : null,
        empty: 'not recorded',
      },
      { label: 'Policy · version', value: `policy v${p.policyVersion} · programme v${p.version}` },
      { label: 'Created', value: utcStamp(p.createdAtUtc) },
      { label: 'Updated', value: utcStamp(p.updatedAtUtc) },
    ];
  });
  readonly kpis = computed<RkKpi[]>(() => {
    const m = this.mandateState().data;
    const out: RkKpi[] = [];
    if (m) {
      for (const r of budgetRows(m)) {
        const fmt = (v: number) =>
          r.key === 'computeSeconds' ? formatSeconds(v) : compactNumber(v);
        out.push({
          label: `${r.label} left`,
          value: r.budget > 0 ? fmt(r.remaining) : null,
          caption:
            r.budget > 0
              ? `of ${fmt(r.budget)} · ${Math.round((r.used ?? 0) * 100)} % used`
              : 'no budget set',
          tone: r.tone === 'bad' ? 'bad' : r.tone === 'warn' ? 'warn' : undefined,
          testId: `ri-programme-kpi-${r.key}`,
        });
      }
    }
    const trig = this.triggersState().data;
    if (trig) {
      const pending = trig.data.filter((t) => t.status === 'Pending').length;
      out.push({
        label: 'Pending triggers',
        value: pending,
        caption: `of the ${num(trig.data.length)} latest shown (${num(trig.pager.totalItemCount)} in all)`,
        tone: pending > 0 ? 'warn' : undefined,
      });
    }
    const inv = this.investigationsState().data;
    if (inv) {
      const open = inv.data.filter((i) => i.stage !== 'Closed' && i.stage !== 'Stopped').length;
      out.push({
        label: 'Open investigations',
        value: open,
        caption: `of the ${num(inv.data.length)} latest shown (${num(inv.pager.totalItemCount)} in all)`,
        tone: open > 0 ? 'info' : undefined,
      });
    }
    return out;
  });
  readonly autonomyItems = computed<RkTimelineItem[]>(() =>
    this.programmeChanges().map((c) => ({
      id: c.id,
      at: c.atUtc,
      kind: riLabel('autonomyChange', c.kind),
      title: `${c.fromLevel} → ${c.toLevel}`,
      state: riState('autonomyChange', c.kind),
      detail: `${c.reason} · ${levelLabel(c.toLevel)} · policy v${c.policyVersion}`,
    })),
  );
  readonly related = computed<RiRelated[]>(() => {
    const p = this.programme();
    if (!p) return [];
    const studies = new Set<number>();
    const strategies = new Set<number>();
    for (const w of this.watches()) {
      w.studyIds?.forEach((x) => studies.add(x));
      w.strategyIds?.forEach((x) => strategies.add(x));
    }
    return relatedRows([
      related('mandate', p.mandateId, 'funds it'),
      ...[...studies].map((x) => related('study', x, 'watched')),
      ...[...strategies].map((x) => related('strategy', x, 'watched')),
      { kind: 'Governance', label: 'Programmes & mandates', route: [INTEL, 'programmes'] },
      { kind: 'Agents', label: 'Agent activity', route: [INTEL, 'agents'] },
      { kind: 'Deployment', label: 'Autonomous deployment', route: [INTEL, 'deployment'] },
      { kind: 'Quality', label: 'Research performance', route: [INTEL, 'performance'] },
      { kind: 'Stopping', label: 'Stops & reopening', route: [INTEL, 'stops'] },
    ]);
  });
  readonly hints = computed<RiHint[]>(() => {
    const p = this.programme();
    if (!p) return [];
    const out: RiHint[] = [];
    if (p.status === 'Closed')
      out.push({ tone: 'neutral', text: 'Closed for good; its mandates were revoked.' });
    else if (p.pausedAtUtc)
      out.push({
        tone: 'warn',
        text: `Paused by ${p.pausedBy ?? 'a person'} — triggers do not wake it until it is resumed.`,
      });
    else if (p.dormantSinceUtc)
      out.push({
        tone: 'neutral',
        text: 'Idle (dormant); the next matching trigger wakes it on its own.',
      });
    else
      out.push({
        tone: 'ok',
        text: 'Active — the Director works it on its own; nothing waits for you.',
      });
    const m = this.mandateState().data;
    if (m) {
      const worst = budgetRows(m)
        .filter((r) => r.used !== null)
        .sort((a, b) => (b.used ?? 0) - (a.used ?? 0))[0];
      if (worst && (worst.used ?? 0) >= 0.8)
        out.push({
          tone: worst.tone === 'bad' ? 'bad' : 'warn',
          text: `${worst.label}: ${Math.round((worst.used ?? 0) * 100)} % of the mandate's budget is spent or reserved.`,
        });
    } else if (!p.mandateId)
      out.push({
        tone: 'neutral',
        text: 'No mandate funds it yet; work starts once the Director issues one.',
      });
    const pending = (this.triggersState().data?.data ?? []).filter(
      (t) => t.status === 'Pending',
    ).length;
    if (pending)
      out.push({
        tone: 'info',
        text: `${count(pending, 'trigger')} pending — the Director picks ${pending === 1 ? 'it' : 'them'} up at its next ranking.`,
      });
    return out.slice(0, 3);
  });
  readonly provenance = computed(() => {
    const p = this.programme();
    if (!p) return [];
    return [
      { key: 'record', label: `#${p.id}`, mono: true },
      { key: 'v', label: p.version, mono: true },
      { key: 'policy', label: `v${p.policyVersion}`, mono: true },
      { key: 'created', label: utcStamp(p.createdAtUtc) },
      { key: 'updated', label: utcStamp(p.updatedAtUtc) },
    ];
  });

  // lifecycle
  readonly pending = signal<MandateAction | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  /** Pause and revoke (close) are confirmed with a typed word (coordinator decision 2026-12-22); resume is not. */
  readonly typedWord = computed(() =>
    this.pending() === 'revoke' ? 'REVOKE' : this.pending() === 'pause' ? 'PAUSE' : null,
  );
  /** The confirm stays disabled until the word is typed — without an error on opening. */
  readonly typedBlocked = computed(() => {
    const w = this.typedWord();
    return !!w && !typedMatches(this.typed(), w);
  });
  /** A problem only once something WRONG has been typed. */
  readonly problems = computed(() => {
    const w = this.typedWord();
    return w && this.typed().trim() !== '' && !typedMatches(this.typed(), w)
      ? [`Type ${w} to confirm.`]
      : [];
  });
  readonly dialogTitle = computed(() => {
    const a = this.pending();
    const p = this.programme();
    return a && p
      ? a === 'revoke'
        ? `Close programme #${p.id}`
        : `${this.actionText(a)} programme #${p.id}`
      : '';
  });
  readonly dialogMessage = computed(() => {
    switch (this.pending()) {
      case 'pause':
        return 'The programme becomes Dormant and its active mandates pause; their runs stop at the next check (≤ one step). Triggers do not wake a paused programme; Resume undoes it.';
      case 'resume':
        return 'The programme becomes Active again; its paused mandates stay paused until resumed.';
      case 'revoke':
        return 'Closing is final: the programme closes and its mandates are REVOKED; their runs stop at the next check.';
      default:
        return '';
    }
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.editing.set(false);
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('programmes').subscribe(() => {
        if (!this.pending() && !this.editing() && !this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such programme.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.programme()) this.state.set(LOADING);
    this.api.programme(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The programme could not be read.');
        if (quiet && s.status !== 'ready' && this.programme()) {
          this.staleMessage.set(s.message ?? 'The engine did not answer.');
          return;
        }
        this.state.set(s);
        this.staleMessage.set(null);
        this.readAt.set(new Date().toISOString());
        if (s.status === 'ready') this.loadMandate();
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const f = failureState<ResearchProgramme>(e, 'The programme could not be read.');
        if (quiet && this.programme()) {
          this.staleMessage.set(f.message);
          return;
        }
        this.state.set(f);
      },
    });
    this.loadMandates();
    this.loadTriggers();
    this.loadInvestigations();
    this.loadQuestions();
    this.loadAutonomy();
  }

  loadMandate(): void {
    const mid = this.programme()?.mandateId;
    if (!mid) {
      this.mandateState.set(IDLE);
      return;
    }
    this.mandateState.set(LOADING);
    this.api.mandate(mid).subscribe({
      next: (r) => this.mandateState.set(envelopeState(r, 'The mandate could not be read.')),
      error: (e: unknown) =>
        this.mandateState.set(failureState(e, 'The mandate could not be read.')),
    });
  }

  loadMandates(): void {
    this.mandatesState.set(LOADING);
    this.api.mandates({ programmeId: this.id(), itemCountPerPage: 50 }).subscribe({
      next: (r) =>
        this.mandatesState.set(envelopeState(r, 'The mandates could not be read.', pagedEmpty)),
      error: (e: unknown) =>
        this.mandatesState.set(failureState(e, 'The mandates could not be read.')),
    });
  }

  loadTriggers(): void {
    this.triggersState.set(LOADING);
    this.agents.triggers({ programmeId: this.id(), itemCountPerPage: 25 }).subscribe({
      next: (r) =>
        this.triggersState.set(envelopeState(r, 'The triggers could not be read.', pagedEmpty)),
      error: (e: unknown) =>
        this.triggersState.set(failureState(e, 'The triggers could not be read.')),
    });
  }

  loadInvestigations(): void {
    this.investigationsState.set(LOADING);
    this.agents.investigations({ programmeId: this.id(), itemCountPerPage: 25 }).subscribe({
      next: (r) =>
        this.investigationsState.set(
          envelopeState(r, 'The investigations could not be read.', pagedEmpty),
        ),
      error: (e: unknown) =>
        this.investigationsState.set(failureState(e, 'The investigations could not be read.')),
    });
  }

  loadQuestions(): void {
    this.questionsState.set(LOADING);
    this.memory.questions({ programmeId: this.id(), itemCountPerPage: 25 }).subscribe({
      next: (r) =>
        this.questionsState.set(envelopeState(r, 'The questions could not be read.', pagedEmpty)),
      error: (e: unknown) =>
        this.questionsState.set(failureState(e, 'The questions could not be read.')),
    });
  }

  loadAutonomy(): void {
    this.autonomyState.set(LOADING);
    this.api.autonomyChanges(200).subscribe({
      next: (r) =>
        this.autonomyState.set(
          envelopeState(r, 'The autonomy history could not be read.', () => false),
        ),
      error: (e: unknown) =>
        this.autonomyState.set(failureState(e, 'The autonomy history could not be read.')),
    });
  }

  openEdit(): void {
    const p = this.programme();
    if (!p) return;
    this.editName.set(p.name);
    this.editQuestion.set(p.question);
    this.editMandate.set(p.mandateId);
    this.editWatches.set(parseWatches(p.watchesJson).map(rowOf));
    this.editing.set(true);
  }

  sendEdit(): void {
    const p = this.programme();
    if (!p) return;
    this.busy.set(true);
    this.api
      .updateProgramme(p.id, {
        expectedVersion: p.version,
        name: this.editName().trim(),
        question: this.editQuestion().trim(),
        mandateId: this.editMandateId(),
        // null = unchanged (the engine keeps the stored watches); sent only when the rows differ.
        watches: watchesChanged(parseWatches(p.watchesJson), this.editWatches())
          ? watchesOf(this.editWatches())
          : null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.editConfirm.set(false);
          this.handle(r, 'Programme saved.', () => this.editing.set(false));
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.editConfirm.set(false);
          this.notice.set({ tone: 'bad', text: writeFailure(e).message });
        },
      });
  }

  ask(a: MandateAction): void {
    this.dialogError.set(null);
    this.typed.set('');
    this.pending.set(a);
  }

  close(): void {
    if (!this.busy()) this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.programme();
    const a = this.pending();
    if (!p || !a || this.typedBlocked()) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api.changeProgramme(p.id, a, { expectedVersion: p.version, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (
          !r.status &&
          r.responseCode !== AuthResponseCode.ApprovalPending &&
          !isVersionConflict(r.responseCode, r.message)
        ) {
          this.dialogError.set(r.message ?? 'The change was refused.');
          return;
        }
        this.pending.set(null);
        this.handle(
          r,
          `Programme ${a === 'pause' ? 'paused' : a === 'resume' ? 'resumed' : 'closed'}.`,
        );
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e).message);
      },
    });
  }

  private handle(r: ResponseData<ResearchProgramme>, okText: string, onOk?: () => void): void {
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return;
    }
    if (!r.status) {
      const msg = r.message ?? 'The change was refused.';
      if (isVersionConflict(r.responseCode, msg)) {
        this.notice.set({
          tone: 'warn',
          text: `The programme changed since this page loaded (${msg}). It was reloaded — check it and try again.`,
        });
        this.editing.set(false);
        this.load();
        return;
      }
      this.notice.set({ tone: 'bad', text: msg });
      return;
    }
    onOk?.();
    if (r.data) this.state.set({ status: 'ready', data: r.data, message: null });
    this.notice.set({
      tone: 'ok',
      text: r.message && r.message !== 'Successful' ? r.message : okText,
    });
    this.loadMandate();
    this.loadMandates();
  }

  actionText(a: MandateAction): string {
    return a === 'pause' ? 'Pause' : a === 'resume' ? 'Resume' : 'Close programme';
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  mandateChip(s: string): RkState {
    return riState('mandate', s);
  }
  stageChip(s: string): RkState {
    return riState('stage', s);
  }
  questionChip(s: string): RkState {
    return riState('question', s);
  }
  outcomeChip(o: string): RkState {
    return riState('investigationOutcome', o);
  }
  evidenceChip(e: string | null): RkState {
    return riState('evidence', e);
  }
  triggerChip(s: string): RkState {
    return riState('trigger', s);
  }
  triggerKind(k: string): string {
    return spaced(k);
  }
  sourcesText(sources: readonly string[] | null | undefined): string {
    return sources?.length
      ? sources.map((x) => WATCH_SOURCE_TEXT[x as WatchSource] ?? x).join(', ')
      : 'any source';
  }
  toneOf(t: string): RkTone {
    return rkToneOf(t);
  }
  /** "25 of 40 investigations shown — the latest 25" when the page holds fewer rows than the engine has. */
  capNote(shown: number, total: number, cap: number, noun: string): string | null {
    return total > shown ? `${shown} of ${total} ${noun} shown — the latest ${cap}.` : null;
  }
  summary(m: ResearchMandate): { text: string; tone: string } {
    return budgetSummary(m);
  }
}
