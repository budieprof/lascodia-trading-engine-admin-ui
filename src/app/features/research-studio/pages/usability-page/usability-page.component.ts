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
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import {
  elapsedText,
  pseudonymProblem,
  sessionTotalText,
  taskTone,
  withinTargetText,
} from '../../model/ops-logic';
import { StudioOpsApiService } from '../../services/studio-ops-api.service';
import {
  USABILITY_MARKS,
  USABILITY_TASKS,
  type UsabilityMark,
  type UsabilitySessionReport,
  type UsabilitySessionSummary,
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
 */
@Component({
  selector: 'app-usability-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    PanelStateComponent,
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <app-page-header
      title="Usability sessions"
      subtitle="Research Studio T16 — moderated sessions, task marks and reports"
    />

    @if (canMark()) {
      <section class="panel" aria-labelledby="rs-us-start">
        <h3 id="rs-us-start">Start a session</h3>
        <p class="notice notice--warn small">
          Participants are pseudonymous: use a code such as <strong>P07</strong>, never a name or
          e-mail. The pseudonym and notes are kept in the organisation’s Studio history.
        </p>
        <div class="row">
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
              placeholder="so task times come from their own events"
            />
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
        <label class="col">
          Notes (optional)
          <textarea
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
        <button
          type="button"
          class="btn btn-primary btn-lg"
          [disabled]="!!pseudonymError() || starting()"
          (click)="start()"
          data-testid="rs-us-start"
        >
          {{ starting() ? 'Starting…' : 'Start session' }}
        </button>
      </section>
    } @else {
      <p class="notice notice--warn" role="status">
        Starting sessions and marking tasks needs <code>studio.edit</code>; you can read reports.
      </p>
    }

    <section class="panel" aria-labelledby="rs-us-open">
      <h3 id="rs-us-open">Sessions</h3>
      <div class="row">
        <label class="col">
          Open a report by session id
          <input
            class="input"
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
          class="btn"
          [disabled]="!(+openId()! > 0)"
          (click)="openById()"
          data-testid="rs-us-open"
        >
          Open
        </button>
      </div>
    </section>

    <section class="panel" aria-labelledby="rs-us-list" data-testid="rs-us-sessions">
      <div class="row">
        <h3 id="rs-us-list">Sessions</h3>
        <label class="col"
          >Status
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
        <button type="button" class="btn btn-sm" (click)="loadSessions(listPage())">Refresh</button>
      </div>
      <app-rs-panel-state
        [state]="sessions()"
        emptyText="No usability session yet."
        loadingText="Loading sessions…"
        (retry)="loadSessions(listPage())"
      />
      @if (sessions().data?.data?.length) {
        <table class="tbl mt">
          <caption class="sr-only">
            Usability sessions, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Session</th>
              <th scope="col">Participant</th>
              <th scope="col">Status</th>
              <th scope="col">Tasks completed</th>
              <th scope="col">Marks</th>
              <th scope="col">Mistakes</th>
              <th scope="col">Started</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (x of sessions().data!.data; track x.sessionId) {
              <tr
                [class.ok]="x.sessionId === sessionId()"
                [attr.data-testid]="'rs-us-session-' + x.sessionId"
              >
                <th scope="row">#{{ x.sessionId }}</th>
                <td>
                  {{ x.participant }}
                  @if (x.assistiveTechnology) {
                    <span class="muted small">· {{ x.assistiveTechnology }}</span>
                  }
                </td>
                <td>{{ x.status }}</td>
                <td>{{ x.tasksMarkedCompleted }} / {{ tasks.length }}</td>
                <td>{{ x.marks }}</td>
                <td>{{ x.mistakes }}</td>
                <td>{{ x.startedAtUtc | rsUtc: 'd MMM y, HH:mm' }} · {{ x.startedBy }}</td>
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
        <nav class="row" aria-label="Pages of sessions">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="listPage() <= 1"
            (click)="loadSessions(listPage() - 1)"
          >
            Previous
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
            Next
          </button>
        </nav>
      }
    </section>

    @if (sessionId(); as id) {
      @if (canMark() && !ended()) {
        <section
          class="panel"
          aria-labelledby="rs-us-mark"
          tabindex="-1"
          (keydown)="onKey($event)"
          data-testid="rs-us-marking"
        >
          <h3 id="rs-us-mark">Mark tasks — session #{{ id }}</h3>
          <p class="muted small">
            Keyboard: choose a task with <kbd>1</kbd>–<kbd>6</kbd>, then <kbd>S</kbd> started,
            <kbd>C</kbd> completed, <kbd>M</kbd> mistake, <kbd>A</kbd> assisted,
            <kbd>X</kbd> abandoned, <kbd>N</kbd> accessibility note (uses the note field). Shortcuts
            work while focus is in this panel and not in a text field.
          </p>
          <fieldset class="row">
            <legend class="sr-only">Task</legend>
            @for (t of tasks; track t.id; let i = $index) {
              <label class="chip">
                <input
                  type="radio"
                  name="rs-us-task"
                  [value]="t.id"
                  [ngModel]="task()"
                  (ngModelChange)="task.set($event)"
                />
                {{ i + 1 }}. {{ t.title }}
                <span class="muted small">({{ t.targetMinutes }} min)</span>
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
                class="btn btn-lg"
                [disabled]="marking() || (m === 'accessibility' && !markNote().trim())"
                [attr.data-testid]="'rs-us-mark-' + m"
                (click)="mark(m)"
              >
                {{ markLabel[m] }}
              </button>
            }
          </div>
          <p class="small" role="status" aria-live="polite" data-testid="rs-us-mark-status">
            {{ markStatus() }}
          </p>
          <button
            type="button"
            class="btn btn-danger mt"
            [disabled]="marking()"
            (click)="endSession()"
            data-testid="rs-us-end"
          >
            End session
          </button>
        </section>
      }

      <section class="panel" aria-labelledby="rs-us-report" data-testid="rs-us-report">
        <div class="panel__head">
          <h3 id="rs-us-report">Report — session #{{ id }}</h3>
          <app-refresh-button
            [refreshing]="report().status === 'loading'"
            (refresh)="loadReport()"
          />
        </div>
        <app-rs-panel-state
          [state]="report()"
          emptyText="The engine has no report for this session yet."
          (retry)="loadReport()"
        />
        @if (report().data; as r) {
          <dl class="kv">
            <dt>Participant</dt>
            <dd>{{ r.participant }}</dd>
            <dt>Protocol</dt>
            <dd>{{ r.protocol }}</dd>
            <dt>Assistive technology</dt>
            <dd>{{ r.assistiveTechnology ?? 'none stated' }}</dd>
            <dt>Started</dt>
            <dd>{{ r.startedAtUtc | rsUtc: 'd MMM y, HH:mm:ss' }}</dd>
            <dt>Ended</dt>
            <dd>
              {{ r.endedAtUtc ? (r.endedAtUtc | rsUtc: 'd MMM y, HH:mm:ss') : 'in progress' }}
            </dd>
            <dt>Completed</dt>
            <dd data-testid="rs-us-completed">{{ r.completed }} of {{ r.tasks.length }} task(s)</dd>
            <dt>Mistakes</dt>
            <dd>{{ r.mistakes }}</dd>
            <dt>Total time</dt>
            <dd>{{ sessionTotalText(r.totalSeconds) }}</dd>
          </dl>
          <div class="tbl-wrap">
            <table class="tbl">
              <caption>
                Tasks
              </caption>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Status</th>
                  <th scope="col">Elapsed (target)</th>
                  <th scope="col">Within target</th>
                  <th scope="col">Completed by</th>
                  <th scope="col">Mistakes</th>
                  <th scope="col">Assists</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                @for (t of r.tasks; track t.task) {
                  <tr [attr.data-testid]="'rs-us-task-' + t.task">
                    <th scope="row">{{ t.title }}</th>
                    <td [class]="taskTone(t)">{{ t.status }}</td>
                    <td>{{ elapsedText(t) }}</td>
                    <td>{{ withinTargetText(t) }}</td>
                    <td>{{ t.completedBy ?? '—' }}</td>
                    <td>{{ t.mistakes }}</td>
                    <td>{{ t.assists }}</td>
                    <td class="small">{{ t.notes.join(' · ') || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <h4>Accessibility feedback</h4>
          @if (r.accessibilityFeedback.length) {
            <ul>
              @for (f of r.accessibilityFeedback; track $index) {
                <li>{{ f }}</li>
              }
            </ul>
          } @else {
            <p class="muted small">None recorded.</p>
          }
        }
      </section>
    }
  `,
  styles: [
    `
      /* Re-review B7: the list's "Open" broke as "Ope / n" in a narrow last column. */
      .nowrap {
        white-space: nowrap;
      }
      .chip {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 4px 8px;
      }
      .mt {
        margin-top: 8px;
      }
      kbd {
        border: 1px solid var(--border);
        border-radius: 3px;
        padding: 0 3px;
        font-size: 0.75rem;
      }
      fieldset {
        border: 0;
        padding: 0;
        margin: 0;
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
  readonly elapsedText = elapsedText;
  readonly withinTargetText = withinTargetText;
  readonly sessionTotalText = sessionTotalText;
  readonly taskTone = taskTone;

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
        next: (r) =>
          this.sessions.set(
            envelopeState(r, 'The sessions could not be read.', (d) => !d.data?.length),
          ),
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

  loadReport(): void {
    const id = this.sessionId();
    if (id == null) return;
    this.report.set(this.report().data ? { ...this.report(), status: 'loading' } : LOADING);
    this.api.usabilityReport(id).subscribe({
      next: (r) => this.report.set(envelopeState(r, 'The report could not be read.')),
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
        this.markStatus.set(`${title}: ${MARK_LABEL[m].toLowerCase()} recorded.`);
        this.markNote.set('');
        this.loadReport();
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
