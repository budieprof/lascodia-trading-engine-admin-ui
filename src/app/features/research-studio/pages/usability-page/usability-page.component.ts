import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  num,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import {
  elapsedOnlyText,
  pseudonymProblem,
  sessionDurationText,
  sessionTotalText,
  taskTone,
  withinTargetText,
} from '../../model/ops-logic';
import { formatUtc } from '../../model/studio-format';
import { StudioOpsApiService } from '../../services/studio-ops-api.service';
import {
  USABILITY_MARKS,
  USABILITY_TASKS,
  type UsabilityMark,
  type UsabilitySessionReport,
  type UsabilitySessionSummary,
  type UsabilityTaskReport,
} from '../../types/ops.types';
import type { PagedData } from '@core/api/api.types';
import { StudioUtcPipe } from '../../components/studio-pipes';

const MARK_LABEL: Record<UsabilityMark, string> = {
  started: 'Started',
  completed: 'Completed',
  mistake: 'Mistake',
  assisted: 'Assisted',
  abandoned: 'Abandoned',
  accessibility: 'Accessibility note',
};
/** The key that sends each mark (shown on its button). */
const MARK_KEY_OF: Record<UsabilityMark, string> = {
  started: 'S',
  completed: 'C',
  mistake: 'M',
  assisted: 'A',
  abandoned: 'X',
  accessibility: 'N',
};
/** Single-key shortcuts while the marking panel has focus (documented on the page). */
const MARK_KEYS: Record<string, UsabilityMark> = {
  s: 'started',
  c: 'completed',
  m: 'mistake',
  a: 'assisted',
  x: 'abandoned',
  n: 'accessibility',
};

/**
 * Moderated T16 usability sessions (W10; engine `ResearchStudioUsability.cs`, protocol
 * `docs/research-studio/usability-protocol.md`): a moderator starts a session for a PSEUDONYMOUS participant, marks the
 * six protocol tasks (started / completed / mistake / assisted / abandoned, plus accessibility feedback) and reads the
 * report, whose task times come from the participant's own audit events or the marks. Sessions are listed by the engine
 * (`GET usability/sessions`, paged, newest first; W11c) and any report can also be opened by id.
 *
 * Research UI kit (console redesign 2026-12-22): one "Sessions" list (open-by-id is its toolbar field), the start form
 * behind "Start a session…", the moderation bar and report ABOVE the list while a session is open, a neutral selected
 * row (never the green "good" tone), the last mark echoed with its time, "End session…" confirmed (no more marks), and
 * the report's Elapsed and Target in separate columns with each task's start / completion / abandonment times.
 */
@Component({
  selector: 'app-usability-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Research Studio · T16 usability"
      title="Usability sessions"
      lede="Moderated sessions with pseudonymous participants: mark the six protocol tasks as they happen and read each session's report. Task times come from the participant's own audit events or from the marks."
      [kpis]="kpis()"
      kpiLabel="Sessions at a glance"
      [asOf]="sessions().data ? listReadAt() : undefined"
      [source]="
        sessions().data
          ? 'engine GET research-studio/usability/sessions · derived from the page shown'
          : null
      "
      testId="rs-us-shell"
    >
      <ng-container rkActions>
        <app-refresh-button
          [refreshing]="sessions().status === 'loading'"
          (refresh)="loadSessions(listPage())"
        />
        @if (canMark()) {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [attr.aria-expanded]="startOpen()"
            aria-controls="rs-us-start-form"
            (click)="startOpen.set(!startOpen())"
            data-testid="rs-us-start-open"
          >
            Start a session…
          </button>
        }
      </ng-container>

      @if (!canMark()) {
        <div rkNotice>
          <rk-state
            status="noPermission"
            [compact]="true"
            title="Read only"
            permission="studio.edit"
            why="starting sessions and marking tasks writes audited records; you can read reports"
          />
        </div>
      }

      @if (canMark() && startOpen()) {
        <rk-section
          id="rs-us-start-form"
          title="Start a session"
          hint="Creates an audited session record in the organisation's Studio history."
          testId="rs-us-start-form"
        >
          <p class="notice notice--info small" data-testid="rs-us-pseudo-advice">
            Participants are pseudonymous: use a code such as <strong>P07</strong>, never a name or
            e-mail. The pseudonym and notes are kept in the organisation’s Studio history.
          </p>
          <div class="form-grid">
            <label class="col">
              Participant pseudonym
              <input
                class="input"
                maxlength="40"
                [ngModel]="participant()"
                (ngModelChange)="participant.set($event)"
                [attr.aria-invalid]="!!participant() && !!pseudonymError()"
                aria-describedby="rs-us-pseudo"
                data-testid="rs-us-participant"
              />
            </label>
            <label class="col">
              Participant’s console actor (optional)
              <input
                class="input"
                maxlength="200"
                [ngModel]="actor()"
                (ngModelChange)="actor.set($event)"
                aria-describedby="rs-us-actor-help"
              />
              <span id="rs-us-actor-help" class="muted small"
                >So task times come from their own audit events.</span
              >
            </label>
            <label class="col">
              Assistive technology (optional)
              <input
                class="input"
                maxlength="200"
                [ngModel]="assistive()"
                (ngModelChange)="assistive.set($event)"
                placeholder="e.g. VoiceOver, 200% zoom"
              />
            </label>
          </div>
          <label class="col mt">
            Notes (optional)
            <textarea
              class="input"
              rows="2"
              maxlength="1000"
              [ngModel]="notes()"
              (ngModelChange)="notes.set($event)"
            ></textarea>
          </label>
          <p id="rs-us-pseudo" class="small" [class.err]="!!participant() && !!pseudonymError()">
            {{
              participant()
                ? (pseudonymError() ?? 'Pseudonym OK.')
                : '1–40 letters, digits, “_” or “-”.'
            }}
          </p>
          @if (startError()) {
            <p class="err" role="alert">{{ startError() }}</p>
          }
          <div class="row">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              [disabled]="!!pseudonymError() || starting()"
              (click)="start()"
              data-testid="rs-us-start"
            >
              {{ starting() ? 'Starting…' : 'Start session' }}
            </button>
            <button type="button" class="btn btn-sm" (click)="startOpen.set(false)">Cancel</button>
          </div>
        </rk-section>
      }

      @if (sessionId(); as id) {
        @if (canMark() && !ended() && report().data) {
          <div
            class="moderation"
            tabindex="-1"
            (keydown)="onKey($event)"
            data-testid="rs-us-marking"
          >
            <rk-section
              [title]="'Mark tasks — session #' + id"
              hint="Choose a task with 1–6, then S started, C completed, M mistake, A assisted, X abandoned, N accessibility note (uses the note field). Shortcuts work while focus is in this panel and not in a text field. Each mark is written at once and audited."
              tone="info"
            >
              <fieldset class="tasks">
                <legend class="sr-only">Task</legend>
                @for (t of tasks; track t.id; let i = $index) {
                  <label class="task" [class.task--on]="task() === t.id">
                    <input
                      type="radio"
                      name="rs-us-task"
                      [value]="t.id"
                      [ngModel]="task()"
                      (ngModelChange)="task.set($event)"
                    />
                    <kbd aria-hidden="true">{{ i + 1 }}</kbd>
                    <span>{{ t.title }}</span>
                    <span class="muted small">{{ t.targetMinutes }} min</span>
                  </label>
                }
              </fieldset>
              <label class="col mt">
                Note (optional; required for an accessibility note)
                <input
                  class="input"
                  maxlength="1000"
                  [ngModel]="markNote()"
                  (ngModelChange)="markNote.set($event)"
                  data-testid="rs-us-note"
                />
              </label>
              <div class="row mt" role="group" aria-label="Mark the selected task">
                @for (m of marks; track m) {
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="marking() || (m === 'accessibility' && !markNote().trim())"
                    [attr.data-testid]="'rs-us-mark-' + m"
                    (click)="mark(m)"
                  >
                    {{ markLabel[m] }} <kbd aria-hidden="true">{{ markKey[m] }}</kbd>
                  </button>
                }
              </div>
              <p
                class="small last-mark"
                role="status"
                aria-live="polite"
                data-testid="rs-us-mark-status"
              >
                {{ markStatus() || 'No mark sent from this page yet.' }}
              </p>
              <div rkFooter class="end">
                <rk-confirm-action
                  label="End session…"
                  [title]="
                    'End session #' +
                    id +
                    ' for ' +
                    (report().data?.participant ?? 'this participant') +
                    '?'
                  "
                  summary="Marks the session completed. Open tasks are timed to the session end."
                  [changes]="['The session ends now; its report keeps every mark recorded so far.']"
                  [unchanged]="['Marks already written stay as they are.']"
                  undo="Cannot be undone: no more marks can be added to an ended session."
                  confirmLabel="End session"
                  variant="destructive"
                  [busy]="marking()"
                  busyLabel="Sending…"
                  testId="rs-us-end"
                  (confirmed)="endSession()"
                />
              </div>
            </rk-section>
          </div>
        }

        <rk-section [title]="'Report — session #' + id" testId="rs-us-report">
          <app-refresh-button
            rkToolbar
            [refreshing]="report().status === 'loading'"
            (refresh)="loadReport()"
          />
          @if (report().data; as r) {
            <span rkTitleAfter>
              <rk-chip size="sm" [state]="reportState(r)" />
            </span>
          }
          <rk-state
            [panel]="report()"
            emptyText="The engine has no report for this session yet."
            (retry)="loadReport()"
          />
          @if (report().data; as r) {
            <rk-fact-grid [facts]="reportFacts(r)" [columns]="4" />
            <div
              class="rk-table-wrap mt"
              tabindex="0"
              role="region"
              aria-label="Tasks of this session table"
            >
              <table class="rk-table">
                <caption>
                  Tasks
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col">Status</th>
                    <th scope="col" class="num">Elapsed (m:ss)</th>
                    <th scope="col" class="num">Target</th>
                    <th scope="col">Within target</th>
                    <th scope="col">Times (UTC)</th>
                    <th scope="col">Completed by</th>
                    <th scope="col" class="num">Mistakes</th>
                    <th scope="col" class="num">Assists</th>
                    <th scope="col">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of r.tasks; track t.task) {
                    <tr [attr.data-testid]="'rs-us-task-' + t.task">
                      <th scope="row" class="rk-wrap">{{ t.title }}</th>
                      <td><rk-chip size="sm" [state]="taskState(t)" /></td>
                      <td class="num rk-wrap">{{ elapsedOnlyText(t) }}</td>
                      <td class="num">{{ t.targetMinutes }} min</td>
                      <td>{{ withinTargetText(t) }}</td>
                      <td class="small times">
                        <span
                          >started
                          {{
                            t.startedAtUtc ? (t.startedAtUtc | rsUtc: 'HH:mm:ss') : 'not marked'
                          }}</span
                        >
                        @if (t.completedAtUtc) {
                          <span>completed {{ t.completedAtUtc | rsUtc: 'HH:mm:ss' }}</span>
                        }
                        @if (t.abandonedAtUtc) {
                          <span>abandoned {{ t.abandonedAtUtc | rsUtc: 'HH:mm:ss' }}</span>
                        }
                      </td>
                      <td>{{ t.completedBy ?? '—' }}</td>
                      <td class="num">{{ t.mistakes }}</td>
                      <td class="num">{{ t.assists }}</td>
                      <td class="small rk-wrap">{{ t.notes.join(' · ') || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <h4 class="sub">Accessibility feedback ({{ r.accessibilityFeedback.length }})</h4>
            @if (r.accessibilityFeedback.length) {
              <ul class="feedback">
                @for (f of r.accessibilityFeedback; track $index) {
                  <li>{{ f }}</li>
                }
              </ul>
            } @else {
              <p class="muted small">None recorded.</p>
            }
          }
        </rk-section>
      }

      <rk-section
        title="Sessions"
        [count]="total()"
        countNoun="sessions"
        hint="Newest first. Open a row for its report (and, while it runs, the moderation bar)."
        testId="rs-us-sessions"
      >
        <div rkToolbar class="toolbar">
          <label class="inline">
            Status
            <select
              class="input"
              [ngModel]="listStatus()"
              (ngModelChange)="listStatus.set($event); loadSessions(1)"
              data-testid="rs-us-status"
            >
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="ended">Ended</option>
            </select>
          </label>
          <label class="inline">
            Open session id
            <input
              class="input id"
              type="number"
              min="1"
              step="1"
              [ngModel]="openId()"
              (ngModelChange)="openId.set($event)"
              (keydown.enter)="openById()"
              data-testid="rs-us-open-id"
            />
          </label>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="!(+openId()! > 0)"
            (click)="openById()"
            data-testid="rs-us-open"
          >
            Open
          </button>
        </div>
        <rk-state
          [panel]="sessions()"
          emptyText="No usability session yet. A moderator with studio.edit starts one with “Start a session…”."
          (retry)="loadSessions(listPage())"
        />
        @if (sessions().data?.data?.length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Usability sessions table"
          >
            <table class="rk-table">
              <caption class="sr-only">
                Usability sessions, newest first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  <th scope="col">Participant</th>
                  <th scope="col">Status</th>
                  <th scope="col">Tasks completed</th>
                  <th scope="col" class="num">Marks</th>
                  <th scope="col" class="num">Mistakes</th>
                  <th scope="col">Started (UTC)</th>
                  <th scope="col">Ended (UTC)</th>
                  <th scope="col">Duration</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (x of sessions().data!.data; track x.sessionId) {
                  @let on = x.sessionId === sessionId();
                  <tr
                    [class.selected]="on"
                    [attr.aria-current]="on ? 'true' : null"
                    [attr.data-testid]="'rs-us-session-' + x.sessionId"
                  >
                    <th scope="row">#{{ x.sessionId }}</th>
                    <td>
                      <span class="mono">{{ x.participant }}</span>
                      @if (x.assistiveTechnology) {
                        <span class="muted small"> · {{ x.assistiveTechnology }}</span>
                      }
                      <span class="muted small"> · {{ x.protocol }}</span>
                    </td>
                    <td><rk-chip size="sm" [state]="sessionState(x.status)" /></td>
                    <td>
                      <span class="progress" aria-hidden="true"
                        ><span
                          class="progress__fill"
                          [style.width.%]="(x.tasksMarkedCompleted / tasks.length) * 100"
                        ></span
                      ></span>
                      {{ x.tasksMarkedCompleted }} of {{ tasks.length }}
                    </td>
                    <td class="num">
                      {{ x.marks }}
                      @if (x.lastMarkAtUtc) {
                        <span
                          class="muted small"
                          [attr.data-testid]="'rs-us-last-mark-' + x.sessionId"
                        >
                          · last {{ x.lastMarkAtUtc | rsUtc: 'HH:mm' }}</span
                        >
                      }
                    </td>
                    <td class="num">{{ x.mistakes }}</td>
                    <td>{{ x.startedAtUtc | rsUtc: 'd MMM y, HH:mm' }} · {{ x.startedBy }}</td>
                    <td>{{ x.endedAtUtc ? (x.endedAtUtc | rsUtc: 'd MMM y, HH:mm') : '—' }}</td>
                    <td>{{ sessionDurationText(x.startedAtUtc, x.endedAtUtc) }}</td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-sm nowrap"
                        (click)="select(x.sessionId)"
                        [attr.aria-label]="'Open session ' + x.sessionId"
                        data-testid="rs-us-open-row"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <nav class="pager" aria-label="Pages of sessions" data-testid="rs-us-pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="listPage() <= 1"
              (click)="loadSessions(listPage() - 1)"
            >
              ‹ Previous
            </button>
            <span role="status" data-testid="rs-us-page"
              >Page {{ listPage() }} of {{ pageCount() }} · {{ total() }} session(s)</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="listPage() >= pageCount()"
              (click)="loadSessions(listPage() + 1)"
            >
              Next ›
            </button>
          </nav>
        }
      </rk-section>
    </rk-page-shell>
  `,
  styles: [
    `
      /* Re-review B7: the list's "Open" broke as "Ope / n" in a narrow last column. */
      .nowrap {
        white-space: nowrap;
      }
      .mt {
        margin-top: 8px;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
        gap: 8px 12px;
      }
      kbd {
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 3px;
        padding: 0 4px;
        font-size: 0.72rem;
        font-family: var(--font-mono);
        color: var(--text-secondary);
      }
      fieldset {
        border: 0;
        padding: 0;
        margin: 0;
      }
      .moderation {
        position: sticky;
        top: 0;
        z-index: 2;
      }
      .moderation:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .tasks {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
        gap: 6px;
      }
      .task {
        display: flex;
        gap: 6px;
        align-items: center;
        min-width: 0;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        padding: 5px 8px;
        font-size: 12.5px;
        cursor: pointer;
      }
      /* Selected = neutral accent outline, never a "good" green. */
      .task--on {
        border-color: var(--accent);
        background: var(--rk-surface-hover, var(--bg-secondary));
      }
      .last-mark {
        margin: 6px 0 0;
      }
      .end {
        display: flex;
        justify-content: flex-end;
        padding: 8px 14px 12px;
        border-top: 1px solid var(--rk-hairline, var(--border));
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }
      .inline {
        display: inline-flex;
        gap: 6px;
        align-items: center;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .input.id {
        width: 7rem;
      }
      /* Selected row: a neutral highlight with an accent rule (was the green "ok" text). */
      tr.selected > * {
        background: var(--rk-surface-hover, var(--bg-secondary));
      }
      tr.selected > th:first-child {
        box-shadow: inset 3px 0 0 var(--accent);
      }
      .progress {
        display: inline-block;
        width: 48px;
        height: 6px;
        margin-right: 6px;
        border-radius: 3px;
        background: var(--rk-hairline, var(--border));
        overflow: hidden;
        vertical-align: middle;
      }
      .progress__fill {
        display: block;
        height: 100%;
        background: var(--rk-tone-info, var(--accent));
      }
      .times {
        display: flex;
        flex-direction: column;
        gap: 1px;
        white-space: nowrap;
      }
      .sub {
        margin: 12px 0 4px;
        font-size: 13px;
        font-weight: 650;
      }
      .feedback {
        margin: 0;
        padding-left: 18px;
        font-size: 12.5px;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        justify-content: flex-end;
        margin-top: 8px;
        font-size: 12px;
      }
    `,
  ],
})
export class UsabilityPageComponent implements OnInit {
  private readonly api = inject(StudioOpsApiService);
  private readonly auth = inject(AuthService);

  readonly canMark = computed(() => this.auth.hasPermission('studio.edit'));
  readonly tasks = USABILITY_TASKS;
  readonly marks = USABILITY_MARKS;
  readonly markLabel = MARK_LABEL;
  readonly markKey = MARK_KEY_OF;
  readonly elapsedOnlyText = elapsedOnlyText;
  readonly withinTargetText = withinTargetText;
  readonly sessionDurationText = sessionDurationText;

  /** The start form is behind "Start a session…" (kit: ≤ 1 primary action in the header). */
  readonly startOpen = signal(false);
  /** When the shown list page was read (the strip's one as-of). */
  readonly listReadAt = signal<string | null>(null);

  /** Derived from the rows of the page shown (never from sessions the engine did not send). */
  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.sessions().data;
    if (!d) return [];
    const rows = d.data ?? [];
    const open = rows.filter((r) => r.status === 'open').length;
    const done = rows.reduce((n, r) => n + r.tasksMarkedCompleted, 0);
    const of = rows.length * USABILITY_TASKS.length;
    return [
      {
        label: 'Sessions',
        value: d.pager?.totalItemCount ?? rows.length,
        unit: 'sessions',
        caption: `${open} open · ${rows.length - open} ended on this page`,
      },
      {
        label: 'Tasks completed',
        value: done,
        unit: of ? `of ${num(of)}` : undefined,
        caption: `over the ${rows.length} session(s) shown (6 tasks each)`,
      },
      {
        label: 'Marks',
        value: rows.reduce((n, r) => n + r.marks, 0),
        unit: 'marks',
        caption: 'over the sessions shown',
      },
      {
        label: 'Mistakes',
        value: rows.reduce((n, r) => n + r.mistakes, 0),
        unit: 'mistakes',
        caption: 'over the sessions shown',
        tone: rows.some((r) => r.mistakes > 0) ? 'warn' : undefined,
      },
    ];
  });

  sessionState(status: string): RkState {
    return status === 'open'
      ? { tone: 'info', label: 'Open', hint: 'The session is running; marks can be added.' }
      : status === 'ended'
        ? { tone: 'neutral', label: 'Ended', hint: 'No more marks can be added.' }
        : { tone: 'neutral', label: status || 'unknown' };
  }

  reportState(r: UsabilitySessionReport): RkState {
    return r.endedAtUtc ? this.sessionState('ended') : this.sessionState('open');
  }

  taskState(t: UsabilityTaskReport): RkState {
    const tone = taskTone(t);
    if (t.status === 'completed')
      return {
        tone: tone === 'ok' ? 'ok' : 'warn',
        label: t.withinTarget ? 'Completed' : 'Completed, over target',
      };
    if (t.status === 'abandoned') return { tone: 'bad', label: 'Abandoned' };
    return { tone: 'neutral', label: t.status === 'open' ? 'Open' : t.status || 'unknown' };
  }

  reportFacts(r: UsabilitySessionReport): RkFact[] {
    return [
      { label: 'Participant', value: r.participant, mono: true },
      { label: 'Protocol', value: r.protocol, mono: true },
      { label: 'Assistive technology', value: r.assistiveTechnology, empty: 'none stated' },
      { label: 'Started', value: formatUtc(r.startedAtUtc, 'd MMM y, HH:mm:ss') },
      {
        label: 'Ended',
        value: r.endedAtUtc ? formatUtc(r.endedAtUtc, 'd MMM y, HH:mm:ss') : null,
        empty: 'in progress',
      },
      {
        label: 'Completed',
        value: `${r.completed} of ${r.tasks.length} task(s)`,
        testId: 'rs-us-completed',
      },
      { label: 'Mistakes', value: r.mistakes, unit: 'mistakes' },
      { label: 'Total time', value: sessionTotalText(r.totalSeconds) },
    ];
  }

  readonly participant = signal('');
  readonly actor = signal('');
  readonly assistive = signal('');
  readonly notes = signal('');
  readonly pseudonymError = computed(() => pseudonymProblem(this.participant()));
  readonly starting = signal(false);
  readonly startError = signal<string | null>(null);

  readonly sessions = signal<PanelState<PagedData<UsabilitySessionSummary>>>(LOADING);
  readonly listStatus = signal<'' | 'open' | 'ended'>('');
  readonly listPage = signal(1);
  readonly pageSize = 20;
  readonly total = computed(() => this.sessions().data?.pager?.totalItemCount ?? 0);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));
  readonly openId = signal<number | null>(null);
  readonly sessionId = signal<number | null>(null);
  readonly report = signal<PanelState<UsabilitySessionReport>>(IDLE);
  readonly ended = computed(() => !!this.report().data?.endedAtUtc);

  readonly task = signal<string>(USABILITY_TASKS[0].id);
  readonly markNote = signal('');
  readonly marking = signal(false);
  readonly markStatus = signal('');

  ngOnInit(): void {
    this.loadSessions(1);
  }

  loadSessions(page: number): void {
    this.listPage.set(page);
    this.sessions.set(LOADING);
    this.api
      .usabilitySessions({
        status: this.listStatus() || null,
        currentPage: page,
        itemCountPerPage: this.pageSize,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The sessions could not be read.', (d) => !d.data?.length);
          if (s.status === 'ready' || s.status === 'empty')
            this.listReadAt.set(new Date().toISOString());
          this.sessions.set(s);
        },
        error: (e: unknown) =>
          this.sessions.set(failureState(e, 'The sessions could not be read.')),
      });
  }

  start(): void {
    if (this.pseudonymError() || this.starting()) return;
    const participant = this.participant().trim();
    this.starting.set(true);
    this.startError.set(null);
    this.api
      .startUsabilitySession({
        participant,
        participantActor: this.actor().trim() || null,
        assistiveTechnology: this.assistive().trim() || null,
        notes: this.notes().trim() || null,
      })
      .subscribe({
        next: (r) => {
          this.starting.set(false);
          if (!r.status || !r.data) {
            this.startError.set(r.message ?? 'The session was not started.');
            return;
          }
          this.loadSessions(1);
          this.startOpen.set(false);
          this.participant.set('');
          this.actor.set('');
          this.assistive.set('');
          this.notes.set('');
          this.select(r.data);
        },
        error: (e: unknown) => {
          this.starting.set(false);
          this.startError.set(writeFailure(e, 'The session was not started.').message);
        },
      });
  }

  openById(): void {
    const id = Number(this.openId());
    if (Number.isInteger(id) && id > 0) this.select(id);
  }

  select(id: number): void {
    this.sessionId.set(id);
    this.markStatus.set('');
    this.loadReport();
  }

  loadReport(onLoaded?: (report: UsabilitySessionReport) => void): void {
    const id = this.sessionId();
    if (id == null) return;
    this.report.set(this.report().data ? { ...this.report(), status: 'loading' } : LOADING);
    this.api.usabilityReport(id).subscribe({
      next: (r) => {
        const next = envelopeState(r, 'The report could not be read.');
        this.report.set(next);
        if (next.data) onLoaded?.(next.data);
      },
      error: (e: unknown) => this.report.set(failureState(e, 'The report could not be read.')),
    });
  }

  onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
      if (!(target instanceof HTMLInputElement && target.type === 'radio')) return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= USABILITY_TASKS.length) {
      e.preventDefault();
      this.task.set(USABILITY_TASKS[n - 1].id);
      this.markStatus.set(`Task ${n}: ${USABILITY_TASKS[n - 1].title}`);
      return;
    }
    const m = MARK_KEYS[e.key.toLowerCase()];
    if (m) {
      e.preventDefault();
      if (m === 'accessibility' && !this.markNote().trim()) {
        this.markStatus.set('An accessibility note needs the note field.');
        return;
      }
      this.mark(m);
    }
  }

  mark(m: UsabilityMark, task = this.task()): void {
    const id = this.sessionId();
    if (id == null || this.marking()) return;
    this.marking.set(true);
    const note = this.markNote().trim() || null;
    this.api.markUsabilityTask(id, { task, mark: m, note }).subscribe({
      next: (r) => {
        this.marking.set(false);
        if (!r.status) {
          this.markStatus.set(`Not recorded: ${r.message ?? 'refused'}`);
          return;
        }
        const title =
          task === 'session'
            ? 'Session'
            : (USABILITY_TASKS.find((t) => t.id === task)?.title ?? task);
        const what = `${title}: ${MARK_LABEL[m].toLowerCase()}`;
        this.markStatus.set(`${what} recorded.`);
        this.markNote.set('');
        // The echo carries the time the ENGINE recorded (the report lists each mark by the id this POST returned).
        const markId = r.data;
        this.loadReport((rep) => {
          const rec = rep.marks?.find((x) => x.id === markId);
          if (rec)
            this.markStatus.set(
              `${what} recorded at ${formatUtc(rec.recordedAtUtc, 'HH:mm:ss')} (engine time).`,
            );
        });
      },
      error: (e: unknown) => {
        this.marking.set(false);
        this.markStatus.set(`Not recorded: ${writeFailure(e, 'refused').message}`);
      },
    });
  }

  endSession(): void {
    this.mark('completed', 'session');
  }
}
