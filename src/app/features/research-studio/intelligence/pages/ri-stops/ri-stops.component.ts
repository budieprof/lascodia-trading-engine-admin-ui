import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';

import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { INTEL, riRef } from '../../model/ri-links';
import { typedMatches } from '../../model/ri-logic';
import { riState } from '../../model/ri-states';
import {
  conclusionView,
  emptyEventDraft,
  eventBody,
  eventProblems,
  words,
  writeReasonProblem,
  type ReopenEventDraft,
} from '../../model/ri-stopping';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import {
  attention,
  fieldFilled,
  kindFields,
  newest,
  otherFields,
  type EventField,
} from '../../model/ri-view-stops';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import { countOf, type RiPage, type StopTotals } from '../../types/ri-totals.types';
import {
  REOPEN_EVENT_KINDS,
  STOP_SITUATIONS,
  STOP_STATUSES,
  type ReopenProcessResult,
  type ResearchStopSuite,
  type ResearchStopSummary,
  type ResearchStopTable,
  type T14Readiness,
} from '../../types/ri-stopping.types';

const EVENT_WORD = 'REOPEN';
const PAGE = 50;

const FIELD_LABEL: Record<EventField, string> = {
  materialDifference: 'Material difference',
  mechanism: 'Mechanism',
  registrationId: 'Registration id',
  assumption: 'Assumption',
  newIndependentEvents: 'New independent events',
  capability: 'Capability',
  correctedEvidence: 'Corrected evidence',
  succeeded: 'Succeeded',
  detail: 'Detail',
};

/**
 * RI-10 scoped stops (FR-29): every stop with its SCIENTIFIC conclusion apart from the OPERATIONAL reason (an operational
 * stop is "not assessed"), the narrowest conclusion, the action, the reopen trigger, status, last event and when it
 * stopped; the T14 readiness (what prevents the thinning control from running) and, as reference, the engine's seven-row
 * stop table and the stop / reopen exit suite. All `intel.read`. Posting a reopening event (`POST stops/events`) is an
 * optional `intel.admin` override confirmed with the typed word REOPEN and a reason (engine gaps/ri records it with the poster)
 * (release fix 2026-12-22); the engine refuses it `-11` while stopping is off. Observer view: the loop never waits.
 */
@Component({
  selector: 'app-ri-stops',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPagerComponent,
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
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 10px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .filters .input {
        width: auto;
        min-width: 0;
        max-width: 100%;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .clamp {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .w-stop {
        min-width: 160px;
      }
      .w-text {
        min-width: 220px;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .verdict {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: center;
        margin: 0 0 8px;
      }
      .ref-facts {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0 0 8px;
      }
      details.rules > summary {
        cursor: pointer;
        color: var(--accent);
        font-weight: 600;
      }
      .form {
        display: grid;
        gap: 10px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
        gap: 8px 12px;
      }
      .grid label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        font-size: 12px;
      }
      .grid label.check {
        flex-direction: row;
        align-items: center;
        gap: 6px;
      }
      .grid .wide {
        grid-column: 1 / -1;
      }
      .hint {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .woken {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-left: 4px;
      }
      .mono {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
      }
      .needs {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Stopping"
      title="Stops & reopening"
      [kpis]="kpis()"
      kpiLabel="Stops at a glance"
      [asOf]="readAt()"
      [source]="sourceText()"
      testId="ri-stops-page"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="refreshAll()" />
        @if (canAdmin) {
          <button
            type="button"
            class="btn btn-sm"
            [attr.aria-expanded]="formOpen()"
            aria-controls="ri-stops-event"
            data-testid="ri-stops-event-open"
            (click)="formOpen.set(!formOpen())"
          >
            {{ formOpen() ? 'Close the event form' : 'Post a reopening event…' }}
          </button>
        }
      </ng-container>
      <p rkLede class="lede" role="note">
        Why the work stopped is kept apart from what was concluded: a budget, a revoked mandate or a
        failure is never a rejection. Each stop names the condition that would reopen it — research
        reopens on its own; nothing here waits for you.
      </p>

      <app-ri-stale
        [message]="refreshError()"
        [readAt]="readAt()"
        (retry)="load()"
        testId="ri-stops-stale"
      />

      <rk-section
        title="Stops"
        [count]="total()"
        countNoun="stops visible to you"
        hint="Newest first. The scientific conclusion and the operational reason are separate columns."
        [flush]="rows().length > 0"
        testId="ri-stops-list"
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter stops">
          <label>
            Investigation id
            <input
              class="input"
              name="inv"
              inputmode="numeric"
              size="8"
              [(ngModel)]="investigation"
              data-testid="ri-stops-investigation"
            />
          </label>
          <label>
            Situation
            <select
              class="input"
              name="sit"
              [(ngModel)]="situation"
              data-testid="ri-stops-situation"
            >
              <option value="">Any</option>
              @for (s of situations; track s) {
                <option [value]="s">{{ label('situation', s) }}</option>
              }
            </select>
          </label>
          <label>
            Status
            <select class="input" name="st" [(ngModel)]="status" data-testid="ri-stops-status">
              <option value="">Any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ label('stop', s) }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
          @if (problem()) {
            <span class="small bad" role="alert">{{ problem() }}</span>
          }
        </form>

        @if (stops().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" label="Loading the stops…" />
        } @else if (!rows().length) {
          <rk-state
            [panel]="stops()"
            [title]="stops().status === 'notFound' ? 'Hidden from you or does not exist' : null"
            emptyText="No stop recorded. The loop writes one whenever a line of research stops."
            (retry)="load()"
          />
        } @else {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Stops table">
            <table class="rk-table" data-testid="ri-stops-table">
              <caption class="sr-only"> Stops, newest first </caption>
              <thead>
                <tr>
                  <th scope="col" class="w-stop">Stop</th>
                  <th scope="col" class="w-text">Scientific conclusion</th>
                  <th scope="col">Operational reason</th>
                  <th scope="col">Action</th>
                  <th scope="col" class="w-text">Reopen when</th>
                  <th scope="col">Status · last event</th>
                  <th scope="col">Stopped (UTC)</th>
                  <th scope="col">Related</th>
                </tr>
              </thead>
              <tbody>
                @for (s of rows(); track s.id) {
                  @let c = view(s);
                  <tr [attr.data-testid]="'ri-stop-row-' + s.id">
                    <th scope="row">
                      <a [routerLink]="[intel, 'stops', s.id]"
                        >#{{ s.id }} {{ words(s.situation) }}</a
                      >
                      @if (s.key) {
                        <div class="cell-sub"
                          ><code>{{ s.key }}</code></div
                        >
                      }
                    </th>
                    <td [attr.data-testid]="'ri-stop-conclusion-' + s.id">
                      <rk-chip
                        [tone]="state('conclusion', s.conclusion).tone"
                        [label]="c.scientific"
                        size="sm"
                      />
                      @if (c.narrowest) {
                        <div class="cell-sub clamp" [attr.title]="c.narrowest">
                          {{ c.narrowest }}
                        </div>
                      }
                    </td>
                    <td [attr.data-testid]="'ri-stop-operational-' + s.id">
                      @if (c.operational) {
                        <rk-chip
                          [tone]="state('operational', s.operationalReason).tone"
                          [label]="c.operational"
                          size="sm"
                        />
                      } @else {
                        <span class="muted" title="A scientific stop: the evidence decided it"
                          >—</span
                        >
                      }
                    </td>
                    <td>
                      <rk-chip [state]="state('stopAction', s.action)" size="sm" />
                    </td>
                    <td>
                      <div class="chips">
                        <rk-chip kind="fact" [label]="words(s.triggerKind)" size="sm" />
                      </div>
                      <div class="cell-sub clamp" [attr.title]="s.triggerText">
                        {{ s.triggerText }}
                      </div>
                    </td>
                    <td>
                      <rk-chip [state]="state('stop', s.status)" size="sm" />
                      <div class="cell-sub">
                        @if (s.lastEventKey) {
                          @if (refRoute(s.lastEventKey); as r) {
                            <a class="mono" [routerLink]="r">{{ s.lastEventKey }}</a>
                          } @else {
                            <code>{{ s.lastEventKey }}</code>
                          }
                          {{ s.lastEventAtUtc ? stamp(s.lastEventAtUtc) : '' }}
                        } @else {
                          no event yet
                        }
                      </div>
                      @if (s.reopenedInvestigationId) {
                        <div class="cell-sub">
                          reopened
                          <app-ri-ref kind="investigation" [id]="s.reopenedInvestigationId" />
                        </div>
                      }
                    </td>
                    <td class="num">{{ stamp(s.stoppedAtUtc) }}</td>
                    <td>
                      <div class="chips">
                        @if (s.investigationId) {
                          <app-ri-ref kind="investigation" [id]="s.investigationId" />
                        }
                        @if (s.questionId) {
                          <app-ri-ref kind="question" [id]="s.questionId" />
                        }
                        @if (s.findingId) {
                          <app-ri-ref kind="finding" [id]="s.findingId" />
                        }
                        @if (s.designRecordId) {
                          <app-ri-ref kind="design" [id]="s.designRecordId" />
                        }
                        @if (s.programmeId) {
                          <app-ri-ref kind="programme" [id]="s.programmeId" />
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter>
          @if (rows().length) {
            <app-ri-pager
              [page]="page()"
              [size]="pageSize"
              [shown]="rows().length"
              [total]="total()"
              [busy]="loading()"
              label="Stop pages"
              testId="ri-stops-pager"
              (go)="goPage($event)"
            />
          }
        </div>
      </rk-section>

      @if (canAdmin && formOpen()) {
        <rk-section
          title="Post a reopening event"
          hint="An optional override for a kind no source reports (an assumption change, a verified repair, a restored tool). The engine evaluates it only against the active stops it touches; a replayed key does nothing."
          testId="ri-stops-event"
        >
          <form
            id="ri-stops-event"
            class="form"
            (ngSubmit)="review()"
            data-testid="ri-stops-event-form"
            aria-label="Post a reopening event"
          >
            <div class="grid">
              <label>
                Key
                <input
                  class="input"
                  name="key"
                  maxlength="200"
                  [(ngModel)]="draft.key"
                  data-testid="ri-ev-key"
                />
              </label>
              <label>
                Kind
                <select class="input" name="kind" [(ngModel)]="draft.kind" data-testid="ri-ev-kind">
                  @for (k of eventKinds; track k) {
                    <option [value]="k">{{ words(k) }}</option>
                  }
                </select>
              </label>
              <label>
                Subject ref
                <input
                  class="input"
                  name="subject"
                  maxlength="400"
                  [(ngModel)]="draft.subjectRef"
                  data-testid="ri-ev-subject"
                />
              </label>
              <label>
                Touches (one ref per line)
                <textarea
                  class="input"
                  name="touches"
                  rows="2"
                  [(ngModel)]="draft.touches"
                  data-testid="ri-ev-touches"
                ></textarea>
              </label>
            </div>
            <p class="hint" data-testid="ri-ev-kind-hint">
              Fields a {{ words(draft.kind) }} event usually carries — the rest stay under “Other
              fields”; the engine’s rules decide.
            </p>
            <div class="grid">
              @for (f of shownFields(); track f) {
                <ng-container
                  [ngTemplateOutlet]="field"
                  [ngTemplateOutletContext]="{ $implicit: f }"
                />
              }
            </div>
            @if (hiddenFields().length) {
              <details>
                <summary>Other fields ({{ hiddenFields().length }})</summary>
                <div class="grid">
                  @for (f of hiddenFields(); track f) {
                    <ng-container
                      [ngTemplateOutlet]="field"
                      [ngTemplateOutletContext]="{ $implicit: f }"
                    />
                  }
                </div>
              </details>
            }
            @for (p of formProblems(); track p) {
              <p class="small bad" role="alert">{{ p }}</p>
            }
            <div class="row">
              <button type="submit" class="btn btn-sm btn-primary" data-testid="ri-ev-review">
                Review…
              </button>
            </div>
          </form>
        </rk-section>
      } @else if (!canAdmin) {
        <p class="needs" data-testid="ri-stops-event-needs">
          Posting a reopening event is an optional override that needs <code>intel.admin</code>;
          stops reopen on their own when a source reports a matching event.
        </p>
      }
      @if (notice(); as n) {
        <p
          class="notice"
          [class]="'notice notice--' + n.tone"
          role="status"
          data-testid="ri-ev-notice"
        >
          <span>{{ n.text }}</span>
          @if (n.woken?.length) {
            <span class="woken">
              Woke
              @for (w of n.woken; track w) {
                <app-ri-ref kind="investigation" [id]="w" />
              }
            </span>
          }
        </p>
      }

      <rk-section
        title="T14 thinning control readiness"
        hint="What the outcome-blind thinning control needs before a frozen amendment of the design may be registered."
        [tone]="readiness().data && !readiness().data!.canExecute ? 'warn' : null"
        testId="ri-stops-t14"
      >
        @if (readiness().status === 'loading') {
          <rk-skeleton shape="table" [count]="3" label="Loading the T14 readiness…" />
        } @else {
          <rk-state [panel]="readiness()" (retry)="loadRules()" [compact]="true" />
        }
        @if (readiness().data; as r) {
          <p class="verdict">
            <rk-chip
              [tone]="r.canExecute ? 'ok' : 'warn'"
              [label]="r.canExecute ? 'Can execute' : 'Prevented'"
            />
            <span>{{
              r.canExecute
                ? 'Every input exists: a frozen amendment of the design may be registered.'
                : 'Execution is prevented by the missing evidence below.'
            }}</span>
          </p>
          @if (r.explanation) {
            <p class="hint" data-testid="ri-stops-t14-explanation">{{ r.explanation }}</p>
          }
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="T14 evidence table">
            <table class="rk-table">
              <caption class="sr-only"> Evidence the T14 control needs </caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Available</th>
                  <th scope="col">Needed</th>
                  <th scope="col">Have</th>
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                @for (e of r.evidence; track e.item) {
                  <tr>
                    <th scope="row">{{ e.item }}</th>
                    <td>
                      <rk-chip
                        [tone]="e.available ? 'ok' : 'bad'"
                        [label]="e.available ? 'available' : 'missing'"
                        size="sm"
                      />
                    </td>
                    <td>{{ e.needed }}</td>
                    <td>{{ e.have }}</td>
                    <td class="muted">{{ e.why }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5" class="muted">No evidence item listed.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @for (v of r.planViolations; track v) {
            <p class="small bad">{{ v }}</p>
          }
          <p class="hint">
            Plan
            <rk-chip kind="fact" key="digest" [label]="sha(r.planDigest)" [mono]="true" size="sm" />
          </p>
        }
      </rk-section>

      <rk-section
        title="Rules (reference)"
        hint="The engine's stop table and the stop / reopen exit suite — the same for every stop."
        testId="ri-stops-rules"
      >
        <details class="rules" [open]="rulesOpen()" (toggle)="onRulesToggle($event)">
          <summary>
            The seven stop situations{{
              table().data ? ' · rules ' + table().data!.rulesVersion : ''
            }}
          </summary>
          <rk-state [panel]="table()" (retry)="loadRules()" [compact]="true" />
          @if (table().data; as t) {
            <div class="ref-facts">
              <rk-chip kind="fact" key="rules" [label]="t.rulesVersion" [mono]="true" size="sm" />
              <rk-chip
                kind="fact"
                key="reopen rules"
                [label]="t.reopenRulesVersion"
                [mono]="true"
                size="sm"
              />
              <rk-chip kind="fact" key="table" [label]="t.version" [mono]="true" size="sm" />
            </div>
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Stop table">
              <table class="rk-table">
                <caption class="sr-only">
                  The seven stop situations, their conclusion, action and reopen trigger
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Situation</th>
                    <th scope="col">Conclusion and action</th>
                    <th scope="col">Trigger for further work</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of t.rows; track r.situation) {
                    <tr>
                      <th scope="row">{{ words(r.situation) }}</th>
                      <td>{{ r.conclusionAndAction }}</td>
                      <td>{{ r.triggerForFurtherWork }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          <rk-state [panel]="suite()" (retry)="loadRules()" [compact]="true" />
          @if (suite().data; as s) {
            <p class="hint" data-testid="ri-stops-suite">
              Exit suite <strong>{{ s.suite }}</strong> v{{ s.version }}: {{ s.pairs }} pair(s) ({{
                pairsText(s)
              }}), frozen {{ s.frozenOn }}, target {{ s.target }} — {{ s.exitCriterion }} ·
              <rk-chip kind="fact" key="digest" [label]="sha(s.digest)" [mono]="true" size="sm" />
            </p>
          }
        </details>
      </rk-section>
    </rk-page-shell>

    <ng-template #field let-f>
      @switch (f) {
        @case ('materialDifference') {
          <label class="wide">
            {{ labelOf(f) }}
            <textarea
              class="input"
              name="md"
              rows="2"
              maxlength="2000"
              [(ngModel)]="draft.materialDifference"
              data-testid="ri-ev-material"
            ></textarea>
          </label>
        }
        @case ('mechanism') {
          <label>
            {{ labelOf(f) }}
            <input
              class="input"
              name="mech"
              maxlength="1000"
              [(ngModel)]="draft.mechanism"
              data-testid="ri-ev-mechanism"
            />
          </label>
        }
        @case ('registrationId') {
          <label>
            {{ labelOf(f) }}
            <input
              class="input"
              name="reg"
              inputmode="numeric"
              [(ngModel)]="draft.registrationId"
              data-testid="ri-ev-registration"
            />
          </label>
        }
        @case ('assumption') {
          <label>
            {{ labelOf(f) }}
            <input
              class="input"
              name="assumption"
              maxlength="400"
              [(ngModel)]="draft.assumption"
              data-testid="ri-ev-assumption"
            />
          </label>
        }
        @case ('newIndependentEvents') {
          <label>
            {{ labelOf(f) }}
            <input
              class="input"
              name="nie"
              inputmode="numeric"
              [(ngModel)]="draft.newIndependentEvents"
              data-testid="ri-ev-new-events"
            />
          </label>
        }
        @case ('capability') {
          <label>
            {{ labelOf(f) }}
            <input
              class="input"
              name="cap"
              maxlength="120"
              [(ngModel)]="draft.capability"
              data-testid="ri-ev-capability"
            />
          </label>
        }
        @case ('correctedEvidence') {
          <label class="check"
            ><input
              type="checkbox"
              name="ce"
              [(ngModel)]="draft.correctedEvidence"
              data-testid="ri-ev-corrected"
            />
            {{ labelOf(f) }}</label
          >
        }
        @case ('succeeded') {
          <label class="check"
            ><input
              type="checkbox"
              name="ok"
              [(ngModel)]="draft.succeeded"
              data-testid="ri-ev-succeeded"
            />
            {{ labelOf(f) }}</label
          >
        }
        @case ('detail') {
          <label class="wide">
            {{ labelOf(f) }}
            <input
              class="input"
              name="detail"
              maxlength="2000"
              [(ngModel)]="draft.detail"
              data-testid="ri-ev-detail"
            />
          </label>
        }
      }
    </ng-template>

    <app-confirm-dialog
      [open]="confirming()"
      title="Post this reopening event?"
      message="Every active stop that depends on what it touches is evaluated now; a met condition wakes its question once. Your reason is recorded on every stop it evaluates and in the history."
      confirmLabel="Post event"
      [confirmDisabled]="!canPost()"
      [loading]="busy()"
      (confirm)="post()"
      (cancelled)="closeConfirm()"
    >
      <div data-testid="ri-ev-confirm">
        <p class="small" data-testid="ri-ev-summary">
          <code>api:{{ draft.key.trim() }}</code> · {{ words(draft.kind) }} ·
          {{ draft.subjectRef.trim() }}
        </p>
        <p class="small muted">
          What changes: matching stops may reopen (once, ever) or be invalidated. What does not:
          stops it does not touch, and a key already processed. Cannot be undone.
        </p>
        <label class="field">
          Reason (recorded with who posted it)
          <textarea
            class="input"
            rows="2"
            maxlength="1000"
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event)"
            name="reason"
            data-testid="ri-ev-reason"
          ></textarea>
        </label>
        @if (reasonShown() && reasonProblem()) {
          <p class="small bad" data-testid="ri-ev-reason-problem">{{ reasonProblem() }}</p>
        }
        <app-typed-confirm [word]="word" [(typed)]="typed" />
        @if (typedWrong()) {
          <p class="small bad">Type {{ word }} to confirm.</p>
        }
        @if (error()) {
          <p class="small bad" role="alert" data-testid="ri-ev-error">{{ error() }}</p>
        }
      </div>
    </app-confirm-dialog>
  `,
})
export class RiStopsPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly situations = STOP_SITUATIONS;
  readonly statuses = STOP_STATUSES;
  readonly eventKinds = REOPEN_EVENT_KINDS;
  readonly words = words;
  readonly word = EVENT_WORD;
  /** The label of a form field (the `#field` template's context is untyped, so it goes through here). */
  labelOf(f: EventField): string {
    return FIELD_LABEL[f];
  }
  readonly pageSize = PAGE;
  readonly state = riState;

  investigation = '';
  situation = '';
  status = '';
  draft: ReopenEventDraft = emptyEventDraft();

  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly stops = signal<PanelState<RiPage<ResearchStopSummary, StopTotals>>>(LOADING);
  readonly table = signal<PanelState<ResearchStopTable>>(LOADING);
  readonly suite = signal<PanelState<ResearchStopSuite>>(LOADING);
  readonly readiness = signal<PanelState<T14Readiness>>(LOADING);
  readonly rulesOpen = signal(false);
  readonly formOpen = signal(false);
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  /** The person's reason for the event (engine gaps/ri: stored per processed-event row and in the history). */
  readonly reason = signal('');
  readonly reasonProblem = computed(() => writeReasonProblem(this.reason()));
  /** The reason's problem is shown only once something has been typed (no error before typing). */
  readonly reasonShown = computed(() => this.reason().trim() !== '');
  readonly notice = signal<{
    tone: 'ok' | 'warn' | 'bad';
    text: string;
    woken?: number[];
  } | null>(null);

  readonly rows = computed(() => this.stops().data?.data ?? []);
  readonly total = computed(() => this.stops().data?.pager?.totalItemCount ?? null);
  readonly typedOk = computed(() => typedMatches(this.typed(), EVENT_WORD));
  readonly typedWrong = computed(() => this.typed().trim() !== '' && !this.typedOk());

  /** KPIs over EVERY stop that matches the filters — the engine's totals (gaps/ri), never the rows shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (!this.stops().data) return [];
    const t = this.stops().data?.totals ?? null;
    const over = t ? 'visible to you, all pages' : 'not counted by the engine';
    return [
      {
        label: 'Stops',
        value: this.total(),
        caption: 'visible to you (hidden research is in no total)',
      },
      { label: 'In force', value: t ? countOf(t.byStatus, 'Active') : null, caption: over },
      { label: 'Reopened', value: t ? countOf(t.byStatus, 'Reopened') : null, caption: over },
      {
        label: 'Awaiting authority',
        value: t ? t.awaitingAuthority : null,
        caption: t ? 'condition met, no valid mandate yet' : over,
        tone: attention(t?.awaitingAuthority ?? 0),
        route: t?.awaitingAuthority ? [INTEL, 'stops'] : undefined,
        testId: 'ri-stops-kpi-authority',
      },
      {
        label: 'Operational',
        value: t ? t.operational : null,
        caption: `not assessed — never a rejection · ${over}`,
        tone: attention(t?.operational ?? 0),
      },
      {
        label: 'Scientific',
        value: t ? t.scientific : null,
        caption: `the evidence decided · ${over}`,
      },
      {
        label: 'Waiting',
        value: t ? countOf(t.byAction, 'Waiting') : null,
        caption: `action Waiting · ${over}`,
      },
    ];
  });

  readonly sourceText = computed(() => {
    const rows = this.rows();
    const last = newest(rows.flatMap((r) => [r.stoppedAtUtc, r.lastEventAtUtc]));
    return last ? `engine stops · newest activity ${utcStamp(last)}` : 'engine stops';
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParams ?? {};
    const inv = readInt(qp, 'investigationId');
    if (inv) this.investigation = String(inv);
    this.situation = readStr(qp, 'situation');
    this.status = readStr(qp, 'status');
    this.page.set(readInt(qp, 'page', 1) ?? 1);
    this.load();
    this.loadRules();
    if (this.activity) {
      const sub = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  /** The form fields for the chosen kind, plus any other field that already holds a value. */
  shownFields(): EventField[] {
    const k = this.draft.kind;
    return [...kindFields(k), ...otherFields(k).filter((f) => fieldFilled(this.draft, f))];
  }

  hiddenFields(): EventField[] {
    return otherFields(this.draft.kind).filter((f) => !fieldFilled(this.draft, f));
  }

  label(kind: 'situation' | 'stop', v: string): string {
    return riState(kind, v).label;
  }

  view(s: ResearchStopSummary) {
    return conclusionView(s);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  /** A reference key's console route (null = no page for it; never guessed). */
  refRoute(ref: string) {
    return riRef(ref)?.route ?? null;
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  pairsText(s: ResearchStopSuite): string {
    return Object.entries(s.pairsBySituation ?? {})
      .map(([k, n]) => `${words(k)} ${n}`)
      .join(', ');
  }

  onRulesToggle(e: Event): void {
    this.rulesOpen.set((e.target as HTMLDetailsElement).open);
  }

  canPost(): boolean {
    return (
      this.typedOk() &&
      !this.busy() &&
      eventProblems(this.draft).length === 0 &&
      !this.reasonProblem()
    );
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  goPage(p: number): void {
    this.page.set(p);
    this.load();
  }

  refreshAll(): void {
    this.load(!!this.stops().data);
    this.loadRules();
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    if (this.router && this.route) {
      writeQuery(this.router, this.route, {
        investigationId: t || null,
        situation: this.situation || null,
        status: this.status || null,
        page: this.page() > 1 ? this.page() : null,
      });
    }
    if (!quiet || !this.stops().data) this.stops.set(LOADING);
    this.loading.set(true);
    this.api
      .stops({
        investigationId: t ? Number(t) : null,
        situation: this.situation || null,
        status: this.status || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(r, 'The engine refused the stops.', (d) => !d?.data?.length);
          if (quiet && this.stops().data && s.status !== 'ready' && s.status !== 'empty') {
            this.refreshError.set(s.message ?? 'The engine refused the stops.');
            return;
          }
          this.refreshError.set(null);
          this.stops.set(s);
          this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
        },
        error: (e) => {
          this.loading.set(false);
          const s = failureState<RiPage<ResearchStopSummary, StopTotals>>(
            e,
            'Could not load the stops.',
          );
          if (quiet && this.stops().data) {
            this.refreshError.set(s.message);
            return;
          }
          this.stops.set(s);
        },
      });
  }

  loadRules(): void {
    this.api.table().subscribe({
      next: (r) => this.table.set(envelopeState(r, 'The engine refused the stop table.')),
      error: (e) => this.table.set(failureState(e, 'Could not load the stop table.')),
    });
    this.api.suite().subscribe({
      next: (r) => this.suite.set(envelopeState(r, 'The engine refused the suite.')),
      error: (e) => this.suite.set(failureState(e, 'Could not load the suite.')),
    });
    this.api.t14Readiness().subscribe({
      next: (r) => this.readiness.set(envelopeState(r, 'The engine refused the T14 readiness.')),
      error: (e) => this.readiness.set(failureState(e, 'Could not load the T14 readiness.')),
    });
  }

  review(): void {
    const p = eventProblems(this.draft);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.reason.set('');
    this.error.set(null);
    this.confirming.set(true);
  }

  closeConfirm(): void {
    if (this.busy()) return;
    this.confirming.set(false);
    this.typed.set('');
  }

  post(): void {
    if (!this.canPost()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.postEvent(eventBody(this.draft, this.reason())).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status && r.data) {
          const d: ReopenProcessResult = r.data;
          this.confirming.set(false);
          this.typed.set('');
          this.reason.set('');
          this.draft = emptyEventDraft();
          this.notice.set({
            tone: 'ok',
            text: `Evaluated ${d.evaluated} stop(s): ${d.reopened} reopened, ${d.invalidated} invalidated, ${d.replayed} replayed, ${d.noAuthority} waiting for authority.`,
            woken: d.wokenInvestigationIds ?? [],
          });
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.confirming.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else if (r?.responseCode === '-11') {
          this.error.set(
            r.message ||
              'Refused: research stopping is switched off (ResearchStoppingOptions:Enabled).',
          );
        } else {
          this.error.set(r?.message || 'The engine refused the event.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the event.').message);
      },
    });
  }
}
