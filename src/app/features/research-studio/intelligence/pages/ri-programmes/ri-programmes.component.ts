import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import type { Observable } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  age,
  count,
  num,
  utcStamp,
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
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import { RiPagerComponent } from '../../components/ri-kit/ri-pager.component';
import { RiRailComponent, type RiHint } from '../../components/ri-kit/ri-rail.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import {
  POLICY_FIELDS,
  compactNumber,
  defaultSpec,
  draftFromPolicy,
  isVersionConflict,
  levelLabel,
  policyDiff,
  policyProblems,
  typedMatches,
  type PolicyDraft,
} from '../../model/ri-logic';
import { INTEL, type RiRelated } from '../../model/ri-links';
import { allowedLevels, budgetSummary, specSummary } from '../../model/ri-mandates';
import { riLabel, riState, rkToneOf, type RiStateKind } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import {
  RiAgentsApiService,
  RiGovernanceApiService,
  RiMemoryApiService,
} from '../../services/ri-api.service';
import { RiDiscoverySharesComponent } from '../../components/ri-discovery-shares/ri-discovery-shares.component';
import {
  AUTONOMY_LEVELS,
  MANDATE_STATUSES,
  PROGRAMME_STATUSES,
  RI_MAX_PAGE_SIZE,
  type MandateSpec,
  type ResearchAutonomyChange,
  type ResearchIdentity,
  type ResearchMandate,
  type ResearchPolicy,
  type ResearchProgramme,
  type ResearchProgrammeDefinition,
} from '../../types/ri.types';
import {
  countOf,
  type MandateTotals,
  type ProgrammeTotals,
  type RiPage,
} from '../../types/ri-totals.types';
import {
  RiMandateFormComponent,
  type RiPickOption,
} from '../ri-mandate-detail/ri-mandate-form.component';
import { RiWatchesEditorComponent } from '../ri-programme-detail/ri-watches-editor.component';
import {
  parseWatches,
  programmeState,
  watchProblems,
  watchesOf,
  type WatchRow,
} from '../../model/ri-programme-watch';

const PAGE = 20;
/** A KPI the engine did not count (an older engine without list totals) — never counted over the page. */
const NOT_COUNTED = 'not counted by the engine';
const pagedEmpty = <T>(d: PagedData<T>) => !d.data?.length;

/**
 * Programmes & mandates (plan §7 "zero-touch": the standing research policy, programmes, mandates; FR-11/13/22). The
 * system runs on the policy's safe DEFAULTS and the Director issues mandates within it; everything a person can do here
 * is optional. `intel.mandate` holders may change the policy (reviewed diff + reason + typed "CHANGE POLICY"), create a
 * programme, install a built-in one, and issue a mandate (checked against the policy's effective limits, then ONE
 * confirm with the typed "ISSUE"). Agents can never change the policy. Filters and pages live in the URL.
 */
@Component({
  selector: 'app-ri-programmes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRailComponent,
    RiRefComponent,
    RiStaleComponent,
    RiWatchesEditorComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    TypedConfirmComponent,
    RiMandateFormComponent,
    RiDiscoverySharesComponent,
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
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        align-items: center;
      }
      .filters .input {
        width: 7rem;
        max-width: 100%;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .needs {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .defs {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .defs li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 4px 12px;
        padding: 8px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .defs li:first-child {
        border-top: 0;
      }
      .defs p {
        margin: 2px 0 0;
        font-size: 12.5px;
        overflow-wrap: anywhere;
      }
      .defs .act {
        align-self: center;
      }
      .more {
        margin-top: 6px;
      }
      .form {
        display: grid;
        gap: 8px;
      }
      .refs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [eyebrow]="eyebrow()"
      title="Programmes & mandates"
      [kpis]="kpis()"
      kpiLabel="Governance at a glance"
      [asOf]="kpiAsOf()"
      [source]="
        policy()
          ? 'policy v' + policy()!.policyVersion + ' · updated ' + stamp(policy()!.updatedAtUtc)
          : null
      "
      [rail]="true"
      railLabel="Related pages and what this means"
      testId="ri-programmes-page"
    >
      <ng-container rkStatus>
        @if (policy(); as p) {
          <rk-chip [state]="researchState()" />
          @if (p.deploymentHalted) {
            <rk-chip
              tone="bad"
              label="Deployment halted"
              [route]="['/research-studio/intelligence/deployment']"
            />
          } @else {
            <rk-chip
              tone="ok"
              label="Deployment running"
              [route]="['/research-studio/intelligence/deployment']"
            />
          }
          <span data-testid="ri-programmes-maxlevel"
            ><rk-chip
              tone="neutral"
              [label]="'Ceiling ' + levelLabel(p.effective.maxLevel)"
              [hint]="
                p.effective.maxLevel !== p.maxLevel
                  ? 'Policy ' + p.maxLevel + ', bounded by the platform'
                  : 'The policy ceiling; levels are earned below it'
              "
          /></span>
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
      </ng-container>
      <div rkLede>
        <p class="lede">
          Research runs on the policy's safe defaults and the Director issues mandates within it.
          Everything here is optional — nothing waits for a person.
        </p>
        @if (!canMandate()) {
          <p class="needs">
            Creating programmes, issuing mandates and changing the policy need
            <code>intel.mandate</code>.
          </p>
        }
      </div>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-programmes-notice"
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
        <app-ri-stale [message]="staleMessage()" [readAt]="readAt()" (retry)="loadAll()" />
      </ng-container>

      <!-- ── Programmes ── -->
      <rk-section
        title="Programmes"
        [count]="programmesState().data?.pager?.totalItemCount ?? null"
        countNoun="programmes"
        hint="Persistent questions the Director works on its own."
        [flush]="!!programmesState().data?.data?.length"
      >
        <div rkToolbar class="filters">
          <label>
            Status
            <select
              [ngModel]="progStatus()"
              (ngModelChange)="progStatus.set($event); progPage.set(1); loadProgrammes(); syncUrl()"
              data-testid="ri-programmes-status-filter"
            >
              <option value="">All</option>
              @for (s of programmeStatuses; track s) {
                <option [value]="s">{{ label('programme', s) }}</option>
              }
            </select>
          </label>
          <label>
            Search
            <input
              class="input"
              type="search"
              maxlength="200"
              placeholder="Name, question or #id"
              [ngModel]="progSearch()"
              (ngModelChange)="setProgrammeSearch($event)"
              data-testid="ri-programmes-search"
            />
          </label>
          @if (canMandate() && !creating()) {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-programmes-create-open"
              (click)="creating.set(true)"
            >
              New programme…
            </button>
          }
        </div>
        @if (programmesState().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Loading programmes…" />
        } @else {
          <rk-state
            [panel]="programmesState()"
            [emptyText]="
              progSearch().trim() || progStatus()
                ? 'No programme matches the filter.'
                : 'No programmes yet — built-in ones install on their own for the House organisation.'
            "
            (retry)="loadProgrammes()"
          />
        }
        @if (programmesState().data?.data?.length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Programmes table">
            <table class="rk-table" data-testid="ri-programmes-list">
              <caption class="sr-only">
                Research programmes
              </caption>
              <thead>
                <tr>
                  <th scope="col">Programme</th>
                  <th scope="col">Status</th>
                  <th scope="col">Level</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Mandate</th>
                  <th scope="col" class="num">Watches</th>
                  <th scope="col">State (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (p of programmesState().data!.data; track p.id) {
                  <tr>
                    <th scope="row">
                      <a [routerLink]="['/research-studio/intelligence/programmes', p.id]"
                        >#{{ p.id }} {{ p.name }}</a
                      >
                      @if (p.definitionKey) {
                        <div>
                          <rk-chip
                            kind="fact"
                            key="built-in"
                            [label]="p.definitionKey"
                            [mono]="true"
                            size="sm"
                            [hint]="'Installed from the built-in definition ' + p.definitionKey"
                          />
                        </div>
                      }
                      <div class="cell-sub clip">{{ p.question }}</div>
                    </th>
                    <td><rk-chip [state]="programmeChip(p)" size="sm" /></td>
                    <td>{{ levelLabel(p.level) }}</td>
                    <td class="small">{{ p.owner }}</td>
                    <td>
                      @if (p.mandateId) {
                        <app-ri-ref kind="mandate" [id]="p.mandateId" />
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="num">{{ watchCount(p) }}</td>
                    <td class="small" [attr.data-testid]="'ri-programmes-state-' + p.id">
                      @for (line of stateLines(p); track line) {
                        <div>{{ line }}</div>
                      }
                      <div class="cell-sub">updated {{ stamp(p.updatedAtUtc) }}</div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="progPage()"
            [size]="pageSize"
            [shown]="programmesState().data!.data.length"
            [total]="programmesState().data!.pager.totalItemCount"
            label="Programmes pages"
            (go)="progPage.set($event); loadProgrammes(); syncUrl()"
          />
        }
      </rk-section>

      @if (creating()) {
        <rk-section title="New programme" tone="info" testId="ri-programmes-create">
          <div class="form">
            <label class="col">
              Name
              <input
                class="input"
                maxlength="300"
                [ngModel]="newName()"
                (ngModelChange)="newName.set($event)"
                data-testid="ri-programmes-create-name"
              />
            </label>
            <label class="col">
              Question
              <textarea
                rows="3"
                maxlength="4000"
                [ngModel]="newQuestion()"
                (ngModelChange)="newQuestion.set($event)"
                data-testid="ri-programmes-create-question"
              ></textarea>
            </label>
            <label class="col">
              Mandate id (optional)
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="newMandate()"
                (ngModelChange)="newMandate.set($event)"
              />
            </label>
            <h4>Watches</h4>
            <app-ri-watches-editor [(rows)]="newWatches" testId="ri-programmes-create-watches" />
            @if (createOwnProblems().length) {
              <ul class="small tone-bad" role="alert">
                @for (x of createOwnProblems(); track x) {
                  <li>{{ x }}</li>
                }
              </ul>
            }
            <div class="row">
              <button type="button" class="btn btn-sm" (click)="creating.set(false)">Cancel</button>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="!!createProblems().length"
                data-testid="ri-programmes-create-send"
                (click)="createConfirm.set(true)"
              >
                Create…
              </button>
            </div>
          </div>
        </rk-section>
      }

      <!-- ── Mandates ── -->
      <rk-section
        title="Mandates"
        [count]="mandatesState().data?.pager?.totalItemCount ?? null"
        countNoun="mandates"
        hint="What each agent run may spend and touch. The Director issues them within the policy."
        [flush]="!!mandatesState().data?.data?.length"
      >
        <div rkToolbar class="filters">
          <label>
            Status
            <select
              [ngModel]="mStatus()"
              (ngModelChange)="mStatus.set($event); mPage.set(1); loadMandates(); syncUrl()"
              data-testid="ri-programmes-mandate-status"
            >
              <option value="">All</option>
              @for (s of mandateStatuses; track s) {
                <option [value]="s">{{ label('mandate', s) }}</option>
              }
            </select>
          </label>
          <label>
            Programme id
            <input
              class="input"
              type="number"
              min="1"
              [ngModel]="mProgramme()"
              (ngModelChange)="setProgrammeFilter($event)"
              data-testid="ri-programmes-mandate-programme"
            />
          </label>
          @if (canMandate() && !issuing()) {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-programmes-issue-open"
              (click)="openIssue()"
            >
              Issue a mandate…
            </button>
          }
        </div>
        @if (mandatesState().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Loading mandates…" />
        } @else {
          <rk-state
            [panel]="mandatesState()"
            emptyText="No mandates yet — the Director issues one when a programme starts work."
            (retry)="loadMandates()"
          />
        }
        @if (mandatesState().data?.data?.length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Mandates table">
            <table class="rk-table" data-testid="ri-programmes-mandates">
              <caption class="sr-only">
                Research mandates
              </caption>
              <thead>
                <tr>
                  <th scope="col">Mandate</th>
                  <th scope="col">Programme · question</th>
                  <th scope="col">Role · level</th>
                  <th scope="col">Status</th>
                  <th scope="col">Issued by</th>
                  <th scope="col">Worst budget</th>
                  <th scope="col">Expires (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (m of mandatesState().data!.data; track m.id) {
                  <tr [attr.data-testid]="'ri-programmes-mandate-' + m.id">
                    <th scope="row">
                      <a [routerLink]="['/research-studio/intelligence/mandates', m.id]"
                        >#{{ m.id }} {{ m.title }}</a
                      >
                    </th>
                    <td>
                      <span class="refs">
                        @if (m.programmeId) {
                          <app-ri-ref kind="programme" [id]="m.programmeId" />
                        }
                        @if (m.questionId) {
                          <app-ri-ref kind="question" [id]="m.questionId" />
                        }
                        @if (!m.programmeId && !m.questionId) {
                          <span class="muted">—</span>
                        }
                      </span>
                    </td>
                    <td>
                      {{ m.agentRole ?? 'any role' }}
                      <div class="cell-sub">{{ levelLabel(m.level) }}</div>
                    </td>
                    <td>
                      <rk-chip [state]="mandateChip(m.status)" size="sm" />
                      @if (m.statusReason) {
                        <div class="cell-sub">{{ m.statusReason }}</div>
                      }
                    </td>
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
                    <td class="muted">
                      {{ stamp(m.expiresAtUtc) }}
                      <div class="cell-sub">{{ until(m.expiresAtUtc) }}</div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="mPage()"
            [size]="pageSize"
            [shown]="mandatesState().data!.data.length"
            [total]="mandatesState().data!.pager.totalItemCount"
            label="Mandates pages"
            (go)="mPage.set($event); loadMandates(); syncUrl()"
          />
        }
      </rk-section>

      @if (issuing()) {
        <rk-section title="Issue a mandate" tone="info" testId="ri-programmes-issue">
          <p class="needs">Optional: the Director issues mandates itself within the policy.</p>
          <app-ri-mandate-form
            [initial]="issueInitial()!"
            [maxLevel]="policy()?.effective?.maxLevel ?? 'L0'"
            [toolOptions]="toolOptions()"
            testId="ri-programmes-issue-form"
            legend="New mandate"
            [linkable]="true"
            [programmeOptions]="programmeOptions()"
            [questionOptions]="questionOptions()"
            [programmesNote]="programmesNote()"
            [questionsNote]="questionsNote()"
            [programmesMore]="programmesMore()"
            [questionsMore]="questionsMore()"
            (programmeSearch)="searchProgrammes($event)"
            (questionSearch)="searchQuestions($event)"
            (morePrograms)="loadProgrammeOptions(programmeQuery, programmePickPage + 1)"
            (moreQuestions)="loadQuestionOptions(questionQuery, questionPickPage + 1)"
            (specChange)="onIssueSpec($event)"
          />
          @if (issueProblems().length) {
            <ul class="small tone-bad" role="alert" data-testid="ri-programmes-issue-problems">
              @for (x of issueProblems(); track x) {
                <li>{{ x }}</li>
              }
            </ul>
          }
          <div class="row">
            <button type="button" class="btn btn-sm" (click)="issuing.set(false)">Cancel</button>
            <rk-confirm-action
              label="Issue…"
              title="Issue the mandate"
              confirmLabel="Issue"
              [summary]="issueMessage()"
              [changes]="['A new Active mandate the Director may run work under at once.']"
              [unchanged]="['The standing policy; existing mandates and runs.']"
              undo="Pause or revoke the mandate afterwards."
              word="ISSUE"
              variant="primary"
              [busy]="busy()"
              busyLabel="Issuing…"
              [disabled]="!canIssue()"
              testId="ri-programmes-issue-send"
              (confirmed)="sendIssue()"
            />
          </div>
        </rk-section>
      }

      <!-- ── Autonomy ── -->
      <rk-section
        title="Autonomy"
        testId="ri-programmes-autonomy"
        hint="Levels are earned and lost automatically by measured criteria (plan §7.4); the policy only sets the ceiling."
      >
        <div class="pair">
          <div>
            @if (identitiesState().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" label="Loading agent identities…" />
            } @else {
              <rk-state
                [panel]="identitiesState()"
                emptyText="No agent identities yet."
                (retry)="loadIdentities()"
              />
            }
            @if (identitiesState().data?.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Agent identities table"
              >
                <table class="rk-table" data-testid="ri-programmes-identities">
                  <caption class="sr-only">
                    Agent identities and their earned level
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Role</th>
                      <th scope="col">Identity</th>
                      <th scope="col">Level</th>
                      <th scope="col">Active</th>
                      <th scope="col" class="num">Permissions</th>
                      <th scope="col">Reconciled (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (i of identitiesState().data!; track i.clientId) {
                      <tr>
                        <th scope="row">
                          <a
                            [routerLink]="['/research-studio/intelligence/agents']"
                            [queryParams]="{ role: i.role }"
                            [attr.aria-label]="i.role + ' runs'"
                            >{{ i.role }}</a
                          >
                        </th>
                        <td>
                          <code>{{ i.clientId }}</code>
                        </td>
                        <td>{{ levelLabel(i.level) }}</td>
                        <td>
                          <rk-chip
                            [tone]="i.isActive ? 'ok' : 'neutral'"
                            [label]="i.isActive ? 'Active' : 'Inactive'"
                            size="sm"
                          />
                        </td>
                        <td class="num" [attr.title]="i.permissions.join(', ')">
                          {{ i.permissions.length }}
                        </td>
                        <td class="muted">{{ stamp(i.reconciledAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
          <div>
            <h4 class="needs">Promotion and demotion history</h4>
            @if (autonomyState().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" label="Loading the autonomy history…" />
            } @else {
              <rk-state
                [panel]="autonomyState()"
                emptyText="No level change recorded yet."
                (retry)="loadAutonomy()"
              />
            }
            @if (autonomyState().data?.length) {
              <rk-timeline [items]="autonomyItems()" data-testid="ri-programmes-autonomy-rows" />
              @if (autonomyState().data!.length > 15) {
                <button
                  type="button"
                  class="btn btn-sm more"
                  data-testid="ri-programmes-autonomy-more"
                  (click)="showAllAutonomy.set(!showAllAutonomy())"
                >
                  {{
                    showAllAutonomy()
                      ? 'Show the latest 15'
                      : 'Show all ' + autonomyState().data!.length + ' (15 shown)'
                  }}
                </button>
              }
            }
          </div>
        </div>
      </rk-section>

      <!-- ── Standing research policy (the edit opens in a side drawer beside it) ── -->
      <rk-split-view
        [open]="!!draft()"
        title="Change the standing policy"
        eyebrow="Standing research policy · optional"
        width="wide"
        testId="ri-programmes-policy-drawer"
        (closed)="cancelPolicyEdit()"
      >
        <rk-section
          title="Standing research policy"
          testId="ri-programmes-policy"
          hint="Optional: research runs on these values whether or not anyone changes them (safe defaults apply until a person does). Agents — the Director included — can never change the policy; every mandate stays inside it."
        >
          @if (policyState().status === 'loading') {
            <rk-skeleton shape="facts" [count]="8" label="Loading the policy…" />
          } @else {
            <rk-state
              [panel]="policyState()"
              emptyText="The engine returned no policy."
              (retry)="loadPolicy()"
            />
          }
          @if (policy(); as p) {
            <rk-fact-grid [facts]="policyFacts()" [columns]="3" />
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Policy values table">
              <table class="rk-table" data-testid="ri-programmes-policy-values">
                <caption class="sr-only">
                  Policy values: stored and effective (effective = the lower of the policy and the
                  platform ceilings)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Setting</th>
                    <th scope="col" class="num">Stored</th>
                    <th scope="col" class="num">Effective</th>
                    <th scope="col">Unit</th>
                    <th scope="col">Bound</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of fields; track f.key) {
                    <tr>
                      <th scope="row">{{ f.label }}</th>
                      <td class="num">{{ fmt(stored(p, f.key)) }}</td>
                      <td class="num">
                        {{ effective(p, f.key) === null ? '—' : fmt(effective(p, f.key)) }}
                      </td>
                      <td class="muted">{{ f.unit ?? '' }}</td>
                      <td>
                        @if (
                          effective(p, f.key) !== null && effective(p, f.key) !== stored(p, f.key)
                        ) {
                          <rk-chip tone="warn" label="Bounded by the platform" size="sm" />
                        } @else {
                          <span class="muted">as stored</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (p.promotionCriteriaJson) {
              <h4 class="needs">Promotion criteria</h4>
              <app-ri-doc-facts
                [doc]="p.promotionCriteriaJson"
                rawLabel="Promotion criteria (as stored)"
                testId="ri-programmes-promotion-criteria"
              />
            }

            @if (!canMandate()) {
              <p class="needs" data-testid="ri-programmes-policy-readonly">
                Changing the policy needs <code>intel.mandate</code>.
              </p>
            } @else {
              <button
                type="button"
                class="btn btn-sm"
                data-testid="ri-programmes-policy-edit"
                [attr.aria-expanded]="!!draft()"
                (click)="editPolicy()"
              >
                Change the policy…
              </button>
            }
          }
        </rk-section>
        <div rkDetail>
          @if (draft()) {
            <div class="form" data-testid="ri-programmes-policy-form">
              <p class="needs">
                Optional: research keeps running on the stored values until a change is saved.
              </p>
              <div class="grid2">
                <label class="row small">
                  <input
                    type="checkbox"
                    [ngModel]="draft()!.enabled"
                    (ngModelChange)="patchDraft({ enabled: $event })"
                  />
                  Research enabled for this organisation
                </label>
                <label class="col">
                  Maximum autonomy level
                  <select
                    [ngModel]="draft()!.maxLevel"
                    (ngModelChange)="patchDraft({ maxLevel: $event })"
                  >
                    @for (l of levels; track l) {
                      <option [value]="l">{{ levelLabel(l) }}</option>
                    }
                  </select>
                </label>
                @for (f of fields; track f.key) {
                  @if (f.key === 'briefingLocalHour') {
                    <label class="col">
                      {{ f.label }}
                      <select
                        [ngModel]="draft()!.numbers[f.key]"
                        (ngModelChange)="patchNumber(f.key, $event)"
                        data-testid="ri-programmes-policy-briefingLocalHour"
                      >
                        @for (h of hours; track h) {
                          <option [ngValue]="h">{{ hour(h) }}</option>
                        }
                      </select>
                    </label>
                  } @else {
                    <label class="col">
                      {{ f.label }}{{ f.unit ? ' (' + f.unit + ')' : '' }}
                      <input
                        class="input"
                        type="number"
                        [min]="f.min"
                        [max]="f.max"
                        [step]="f.step ?? 1"
                        [ngModel]="draft()!.numbers[f.key]"
                        (ngModelChange)="patchNumber(f.key, $event)"
                        [attr.data-testid]="'ri-programmes-policy-' + f.key"
                      />
                    </label>
                  }
                }
                <label class="col">
                  Briefing time zone (IANA, e.g. Europe/London)
                  <input
                    class="input"
                    maxlength="64"
                    [ngModel]="draft()!.briefingTimeZoneId"
                    (ngModelChange)="patchDraft({ briefingTimeZoneId: $event })"
                    data-testid="ri-programmes-policy-tz"
                  />
                </label>
                <label class="row small">
                  <input
                    type="checkbox"
                    [ngModel]="draft()!.researchDrawdownAutoPause"
                    (ngModelChange)="patchDraft({ researchDrawdownAutoPause: $event })"
                    data-testid="ri-programmes-policy-ddpause"
                  />
                  Pause a research strategy automatically on a drawdown beyond its predicted
                  interval
                </label>
                <label class="col">
                  Allowed instruments (empty = any)
                  <input
                    class="input"
                    [ngModel]="draft()!.allowedInstruments"
                    (ngModelChange)="patchDraft({ allowedInstruments: $event })"
                  />
                </label>
                <label class="col">
                  Allowed outcome families (empty = any)
                  <input
                    class="input"
                    [ngModel]="draft()!.allowedFamilies"
                    (ngModelChange)="patchDraft({ allowedFamilies: $event })"
                  />
                </label>
              </div>
              <label class="col">
                Promotion criteria (JSON; empty = defaults)
                <textarea
                  rows="3"
                  [ngModel]="draft()!.promotionCriteriaJson"
                  (ngModelChange)="patchDraft({ promotionCriteriaJson: $event })"
                ></textarea>
              </label>
              @if (diff().problems.length) {
                <ul class="small tone-bad" role="alert" data-testid="ri-programmes-policy-problems">
                  @for (x of diff().problems; track x) {
                    <li>{{ x }}</li>
                  }
                </ul>
              }
              <h4>Review</h4>
              @if (diff().changes.length) {
                <ul class="plain small" data-testid="ri-programmes-policy-diff">
                  @for (c of diff().changes; track c.label) {
                    <li>
                      {{ c.label }}: {{ c.before }} → <strong>{{ c.after }}</strong>
                    </li>
                  }
                </ul>
              } @else {
                <p class="muted small" role="status">Nothing changed yet.</p>
              }
              <div class="row">
                <button type="button" class="btn btn-sm" (click)="cancelPolicyEdit()">
                  Cancel
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [disabled]="!diff().changes.length || !!diff().problems.length"
                  data-testid="ri-programmes-policy-review"
                  (click)="openPolicyDialog()"
                >
                  Save changes…
                </button>
              </div>
            </div>
          }
        </div>
      </rk-split-view>

      @if (policy(); as dp) {
        <app-ri-discovery-shares
          [policy]="dp"
          [canEdit]="canMandate()"
          (changedPolicy)="policyState.set({ status: 'ready', data: $event, message: null })"
          (conflict)="loadPolicy()"
        />
      }

      <!-- ── Built-in programmes ── -->
      <rk-section
        title="Built-in programmes"
        [count]="definitionsState().data?.length ?? null"
        countNoun="definitions"
        hint="Ready-made programmes an organisation may install; the House installs some on its own."
      >
        @if (definitionsState().status === 'loading') {
          <rk-skeleton shape="table" [count]="2" label="Loading built-in programmes…" />
        } @else {
          <rk-state
            [panel]="definitionsState()"
            emptyText="No built-in programmes."
            (retry)="loadDefinitions()"
          />
        }
        @if (definitionsState().data?.length) {
          <ul class="defs" data-testid="ri-programmes-definitions">
            @for (d of definitionsState().data!; track d.key) {
              <li>
                <div>
                  <strong>{{ d.name }}</strong> <code class="small">{{ d.key }}</code>
                  @if (d.autoInstallForHouse) {
                    <rk-chip tone="neutral" label="installs on its own for the House" size="sm" />
                  }
                  <p>{{ d.question }}</p>
                  <p class="cell-sub">{{ d.description }}</p>
                </div>
                <div class="act">
                  @if (d.installedProgrammeId) {
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/programmes',
                        d.installedProgrammeId,
                      ]"
                      >Installed as programme #{{ d.installedProgrammeId }}</a
                    >
                  } @else if (canMandate()) {
                    <button
                      type="button"
                      class="btn btn-sm"
                      [attr.data-testid]="'ri-programmes-install-' + d.key"
                      (click)="installing.set(d)"
                    >
                      Install…
                    </button>
                  } @else {
                    <span class="cell-sub">Installing needs <code>intel.mandate</code></span>
                  }
                </div>
              </li>
            }
          </ul>
        }
      </rk-section>

      <ng-container rkRail>
        <app-ri-rail [related]="railLinks()" [hints]="hints()" testIdPrefix="ri-programmes-rail" />
      </ng-container>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="createConfirm()"
      title="Create the programme"
      [message]="
        '“' + newName().trim() + '” — the Director starts working on it within the policy.'
      "
      confirmLabel="Create"
      [loading]="busy()"
      (confirm)="sendCreate()"
      (cancelled)="createConfirm.set(false)"
    />
    <app-confirm-dialog
      [open]="!!installing()"
      [title]="'Install ' + (installing()?.name ?? '')"
      [message]="installing() ? installing()!.question : ''"
      confirmLabel="Install"
      [loading]="busy()"
      (confirm)="sendInstall()"
      (cancelled)="installing.set(null)"
    />

    <app-rs-reason-dialog
      [open]="policyDialog()"
      title="Change the standing research policy"
      [message]="policyMessage()"
      confirmLabel="Change policy"
      tone="danger"
      [max]="1000"
      [problems]="policyTypedProblems()"
      [blocked]="policyTypedBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="sendPolicy($event)"
      (cancelled)="closePolicyDialog()"
    >
      <ul class="plain small">
        @for (c of diff().changes; track c.label) {
          <li>
            {{ c.label }}: {{ c.before }} → <strong>{{ c.after }}</strong>
          </li>
        }
      </ul>
      <app-typed-confirm word="CHANGE POLICY" [(typed)]="policyTyped" />
    </app-rs-reason-dialog>
  `,
})
export class RiProgrammesPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly memory = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly levelLabel = levelLabel;
  readonly fields = POLICY_FIELDS;
  readonly levels = AUTONOMY_LEVELS;
  readonly programmeStatuses = PROGRAMME_STATUSES;
  readonly mandateStatuses = MANDATE_STATUSES;
  readonly pageSize = PAGE;
  /** When the page last read the policy and lists (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** The engine's count time (list totals) — the strip's as-of; the read time only when the engine sent none. */
  readonly kpiAsOf = computed(
    () =>
      this.mandatesState().data?.totals?.computedAtUtc ??
      this.programmesState().data?.totals?.computedAtUtc ??
      this.readAt(),
  );
  readonly showAllAutonomy = signal(false);
  /** A quiet refresh failed while the rows stayed on screen. */
  readonly staleMessage = signal<string | null>(null);
  private programmeTimer: ReturnType<typeof setTimeout> | null = null;

  readonly canMandate = computed(() => this.auth.hasPermission('intel.mandate'));
  readonly loading = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);

  // autonomy
  readonly identitiesState = signal<PanelState<ResearchIdentity[]>>(IDLE);
  readonly autonomyState = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);

  // policy
  readonly policyState = signal<PanelState<ResearchPolicy>>(IDLE);
  readonly policy = computed(() => this.policyState().data);
  readonly draft = signal<PolicyDraft | null>(null);
  readonly diff = computed(() => {
    const p = this.policy();
    const d = this.draft();
    return p && d ? policyDiff(p, d) : { body: {}, changes: [], problems: [] };
  });
  readonly policyDialog = signal(false);
  readonly policyTyped = signal('');
  /** The confirm stays disabled until CHANGE POLICY is typed — with no error shown before anything is typed. */
  readonly policyTypedBlocked = computed(() => !typedMatches(this.policyTyped(), 'CHANGE POLICY'));
  readonly policyTypedProblems = computed(() =>
    this.policyTyped().trim() !== '' && this.policyTypedBlocked()
      ? ['Type CHANGE POLICY to confirm.']
      : [],
  );
  readonly policyMessage = computed(
    () =>
      `Applies from the next agent step; every mandate stays inside the new policy (policy v${this.policy()?.policyVersion ?? '?'} → next).`,
  );

  // programmes
  readonly programmesState = signal<PanelState<RiPage<ResearchProgramme, ProgrammeTotals>>>(IDLE);
  readonly progStatus = signal('');
  /** Gaps round 2: `programmes/list?search=` (name or question text, case-insensitive, or #id; `?search=` in the URL). */
  readonly progSearch = signal('');
  private progSearchTimer: ReturnType<typeof setTimeout> | null = null;
  readonly progPage = signal(1);
  readonly creating = signal(false);
  readonly newName = signal('');
  readonly newQuestion = signal('');
  readonly newMandate = signal<number | string | null>(null);
  readonly createConfirm = signal(false);
  readonly newWatches = signal<WatchRow[]>([]);
  readonly hours = Array.from({ length: 24 }, (_, h) => h);
  readonly newMandateId = computed(() => {
    const v = Number(this.newMandate());
    return Number.isInteger(v) && v > 0 ? v : null;
  });
  readonly createOwnProblems = computed(() => {
    const p: string[] = [];
    const n = this.newName().trim();
    const q = this.newQuestion().trim();
    if (!n) p.push('Give the programme a name.');
    if (n.length > 300) p.push('The name is longer than 300 characters.');
    if (!q) p.push('Give the programme its question.');
    if (q.length > 4000) p.push('The question is longer than 4000 characters.');
    const raw = this.newMandate();
    if (raw !== null && raw !== '' && this.newMandateId() === null)
      p.push('The mandate id must be a positive whole number.');
    return p;
  });
  /** Watch problems are listed by the watches editor itself; together they gate Create. */
  readonly createProblems = computed(() => [
    ...this.createOwnProblems(),
    ...watchProblems(this.newWatches()),
  ]);
  readonly definitionsState = signal<PanelState<ResearchProgrammeDefinition[]>>(IDLE);
  readonly installing = signal<ResearchProgrammeDefinition | null>(null);

  // mandates
  readonly mandatesState = signal<PanelState<RiPage<ResearchMandate, MandateTotals>>>(IDLE);
  readonly mStatus = signal('');
  readonly mProgramme = signal<number | string | null>(null);
  readonly mPage = signal(1);
  readonly issuing = signal(false);
  readonly issueInitial = signal<MandateSpec | null>(null);
  readonly issueSpec = signal<MandateSpec | null>(null);
  readonly toolOptions = signal<string[]>([]);
  /**
   * Issue form pickers (gaps round 2): `programmes/list?search=` and `questions/list?search=&programmeId=` — the engine
   * searches (text or #id) and pages ({@link RI_MAX_PAGE_SIZE} rows a page; "Show more" appends the next page). The
   * question list is the chosen programme's own questions.
   */
  readonly programmeOptions = signal<RiPickOption[]>([]);
  readonly questionOptions = signal<RiPickOption[]>([]);
  readonly programmesNote = signal<string | null>(null);
  readonly questionsNote = signal<string | null>(null);
  readonly programmesMore = signal(false);
  readonly questionsMore = signal(false);
  /** The programme each listed question belongs to (from its summary's `programmeId`; absent = not sent). */
  private readonly questionProgrammes = signal<ReadonlyMap<number, number | null>>(new Map());
  programmeQuery = '';
  questionQuery = '';
  programmePickPage = 1;
  questionPickPage = 1;
  /** The programme the question list was read for (undefined = not read yet). */
  private questionsFor: number | null | undefined = undefined;
  private programmeSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private questionTimer: ReturnType<typeof setTimeout> | null = null;
  readonly issueProblems = computed(() => {
    const s = this.issueSpec();
    if (!s) return [];
    const p = policyProblems(s, this.policy()?.effective ?? null);
    if (
      !allowedLevels(this.policy()?.effective?.maxLevel ?? 'L0').includes(s.level) &&
      !p.some((x) => x.includes('Level'))
    )
      p.push(`Level ${s.level} is above the policy's maximum.`);
    // The engine refuses a question of another programme (gaps round 2); say so before sending when the list told us.
    const qid = s.questionId ?? null;
    const pid = s.programmeId ?? null;
    const owner = qid != null ? this.questionProgrammes().get(qid) : undefined;
    if (qid != null && pid != null && owner !== undefined && owner !== pid)
      p.push(
        owner === null
          ? `Question #${qid} belongs to no programme, so it cannot be researched under programme #${pid}.`
          : `Question #${qid} belongs to programme #${owner}, not programme #${pid}.`,
      );
    return p;
  });
  /** The spec is sendable; ISSUE is typed in the one confirm dialog. */
  readonly canIssue = computed(
    () => !!this.issueSpec() && !this.issueProblems().length && !this.busy(),
  );
  readonly issueMessage = computed(() => {
    const s = this.issueSpec();
    return s ? `${specSummary(s)} The Director's scheduler may start runs under it at once.` : '';
  });

  // ── header, KPIs, rail ──
  readonly eyebrow = computed(() => {
    const p = this.policy();
    return p ? `Governance · policy v${p.policyVersion}` : 'Governance';
  });
  readonly researchState = computed<RkState>(() => {
    const p = this.policy();
    if (!p) return { tone: 'neutral', label: 'Research: not read' };
    if (!p.effective.platformEnabled) return { tone: 'bad', label: 'Research off platform-wide' };
    if (!p.enabled) return { tone: 'neutral', label: 'Research off for this organisation' };
    if (p.paused)
      return { tone: 'warn', label: 'Research paused', hint: p.pausedReason ?? undefined };
    return { tone: 'ok', label: 'Research on' };
  });
  readonly kpis = computed<RkKpi[]>(() => {
    const out: RkKpi[] = [];
    // Engine gaps/ri: every count below is the ENGINE's over the whole filtered list (`totals`), never the page.
    const progs = this.programmesState().data;
    if (progs) {
      const t = progs.totals;
      out.push({
        label: 'Active programmes',
        value: t ? countOf(t.byStatus, 'Active') : null,
        caption: t
          ? `of ${num(t.total)} ${this.progStatus() || this.progSearch().trim() ? 'matching the filter' : 'in all'}`
          : NOT_COUNTED,
        testId: 'ri-programmes-kpi-active-programmes',
      });
    }
    const mans = this.mandatesState().data;
    if (mans) {
      const t = mans.totals;
      out.push(
        {
          label: 'Active mandates',
          value: t ? countOf(t.byStatus, 'Active') : null,
          caption: t
            ? `of ${num(t.total)} ${this.mStatus() ? 'matching the filter' : 'in all'}`
            : NOT_COUNTED,
          testId: 'ri-programmes-kpi-active-mandates',
        },
        {
          label: 'Mandates near budget',
          value: t ? t.activeNearBudget : null,
          caption: t
            ? `active, a dimension ≥ ${Math.round(t.nearBudgetShare * 100)} % spent + reserved`
            : NOT_COUNTED,
          tone: t && t.activeNearBudget > 0 ? 'warn' : undefined,
          testId: 'ri-programmes-kpi-near-budget',
        },
        {
          label: 'Expiring ≤ 7 days',
          value: t ? t.activeExpiringWithin7Days : null,
          caption: t ? `active mandates, counted ${utcStamp(t.computedAtUtc)}` : NOT_COUNTED,
          tone: t && t.activeExpiringWithin7Days > 0 ? 'warn' : undefined,
          testId: 'ri-programmes-kpi-expiring',
        },
      );
    }
    const ids = this.identitiesState().data;
    if (ids)
      out.push({
        label: 'Agent identities active',
        value: `${ids.filter((i) => i.isActive).length} of ${ids.length}`,
        caption: 'service identities agents act as',
      });
    const changes = this.autonomyState().data;
    if (changes) {
      const last = changes[0];
      out.push({
        label: 'Last level change',
        value: last ? age(last.atUtc) : null,
        caption: last
          ? `${riLabel('autonomyChange', last.kind)} ${last.fromLevel} → ${last.toLevel}`
          : 'none recorded',
        tone: last?.kind === 'Demoted' ? 'warn' : undefined,
      });
    }
    return out;
  });
  readonly policyFacts = computed<RkFact[]>(() => {
    const p = this.policy();
    if (!p) return [];
    return [
      {
        label: 'Research',
        value: this.researchState().label,
        state: this.researchState(),
        aside: p.pausedReason ? `“${p.pausedReason}”` : undefined,
        testId: 'ri-programmes-policy-enabled',
      },
      {
        label: 'Maximum level',
        value: levelLabel(p.maxLevel),
        aside: `effective ${levelLabel(p.effective.maxLevel)}`,
      },
      {
        label: 'Allowed instruments',
        value: p.effective.allowedInstruments.length
          ? p.effective.allowedInstruments.join(', ')
          : 'any',
      },
      {
        label: 'Allowed families',
        value: p.effective.allowedFamilies.length ? p.effective.allowedFamilies.join(', ') : 'any',
      },
      {
        label: 'Disabled tools',
        value: p.effective.disabledTools.length ? p.effective.disabledTools.join(', ') : 'none',
      },
      {
        label: 'Daily briefing',
        value: `at ${this.hour(p.briefingLocalHour)} in ${p.briefingTimeZoneId}`,
        testId: 'ri-programmes-policy-briefing',
      },
      {
        label: 'Confirmation threshold',
        value: `deflated significance ≥ ${p.confirmationMinDeflatedSignificance}`,
      },
      {
        label: 'Research-origin risk caps',
        value: `all research strategies ≤ ${p.researchRiskSharePct} % of account risk; ${p.researchInitialLotCap} lot cap for the first ${p.researchInitialLotCapDays} live days; drawdown auto-pause ${p.researchDrawdownAutoPause ? 'on' : 'off'}`,
        wide: true,
        testId: 'ri-programmes-policy-caps',
      },
      {
        label: 'Research deployment',
        value: p.deploymentHalted ? 'Halted — see Autonomous deployment' : 'Running',
        route: [INTEL, 'deployment'],
        testId: 'ri-programmes-policy-deployment',
      },
      { label: 'Transcript retention', value: p.transcriptRetentionDays, unit: 'days' },
      {
        label: 'Switches',
        value: `platform ${p.effective.platformEnabled ? 'on' : 'off'} · organisation ${p.effective.tenantEnabled ? 'on' : 'off'}`,
      },
      {
        label: 'Version',
        value: `policy v${p.policyVersion}`,
        aside: `updated by ${p.updatedBy} ${utcStamp(p.updatedAtUtc)}`,
      },
    ];
  });
  readonly autonomyItems = computed<RkTimelineItem[]>(() => {
    const all = this.autonomyState().data ?? [];
    return (this.showAllAutonomy() ? all : all.slice(0, 15)).map((c) => ({
      id: c.id,
      at: c.atUtc,
      kind: riLabel('autonomyChange', c.kind),
      title: `${c.subject} ${c.subjectKey}: ${c.fromLevel} → ${c.toLevel}`,
      state: riState('autonomyChange', c.kind),
      detail: `${c.reason} · policy v${c.policyVersion}`,
      route:
        c.subject === 'Programme' && /^\d+$/.test(c.subjectKey)
          ? [INTEL, 'programmes', Number(c.subjectKey)]
          : c.subject === 'AgentRole'
            ? [INTEL, 'agents']
            : undefined,
      routeText:
        c.subject === 'Programme'
          ? `Programme #${c.subjectKey}`
          : c.subject === 'AgentRole'
            ? 'Agent activity'
            : undefined,
    }));
  });
  readonly railLinks = computed<RiRelated[]>(() => [
    { kind: 'Deployment', label: 'Autonomous deployment', route: [INTEL, 'deployment'] },
    { kind: 'Agents', label: 'Agent activity', route: [INTEL, 'agents'] },
    { kind: 'Discovery', label: 'Discovery queues', route: ['/strategy-intelligence/discovery'] },
    ...(this.auth.hasPermission('intel.admin')
      ? [{ kind: 'Admin', label: 'Kill switches & tools', route: [INTEL, 'admin'] } as RiRelated]
      : []),
    { kind: 'Quality', label: 'Research performance', route: [INTEL, 'performance'] },
  ]);
  readonly hints = computed<RiHint[]>(() => {
    const p = this.policy();
    const out: RiHint[] = [];
    if (p?.deploymentHalted)
      out.push({
        tone: 'bad',
        text: 'Research deployment is halted: no research strategy goes live until it is resumed.',
      });
    if (p && p.paused)
      out.push({
        tone: 'warn',
        text: `Research is paused${p.pausedReason ? `: “${p.pausedReason}”` : ''}. Runs stop at their next check.`,
      });
    const near = this.mandatesState().data?.totals?.activeNearBudget ?? 0;
    if (near)
      out.push({
        tone: 'warn',
        text: `${count(near, 'active mandate')} ${near === 1 ? 'has' : 'have'} a budget ≥ 80 % used; work under ${near === 1 ? 'it' : 'them'} stops when it runs out.`,
      });
    if (!out.length && p)
      out.push({
        tone: 'ok',
        text: 'Research runs on its own within this policy; nothing here needs you.',
      });
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParams;
    this.progStatus.set(readStr(q, 'status'));
    this.progSearch.set(readStr(q, 'search'));
    this.progPage.set(readInt(q, 'page', 1) ?? 1);
    this.mStatus.set(readStr(q, 'mandateStatus'));
    this.mProgramme.set(readInt(q, 'programmeId'));
    this.mPage.set(readInt(q, 'mandatePage', 1) ?? 1);
    this.destroyRef.onDestroy(() => {
      if (this.programmeTimer) clearTimeout(this.programmeTimer);
      if (this.programmeSearchTimer) clearTimeout(this.programmeSearchTimer);
      if (this.progSearchTimer) clearTimeout(this.progSearchTimer);
      if (this.questionTimer) clearTimeout(this.questionTimer);
    });
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('programmes').subscribe(() => this.quietReload());
      const sub2 = this.activity.changes('mandates').subscribe(() => this.quietReload());
      this.destroyRef.onDestroy(() => {
        sub.unsubscribe();
        sub2.unsubscribe();
      });
    }
  }

  private quietReload(): void {
    if (this.draft() || this.issuing() || this.creating() || this.policyDialog() || this.busy())
      return;
    this.loadAll(true);
  }

  /** Filters and pages in the URL (no history entry). */
  syncUrl(): void {
    const prog = Number(this.mProgramme());
    writeQuery(this.router, this.route, {
      status: this.progStatus() || null,
      search: this.progSearch().trim() || null,
      page: this.progPage() > 1 ? this.progPage() : null,
      mandateStatus: this.mStatus() || null,
      programmeId: Number.isInteger(prog) && prog > 0 ? prog : null,
      mandatePage: this.mPage() > 1 ? this.mPage() : null,
    });
  }

  /** The programme-id filter re-reads after typing stops (no request per keystroke). */
  setProgrammeFilter(v: number | string | null): void {
    this.mProgramme.set(v);
    if (this.programmeTimer) clearTimeout(this.programmeTimer);
    this.programmeTimer = setTimeout(() => {
      this.programmeTimer = null;
      this.mPage.set(1);
      this.loadMandates();
      this.syncUrl();
    }, 400);
  }

  loadAll(quiet = false): void {
    if (!quiet) this.staleMessage.set(null);
    this.loadPolicy(quiet);
    this.loadIdentities(quiet);
    this.loadAutonomy(quiet);
    this.loadProgrammes(quiet);
    this.loadDefinitions(quiet);
    this.loadMandates(quiet);
    if (this.auth.hasPermission('intel.admin'))
      this.api.adminStatus().subscribe({
        next: (r) =>
          this.toolOptions.set(r.status && r.data ? r.data.tools.map((t) => t.name) : []),
        error: () => this.toolOptions.set([]),
      });
  }

  /**
   * One read into one panel. A QUIET read (push / poll) keeps the rows on screen: a failure then shows the
   * "could not refresh" bar instead of replacing the data.
   */
  private read<T>(
    target: WritableSignal<PanelState<T>>,
    source: Observable<ResponseData<T>>,
    what: string,
    quiet: boolean,
    isEmpty?: (d: T) => boolean,
    after?: () => void,
  ): void {
    const had = !!target().data;
    if (!quiet || !had) target.set(LOADING);
    source.subscribe({
      next: (r) => {
        const s = isEmpty ? envelopeState(r, what, isEmpty) : envelopeState(r, what);
        if (quiet && had && s.status !== 'ready' && s.status !== 'empty') {
          this.staleMessage.set(s.message ?? 'The engine did not answer.');
          return;
        }
        target.set(s);
        after?.();
      },
      error: (e: unknown) => {
        const f = failureState<T>(e, what);
        if (quiet && had) {
          this.staleMessage.set(f.message);
          return;
        }
        target.set(f);
      },
    });
  }

  loadPolicy(quiet = false): void {
    this.loading.set(true);
    const had = !!this.policy();
    if (!had) this.policyState.set(LOADING);
    this.api.policy().subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The policy could not be read.');
        if (quiet && had && s.status !== 'ready') {
          this.staleMessage.set(s.message ?? 'The engine did not answer.');
          return;
        }
        this.policyState.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const f = failureState<ResearchPolicy>(e, 'The policy could not be read.');
        if (quiet && had) {
          this.staleMessage.set(f.message);
          return;
        }
        this.policyState.set(f);
      },
    });
  }

  loadIdentities(quiet = false): void {
    this.read(
      this.identitiesState,
      this.api.identities(),
      'The agent identities could not be read.',
      quiet,
    );
  }

  loadAutonomy(quiet = false): void {
    this.read(
      this.autonomyState,
      this.api.autonomyChanges(100),
      'The autonomy history could not be read.',
      quiet,
    );
  }

  /** The programmes list search: re-read 300 ms after typing stops, from page 1. */
  setProgrammeSearch(text: string): void {
    this.progSearch.set(text ?? '');
    if (this.progSearchTimer) clearTimeout(this.progSearchTimer);
    this.progSearchTimer = setTimeout(() => {
      this.progSearchTimer = null;
      this.progPage.set(1);
      this.loadProgrammes();
      this.syncUrl();
    }, 300);
  }

  loadProgrammes(quiet = false): void {
    this.read(
      this.programmesState,
      this.api.programmes({
        status: this.progStatus() || null,
        search: this.progSearch().trim() || null,
        currentPage: this.progPage(),
        itemCountPerPage: PAGE,
      }),
      'The programmes could not be read.',
      quiet,
      pagedEmpty,
    );
  }

  loadDefinitions(quiet = false): void {
    this.read(
      this.definitionsState,
      this.agents.programmeDefinitions(),
      'The built-in programmes could not be read.',
      quiet,
    );
  }

  loadMandates(quiet = false): void {
    const prog = Number(this.mProgramme());
    this.read(
      this.mandatesState,
      this.api.mandates({
        status: this.mStatus() || null,
        programmeId: Number.isInteger(prog) && prog > 0 ? prog : null,
        currentPage: this.mPage(),
        itemCountPerPage: PAGE,
      }),
      'The mandates could not be read.',
      quiet,
      pagedEmpty,
    );
  }

  // ── policy edit (side drawer) ──

  editPolicy(): void {
    const p = this.policy();
    if (p && !this.draft()) this.draft.set(draftFromPolicy(p));
  }

  /**
   * Closing the drawer (Close, Escape, the scrim, Cancel) discards the draft, as Cancel did inline — never while the
   * review dialog is open or a write is in flight.
   */
  cancelPolicyEdit(): void {
    if (this.busy() || this.policyDialog()) return;
    this.draft.set(null);
  }

  patchDraft(p: Partial<PolicyDraft>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  patchNumber(key: (typeof POLICY_FIELDS)[number]['key'], v: unknown): void {
    const d = this.draft();
    if (!d) return;
    const n = v === '' || v === null || v === undefined ? NaN : Number(v);
    this.draft.set({ ...d, numbers: { ...d.numbers, [key]: n } });
  }

  openPolicyDialog(): void {
    this.dialogError.set(null);
    this.policyTyped.set('');
    this.policyDialog.set(true);
  }

  closePolicyDialog(): void {
    if (!this.busy()) this.policyDialog.set(false);
  }

  sendPolicy(reason: string): void {
    const p = this.policy();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api.updatePolicy({ ...this.diff().body, expectedVersion: p.version, reason }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.policyDialog.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          const msg = r.message ?? 'The change was refused.';
          if (isVersionConflict(r.responseCode, msg)) {
            this.policyDialog.set(false);
            this.draft.set(null);
            this.notice.set({
              tone: 'warn',
              text: `The policy changed since this page loaded (${msg}). It was reloaded — check it and try again.`,
            });
            this.loadPolicy();
            return;
          }
          this.dialogError.set(msg);
          return;
        }
        this.policyDialog.set(false);
        this.draft.set(null);
        if (r.data) this.policyState.set({ status: 'ready', data: r.data, message: null });
        this.notice.set({
          tone: 'ok',
          text: r.message && r.message !== 'Successful' ? r.message : 'Policy changed.',
        });
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e).message);
      },
    });
  }

  // ── programmes ──

  sendCreate(): void {
    this.busy.set(true);
    this.api
      .createProgramme({
        name: this.newName().trim(),
        question: this.newQuestion().trim(),
        mandateId: this.newMandateId(),
        watches: watchesOf(this.newWatches()),
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.createConfirm.set(false);
          if (this.written(r, r.data ? `Programme #${r.data.id} created.` : 'Programme created.')) {
            this.creating.set(false);
            this.newName.set('');
            this.newQuestion.set('');
            this.newMandate.set(null);
            this.newWatches.set([]);
            this.loadProgrammes();
          }
        },
        error: (e: unknown) => this.failed(e, () => this.createConfirm.set(false)),
      });
  }

  sendInstall(): void {
    const d = this.installing();
    if (!d) return;
    this.busy.set(true);
    this.agents.installProgramme(d.key).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.installing.set(null);
        if (this.written(r, r.data ? `Installed as programme #${r.data.id}.` : 'Installed.')) {
          this.loadProgrammes();
          this.loadDefinitions();
        }
      },
      error: (e: unknown) => this.failed(e, () => this.installing.set(null)),
    });
  }

  // ── mandates ──

  openIssue(): void {
    const base = defaultSpec(this.policy()?.effective ?? null);
    // The mandate-list programme filter preseeds the programme (the person was looking at that programme's mandates).
    const prog = Number(this.mProgramme());
    const spec: MandateSpec = {
      ...base,
      programmeId: Number.isInteger(prog) && prog > 0 ? prog : (base.programmeId ?? null),
    };
    this.programmeQuery = '';
    this.questionQuery = '';
    this.questionsFor = undefined;
    this.questionProgrammes.set(new Map());
    this.loadProgrammeOptions('');
    this.loadQuestionOptions('', 1, spec.programmeId ?? null);
    this.issueInitial.set(spec);
    this.issueSpec.set(spec);
    this.issuing.set(true);
  }

  /** The form's spec; choosing another programme re-reads the question list for it (the engine filters). */
  onIssueSpec(spec: MandateSpec): void {
    this.issueSpec.set(spec);
    const pid = spec.programmeId ?? null;
    if (this.questionsFor !== undefined && pid !== this.questionsFor) {
      if (this.questionTimer) clearTimeout(this.questionTimer);
      this.questionTimer = null;
      this.loadQuestionOptions(this.questionQuery, 1, pid);
    }
  }

  /**
   * Programme choices: `programmes/list?search=` (name, question or #id; the engine searches), a page of
   * {@link RI_MAX_PAGE_SIZE} at a time — `page` > 1 appends. Labels are the engine's own names; a non-active one says its state.
   */
  loadProgrammeOptions(search: string, page = 1): void {
    const term = search.trim();
    this.programmeQuery = search;
    this.programmePickPage = page;
    if (page === 1) this.programmesNote.set('Loading programmes…');
    this.programmesMore.set(false);
    this.api
      .programmes({ search: term || null, currentPage: page, itemCountPerPage: RI_MAX_PAGE_SIZE })
      .subscribe({
        next: (r) => {
          if (this.programmeQuery !== search || this.programmePickPage !== page) return;
          if (!r.status || !r.data) {
            if (page === 1) this.programmeOptions.set([]);
            this.programmesNote.set(
              `Programmes could not be read: ${r.message ?? 'the engine did not answer'}. You can issue without one.`,
            );
            return;
          }
          const fresh = (r.data.data ?? []).map((p) => ({
            id: p.id,
            label: `#${p.id} ${p.name}${p.status !== 'Active' ? ` · ${riLabel('programme', p.status)}` : ''}`,
          }));
          const rows = page === 1 ? fresh : appendNew(this.programmeOptions(), fresh);
          this.programmeOptions.set(rows);
          const total = r.data.pager?.totalItemCount ?? rows.length;
          this.programmesMore.set(total > rows.length && fresh.length > 0);
          this.programmesNote.set(
            !rows.length
              ? term
                ? `No programme matches “${term}”.`
                : 'No programmes yet.'
              : total > rows.length
                ? `${num(rows.length)} of ${num(total)} programmes listed — show more, or search.`
                : null,
          );
        },
        error: (e: unknown) => {
          if (this.programmeQuery !== search || this.programmePickPage !== page) return;
          if (page === 1) this.programmeOptions.set([]);
          this.programmesNote.set(
            `Programmes could not be read: ${failureState(e, 'The engine did not answer.').message}`,
          );
        },
      });
  }

  /**
   * Question choices: `questions/list?search=&programmeId=` — the chosen programme's own questions (every question
   * when none is chosen), searched by the engine (title or #id), {@link RI_MAX_PAGE_SIZE} a page; `page` > 1 appends.
   */
  loadQuestionOptions(
    search: string,
    page = 1,
    programmeId: number | null = this.issueSpec()?.programmeId ?? null,
  ): void {
    const term = search.trim();
    this.questionQuery = search;
    this.questionPickPage = page;
    this.questionsFor = programmeId;
    if (page === 1) this.questionsNote.set('Loading questions…');
    this.questionsMore.set(false);
    this.memory
      .questions({
        search: term || null,
        programmeId,
        currentPage: page,
        itemCountPerPage: RI_MAX_PAGE_SIZE,
      })
      .subscribe({
        next: (r) => {
          if (
            this.questionQuery !== search ||
            this.questionPickPage !== page ||
            this.questionsFor !== programmeId
          )
            return;
          if (!r.status || !r.data) {
            if (page === 1) this.questionOptions.set([]);
            this.questionsNote.set(
              `Questions could not be read: ${r.message ?? 'the engine did not answer'}.`,
            );
            return;
          }
          const data = r.data.data ?? [];
          // Kept across reads while the form is open: a chosen question stays known after the list is re-scoped.
          const owners = new Map<number, number | null>(this.questionProgrammes());
          for (const q of data)
            if (q.programmeId !== undefined) owners.set(q.id, q.programmeId ?? null);
          this.questionProgrammes.set(owners);
          const fresh = data.map((q) => ({
            id: q.id,
            label:
              `#${q.id} ${q.title} · ${riLabel('question', q.status)}` +
              (programmeId == null && q.programmeId ? ` · programme #${q.programmeId}` : '') +
              (q.sealedForEvaluation ? ' · sealed for evaluation' : ''),
          }));
          const rows = page === 1 ? fresh : appendNew(this.questionOptions(), fresh);
          this.questionOptions.set(rows);
          const total = r.data.pager?.totalItemCount ?? rows.length;
          this.questionsMore.set(total > rows.length && fresh.length > 0);
          const scope = programmeId != null ? ` of programme #${programmeId}` : '';
          this.questionsNote.set(
            !rows.length
              ? term
                ? `No question${scope} matches “${term}”.`
                : programmeId != null
                  ? `Programme #${programmeId} has no questions you can see yet.`
                  : 'No questions yet.'
              : total > rows.length
                ? `${num(rows.length)} of ${num(total)} questions${scope} listed — show more, or narrow them with the search.`
                : programmeId != null
                  ? `The questions of programme #${programmeId}.`
                  : null,
          );
        },
        error: (e: unknown) => {
          if (
            this.questionQuery !== search ||
            this.questionPickPage !== page ||
            this.questionsFor !== programmeId
          )
            return;
          if (page === 1) this.questionOptions.set([]);
          this.questionsNote.set(
            `Questions could not be read: ${failureState(e, 'The engine did not answer.').message}`,
          );
        },
      });
  }

  /** The programme search re-reads after typing stops (no request per keystroke). */
  searchProgrammes(text: string): void {
    if (this.programmeSearchTimer) clearTimeout(this.programmeSearchTimer);
    this.programmeSearchTimer = setTimeout(() => {
      this.programmeSearchTimer = null;
      this.loadProgrammeOptions(text);
    }, 400);
  }

  /** The question search re-reads after typing stops (no request per keystroke). */
  searchQuestions(text: string): void {
    if (this.questionTimer) clearTimeout(this.questionTimer);
    this.questionTimer = setTimeout(() => {
      this.questionTimer = null;
      this.loadQuestionOptions(text);
    }, 400);
  }

  sendIssue(): void {
    const spec = this.issueSpec();
    if (!spec) return;
    this.busy.set(true);
    this.api.issueMandate({ spec }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (this.written(r, r.data ? `Mandate #${r.data.id} issued.` : 'Mandate issued.')) {
          this.issuing.set(false);
          this.loadMandates();
        }
      },
      error: (e: unknown) => this.failed(e, () => undefined),
    });
  }

  /** Shows the answer of a write; true when it was applied. */
  private written(r: ResponseData<unknown>, okText: string): boolean {
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return false;
    }
    if (!r.status) {
      this.notice.set({ tone: 'bad', text: r.message ?? 'The change was refused.' });
      return false;
    }
    this.notice.set({
      tone: 'ok',
      text: r.message && r.message !== 'Successful' ? r.message : okText,
    });
    return true;
  }

  private failed(e: unknown, close: () => void): void {
    this.busy.set(false);
    close();
    this.notice.set({ tone: 'bad', text: writeFailure(e).message });
  }

  // ── view helpers ──

  stored(p: ResearchPolicy, key: string): number | null {
    const v = (p as unknown as Record<string, unknown>)[key];
    return typeof v === 'number' ? v : null;
  }
  /** The platform-bounded value; settings the platform does not bound (briefing, RI-7 caps) are effective as stored. */
  effective(p: ResearchPolicy, key: string): number | null {
    const e = p.effective as unknown as Record<string, unknown>;
    if (!(key in e)) return this.stored(p, key);
    const v = e[key];
    return typeof v === 'number' ? v : null;
  }
  hour(h: number | null | undefined): string {
    return h === null || h === undefined ? '—' : `${String(h).padStart(2, '0')}:00`;
  }
  stateLines(p: ResearchProgramme): string[] {
    return programmeState(p);
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  label(kind: RiStateKind, v: string): string {
    return riLabel(kind, v);
  }
  programmeChip(p: ResearchProgramme): RkState {
    if (p.pausedAtUtc && p.status !== 'Closed') return { tone: 'warn', label: 'Paused' };
    return riState('programme', p.status);
  }
  mandateChip(s: string): RkState {
    return riState('mandate', s);
  }
  toneOf(t: string): RkTone {
    return rkToneOf(t);
  }
  watchCount(p: ResearchProgramme): number {
    return parseWatches(p.watchesJson).length;
  }
  /** "in 5 d" / "expired" beside an expiry. */
  until(iso: string): string {
    const ms = new Date(iso).getTime() - Date.now();
    if (Number.isNaN(ms)) return '';
    if (ms <= 0) return 'expired';
    const d = Math.ceil(ms / 86_400_000);
    return d <= 1 ? 'within a day' : `in ${d} d`;
  }
  fmt(v: number | null): string {
    return v === null ? '—' : v < 1 && v > 0 ? String(v) : compactNumber(v);
  }
  summary(m: ResearchMandate): { text: string; tone: string } {
    return budgetSummary(m);
  }
}

/** The next page's options after the ones listed (a row the engine sends twice — new rows shift pages — is kept once). */
function appendNew(listed: readonly RiPickOption[], next: readonly RiPickOption[]): RiPickOption[] {
  const seen = new Set(listed.map((o) => o.id));
  return [...listed, ...next.filter((o) => !seen.has(o.id))];
}
