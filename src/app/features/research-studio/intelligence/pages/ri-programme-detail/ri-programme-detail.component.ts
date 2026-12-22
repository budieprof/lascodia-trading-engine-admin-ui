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

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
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
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  isVersionConflict,
  levelLabel,
  mandateTone,
  prettyJson,
  programmeTone,
  typedMatches,
} from '../../model/ri-logic';
import { budgetSummary, programmeActions, type MandateAction } from '../../model/ri-mandates';
import {
  describeWatch,
  parseWatches,
  programmeState,
  rowOf,
  watchProblems,
  watchesChanged,
  watchesOf,
  type WatchRow,
} from '../../model/ri-programme-watch';
import { RiWatchesEditorComponent } from './ri-watches-editor.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import type {
  ResearchAutonomyChange,
  ResearchInvestigation,
  ResearchMandate,
  ResearchProgramme,
  ResearchTrigger,
} from '../../types/ri.types';

const pagedEmpty = <T>(d: PagedData<T>) => !d.data?.length;

/**
 * One research programme (plan FR-13, L3): the persistent question, its owner, triggers (as stored and as detected), its
 * mandate with budgets spent vs remaining, the mandates and investigations it holds and its autonomy history. Optional
 * controls (`intel.mandate`): edit name / question / mandate, pause (Dormant: its mandates pause), resume, revoke
 * (Closed: its mandates are revoked — final, typed confirmation).
 */
@Component({
  selector: 'app-ri-programme-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiBudgetComponent,
    RiWatchesEditorComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small"><a routerLink="../../programmes">← Programmes &amp; mandates</a></p>

    @if (notice(); as n) {
      <p
        class="notice"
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

    <app-rs-panel-state
      [state]="state()"
      emptyText="The engine returned no programme."
      (retry)="load()"
    />

    @if (programme(); as p) {
      <section class="panel" aria-labelledby="ri-programme-title" data-testid="ri-programme-detail">
        <div class="panel__head">
          <h2 id="ri-programme-title">Programme #{{ p.id }} — {{ p.name }}</h2>
          <div class="row">
            <span
              class="pill"
              [class]="'pill tone-' + pTone(p.status)"
              data-testid="ri-programme-status"
              >{{ p.status }}</span
            >
            <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          </div>
        </div>
        <p class="clip">{{ p.question }}</p>
        <dl class="kv">
          <dt>Owner</dt>
          <dd>{{ p.owner }}</dd>
          @if (p.definitionKey) {
            <dt>Built-in definition</dt>
            <dd>
              <code>{{ p.definitionKey }}</code>
            </dd>
          }
          <dt>State</dt>
          <dd data-testid="ri-programme-state">
            @for (line of stateLines(); track line) {
              <div>{{ line }}</div>
            }
          </dd>
          <dt>Level</dt>
          <dd>{{ levelLabel(p.level) }}</dd>
          <dt>Mandate</dt>
          <dd>
            @if (p.mandateId) {
              <a [routerLink]="['../../mandates', p.mandateId]">Mandate #{{ p.mandateId }}</a>
            } @else {
              none
            }
          </dd>
          <dt>Policy / version</dt>
          <dd>policy v{{ p.policyVersion }} · programme v{{ p.version }}</dd>
          <dt>Created / updated</dt>
          <dd>
            {{ p.createdAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} /
            {{ p.updatedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
          </dd>
        </dl>
        <h3>Watches</h3>
        @if (watches().length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-programme-watches">
              <caption class="sr-only">
                Event watches of this programme
              </caption>
              <thead>
                <tr>
                  <th scope="col">Trigger</th>
                  <th scope="col">Watches</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                @for (w of watches(); track $index) {
                  <tr>
                    <th scope="row">{{ w.kind }}</th>
                    <td>{{ describe(w) }}</td>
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
          <details>
            <summary>Schedule triggers (as stored)</summary>
            <pre class="pre" data-testid="ri-programme-triggers-json">{{ triggersText() }}</pre>
          </details>
        }
      </section>

      <section class="panel" aria-labelledby="ri-programme-controls">
        <h3 id="ri-programme-controls">Optional controls</h3>
        @if (!canMandate()) {
          <p class="muted small">
            Changing a programme needs <code>intel.mandate</code>. Nothing waits for it.
          </p>
        } @else if (p.status === 'Closed') {
          <p class="muted" data-testid="ri-programme-closed">
            The programme is closed; nothing can reopen it.
          </p>
        } @else {
          <div class="row">
            @for (a of actions(); track a) {
              <button
                type="button"
                class="btn"
                [class.btn-danger]="a !== 'resume'"
                [attr.data-testid]="'ri-programme-' + a"
                (click)="ask(a)"
              >
                {{ actionText(a) }}…
              </button>
            }
            <button
              type="button"
              class="btn"
              data-testid="ri-programme-edit-open"
              (click)="openEdit()"
            >
              Edit…
            </button>
          </div>
          @if (editing()) {
            <div class="panel" data-testid="ri-programme-edit">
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
              @if (editProblems().length) {
                <ul class="small tone-bad" role="alert">
                  @for (x of editProblems(); track x) {
                    <li>{{ x }}</li>
                  }
                </ul>
              }
              <div class="row">
                <button type="button" class="btn" (click)="editing.set(false)">Cancel</button>
                <button
                  type="button"
                  class="btn btn-primary"
                  [disabled]="!!editProblems().length"
                  data-testid="ri-programme-edit-send"
                  (click)="editConfirm.set(true)"
                >
                  Save…
                </button>
              </div>
            </div>
          }
        }
      </section>

      @if (mandateState().status !== 'idle') {
        <section class="panel" aria-labelledby="ri-programme-mandate">
          <h3 id="ri-programme-mandate">Programme mandate — budgets spent vs remaining</h3>
          <app-rs-panel-state [state]="mandateState()" (retry)="loadMandate()" />
          @if (mandateState().data; as m) {
            <p>
              <a [routerLink]="['../../mandates', m.id]">#{{ m.id }} {{ m.title }}</a>
              <span class="pill" [class]="'pill tone-' + mTone(m.status)">{{ m.status }}</span>
            </p>
            <app-ri-budget [budget]="m.budget" [spent]="m.spent" [reserved]="m.reserved" />
          }
        </section>
      }

      <section class="panel" aria-labelledby="ri-programme-mandates">
        <h3 id="ri-programme-mandates">Mandates of this programme</h3>
        <app-rs-panel-state
          [state]="mandatesState()"
          emptyText="No mandates under this programme."
          (retry)="loadMandates()"
        />
        @if (mandatesState().data?.data?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-programme-mandates">
              <caption class="sr-only">
                Mandates of this programme
              </caption>
              <thead>
                <tr>
                  <th scope="col">Mandate</th>
                  <th scope="col">Level</th>
                  <th scope="col">Status</th>
                  <th scope="col">Budget</th>
                  <th scope="col">Expires</th>
                </tr>
              </thead>
              <tbody>
                @for (m of mandatesState().data!.data; track m.id) {
                  <tr>
                    <th scope="row">
                      <a [routerLink]="['../../mandates', m.id]">#{{ m.id }} {{ m.title }}</a>
                    </th>
                    <td>{{ m.level }}</td>
                    <td [class]="'tone-' + mTone(m.status)">{{ m.status }}</td>
                    <td [class]="'tone-' + summary(m).tone">{{ summary(m).text }}</td>
                    <td>{{ m.expiresAtUtc | date: 'd MMM y' : 'UTC' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-programme-triggers">
        <h3 id="ri-programme-triggers">Detected triggers</h3>
        <app-rs-panel-state
          [state]="triggersState()"
          emptyText="No triggers detected yet."
          (retry)="loadTriggers()"
        />
        @if (triggersState().data?.data?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-programme-trigger-rows">
              <caption class="sr-only">
                Triggers detected for this programme
              </caption>
              <thead>
                <tr>
                  <th scope="col">Detected</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Status</th>
                  <th scope="col">Investigation</th>
                </tr>
              </thead>
              <tbody>
                @for (t of triggersState().data!.data; track t.id) {
                  <tr>
                    <td>{{ t.detectedAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}</td>
                    <th scope="row">{{ t.kind }}</th>
                    <td class="clip">
                      {{ t.summary }} <span class="muted small">{{ t.subjectRef }}</span>
                    </td>
                    <td>{{ t.status }}{{ t.statusReason ? ' — ' + t.statusReason : '' }}</td>
                    <td>
                      @if (t.investigationId) {
                        <a [routerLink]="['../../investigations', t.investigationId]"
                          >#{{ t.investigationId }}</a
                        >
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-programme-inv">
        <h3 id="ri-programme-inv">Investigations</h3>
        <app-rs-panel-state
          [state]="investigationsState()"
          emptyText="No investigations under this programme yet."
          (retry)="loadInvestigations()"
        />
        @if (investigationsState().data?.data?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-programme-investigations">
              <caption class="sr-only">
                Investigations of this programme
              </caption>
              <thead>
                <tr>
                  <th scope="col">Investigation</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Decision value</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                @for (i of investigationsState().data!.data; track i.id) {
                  <tr>
                    <th scope="row">
                      <a [routerLink]="['../../investigations', i.id]">#{{ i.id }} {{ i.title }}</a>
                    </th>
                    <td>{{ i.stage }}</td>
                    <td>{{ i.outcome }}</td>
                    <td>
                      {{ i.decisionValue.toFixed(2) }}{{ i.exploration ? ' (exploration)' : '' }}
                    </td>
                    <td>{{ i.updatedAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-programme-autonomy">
        <h3 id="ri-programme-autonomy">Autonomy promotions and demotions</h3>
        <app-rs-panel-state [state]="autonomyState()" (retry)="loadAutonomy()" />
        @if (autonomyState().status === 'ready') {
          @if (programmeChanges().length) {
            <ul class="plain" data-testid="ri-programme-autonomy-rows">
              @for (c of programmeChanges(); track c.id) {
                <li>
                  <span [class]="c.kind === 'Demoted' ? 'tone-bad' : 'tone-ok'">{{ c.kind }}</span>
                  {{ c.fromLevel }} → {{ c.toLevel }} ({{
                    c.atUtc | date: 'd MMM y, HH:mm' : 'UTC'
                  }}
                  UTC):
                  {{ c.reason }}
                </li>
              }
            </ul>
          } @else {
            <p class="muted" role="status">No level change recorded for this programme.</p>
          }
        }
      </section>
    }

    <app-confirm-dialog
      [open]="editConfirm()"
      title="Save programme"
      [message]="
        'Name “' +
        editName().trim() +
        '”, ' +
        (editMandateId() ? 'mandate #' + editMandateId() : 'no mandate') +
        '.'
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
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly levelLabel = levelLabel;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchProgramme>>(IDLE);
  readonly programme = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly mandateState = signal<PanelState<ResearchMandate>>(IDLE);
  readonly mandatesState = signal<PanelState<PagedData<ResearchMandate>>>(IDLE);
  readonly triggersState = signal<PanelState<PagedData<ResearchTrigger>>>(IDLE);
  readonly investigationsState = signal<PanelState<PagedData<ResearchInvestigation>>>(IDLE);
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
  readonly editProblems = computed(() => {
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
    return [...p, ...watchProblems(this.editWatches())];
  });
  readonly editWatches = signal<WatchRow[]>([]);
  readonly watches = computed(() => parseWatches(this.programme()?.watchesJson));
  readonly stateLines = computed(() => {
    const p = this.programme();
    return p ? programmeState(p) : [];
  });
  describe = describeWatch;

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
    return a && p ? `${this.actionText(a)} programme #${p.id}` : '';
  });
  readonly dialogMessage = computed(() => {
    switch (this.pending()) {
      case 'pause':
        return 'The programme becomes Dormant and its active mandates pause; their runs stop at the next check (≤ one step).';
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
        if (quiet && s.status !== 'ready' && this.programme()) return;
        this.state.set(s);
        if (s.status === 'ready') this.loadMandate();
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.programme()) return;
        this.state.set(failureState<ResearchProgramme>(e, 'The programme could not be read.'));
      },
    });
    this.loadMandates();
    this.loadTriggers();
    this.loadInvestigations();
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
    return a === 'pause' ? 'Pause' : a === 'resume' ? 'Resume' : 'Revoke';
  }
  pTone(s: string): string {
    return programmeTone(s);
  }
  mTone(s: string): string {
    return mandateTone(s);
  }
  summary(m: ResearchMandate): { text: string; tone: string } {
    return budgetSummary(m);
  }
}
