import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { GOVERNANCE_STYLES } from '../governance-styles';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { ResearchStudioApiService } from '../../research-studio-api.service';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import {
  documentHasHoldout,
  scheduleActions,
  scheduleLimitProblems,
  scheduleProblems,
  scheduleUsage,
  type ScheduleAction,
  type ScheduleForm,
} from '../../model/governance';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import type { ResearchStudyRevisionSummary } from '../../research-studio.types';
import type { ExperimentLimits, ResearchSchedule } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';
import { personText, revisionByIdText } from '../../model/studio-format';

const DAY = 86_400_000;

/**
 * A study's experiment schedules (W8): generated revisions fired on a cadence under the OWNER's current authority
 * (re-checked at every firing: studio.edit + studio.run held now, owns the private study, consent, dataset rights,
 * quarantine) and within per-firing / total trial, compute and firing budgets. Each firing is a Schedule-origin
 * proposal. `rollForward` moves the dataset end to the newest closed bar (refused for a revision with a holdout);
 * `rerun` reruns the base revision. Results stay private; nothing promotes or releases.
 */
@Component({
  selector: 'app-rs-schedules-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    DecimalPipe,
    PercentPipe,
    FormsModule,
    PanelStateComponent,
    ConfirmDialogComponent,
  ],
  template: `
    <section class="gv-card" aria-labelledby="rs-sched-title" data-testid="rs-schedules">
      <header class="gv-head">
        <h3 id="rs-sched-title">Schedules</h3>
        @if (canCreate()) {
          <button
            type="button"
            class="btn"
            (click)="formOpen.set(!formOpen())"
            [attr.aria-expanded]="formOpen()"
            data-testid="rs-schedule-new"
          >
            {{ formOpen() ? 'Close' : 'New schedule…' }}
          </button>
        }
      </header>
      <p class="muted small">
        A schedule fires under its owner's authority, re-checked at every firing; it suspends itself
        when that authority, consent, a dataset right or a quarantine says no. Each firing is
        recorded as a proposal.
      </p>
      @if (createRefusal(); as why) {
        <p class="note muted small">{{ why }}</p>
      }

      @if (formOpen() && canCreate()) {
        <form class="sform" (ngSubmit)="create()" aria-label="New schedule">
          @if (limits(); as l) {
            <p class="muted small" data-testid="rs-schedule-limits">
              Engine limits: every {{ l.minScheduleCadenceHours }}–{{
                l.maxScheduleCadenceHours
              }}
              h, {{ l.minScheduleFirings }}–{{ l.maxScheduleFirings }} firings,
              {{ l.minTrialBudget }}–{{ l.maxTrialBudget }} trials per firing, ≤
              {{ l.maxScheduleTotalTrialBudget }} trials in all, compute
              {{ l.minComputeBudgetSeconds }}–{{ l.maxComputeBudgetSeconds }} s, lifetime ≤
              {{ l.maxScheduleLifetimeDays }} days.
            </p>
          }
          <div class="row">
            <label class="col">
              Base revision
              <select
                class="input"
                name="base"
                [ngModel]="form().baseRevisionId"
                (ngModelChange)="patch({ baseRevisionId: +$event || null })"
                data-testid="rs-schedule-base"
              >
                <option [ngValue]="null">Choose…</option>
                @for (r of revisions(); track r.id) {
                  <option [ngValue]="r.id">
                    Revision {{ r.revisionNumber }}{{ r.note ? ' — ' + r.note : '' }}
                  </option>
                }
              </select>
            </label>
            <label class="col">
              Generator
              <select
                class="input"
                name="gen"
                [ngModel]="form().generator"
                (ngModelChange)="patch({ generator: $event })"
                data-testid="rs-schedule-generator"
              >
                @if (generators().includes('rerun')) {
                  <option value="rerun">Rerun the base revision</option>
                }
                @if (generators().includes('rollForward')) {
                  <option value="rollForward">
                    Roll forward (dataset end → newest closed bar)
                  </option>
                }
              </select>
            </label>
            <label class="col"
              >Every (hours)<input
                class="input"
                type="number"
                min="1"
                name="cad"
                [ngModel]="form().cadenceHours"
                (ngModelChange)="patch({ cadenceHours: +$event || null })"
            /></label>
            <label class="col"
              >Ends (UTC date)<input
                class="input"
                type="date"
                name="exp"
                [ngModel]="expiresDate()"
                (ngModelChange)="setExpires($event)"
            /></label>
          </div>
          @if (checkingHoldout()) {
            <p class="muted small" role="status">
              Checking the base revision for a reserved holdout…
            </p>
          }
          <div class="row">
            <label class="col"
              >Trials per firing<input
                class="input"
                type="number"
                min="1"
                name="tpf"
                [ngModel]="form().trialBudgetPerFiring"
                (ngModelChange)="patch({ trialBudgetPerFiring: +$event || null })"
            /></label>
            <label class="col"
              >Trials in total<input
                class="input"
                type="number"
                min="1"
                name="tt"
                [ngModel]="form().totalTrialBudget"
                (ngModelChange)="patch({ totalTrialBudget: +$event || null })"
            /></label>
            <label class="col"
              >Compute budget (s)<input
                class="input"
                type="number"
                min="60"
                name="cs"
                [ngModel]="form().computeBudgetSeconds"
                (ngModelChange)="patch({ computeBudgetSeconds: +$event || null })"
            /></label>
            <label class="col"
              >Max firings<input
                class="input"
                type="number"
                min="1"
                name="mf"
                [ngModel]="form().maxFirings"
                (ngModelChange)="patch({ maxFirings: +$event || null })"
            /></label>
          </div>
          <label class="col"
            >Reason<input
              class="input"
              name="reason"
              maxlength="2000"
              [ngModel]="form().reason"
              (ngModelChange)="patch({ reason: $event })"
              data-testid="rs-schedule-reason"
          /></label>
          @if (touched()) {
            @for (p of problems(); track p) {
              <p class="err">{{ p }}</p>
            }
          }
          @if (formError()) {
            <p class="err" role="alert">{{ formError() }}</p>
          }
          <button
            type="submit"
            class="btn btn-primary"
            [disabled]="busy()"
            data-testid="rs-schedule-create"
          >
            {{ busy() ? 'Creating…' : 'Create schedule…' }}
          </button>
        </form>
      }

      <app-rs-panel-state
        [state]="state()"
        emptyText="No schedules for this study."
        (retry)="load()"
      />
      @if (state().data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Schedules table">
          <table class="tbl">
            <caption class="sr-only"> Schedules of this study </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Generator</th>
                <th scope="col">Cadence</th>
                <th scope="col">Status</th>
                <th scope="col">Trials</th>
                <th scope="col">Compute</th>
                <th scope="col">Firings</th>
                <th scope="col">Next / ends</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (s of state().data!; track s.id) {
                @let u = usage(s);
                <tr [attr.data-testid]="'rs-schedule-' + s.id">
                  <td>{{ s.id }}</td>
                  <td>
                    {{ s.generator }} {{ s.generatorVersion }}
                    <div class="muted small">
                      base {{ revisionText(s.baseRevisionId) }} · owner
                      <span [attr.data-testid]="'rs-schedule-owner-' + s.id">{{
                        personText(s.ownerDisplayName, s.ownerAdminUserId)
                      }}</span>
                      · {{ s.reason }}
                    </div>
                  </td>
                  <td>{{ s.cadenceHours }} h</td>
                  <td>
                    <span
                      class="badge"
                      [class.badge--ok]="s.status === 'Active'"
                      [class.badge--warn]="s.status === 'Paused' || s.status === 'Suspended'"
                      >{{ s.status }}</span
                    >
                    @if (s.statusReason) {
                      <div class="muted small">{{ s.statusReason }}</div>
                    }
                  </td>
                  <td>
                    <span
                      class="bar"
                      role="img"
                      [attr.aria-label]="(u.trials | percent) + ' of the trial budget used'"
                      ><span [style.width.%]="u.trials * 100"></span></span
                    >{{ s.trialsUsed }} / {{ s.totalTrialBudget }}
                    <span class="muted small">(≤ {{ s.trialBudgetPerFiring }}/firing)</span>
                  </td>
                  <td>
                    <span
                      class="bar"
                      [class.bar--over]="s.computeSecondsUsed > s.computeBudgetSeconds"
                      role="img"
                      [attr.aria-label]="(u.compute | percent) + ' of the compute budget used'"
                      ><span [style.width.%]="u.compute * 100"></span></span
                    >{{ s.computeSecondsUsed | number: '1.0-0' }} / {{ s.computeBudgetSeconds }} s
                  </td>
                  <td>
                    <span
                      class="bar"
                      role="img"
                      [attr.aria-label]="(u.firings | percent) + ' of the firings used'"
                      ><span [style.width.%]="u.firings * 100"></span></span
                    >{{ s.firings }} / {{ s.maxFirings }}
                  </td>
                  <td>
                    {{ s.nextDueAtUtc | rsUtc: 'd MMM, HH:mm' }}
                    <div class="muted small">
                      ends {{ s.expiresAtUtc | rsUtc: 'd MMM y' }}
                      @if (s.lastFiredAtUtc) {
                        · last {{ s.lastFiredAtUtc | rsUtc: 'd MMM' }}
                      }
                    </div>
                  </td>
                  <td>
                    @for (a of actions(s); track a) {
                      <button
                        type="button"
                        class="btn btn-sm"
                        (click)="ask(s, a)"
                        [attr.data-testid]="'rs-schedule-' + a + '-' + s.id"
                      >
                        {{ actionLabel[a] }}
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (actionError()) {
        <p class="err" role="alert">{{ actionError() }}</p>
      }
    </section>
    <!-- Kit §10: a schedule spends compute again and again — it never starts from one click. -->
    <app-confirm-dialog
      [open]="createConfirm()"
      title="Create this schedule?"
      message="Fires a generated revision of this study on a cadence and runs it under the owner's authority."
      confirmLabel="Create schedule"
      [loading]="busy()"
      (confirm)="sendCreate()"
      (cancelled)="createConfirm.set(false)"
    >
      <dl class="cons" data-testid="rs-schedule-confirm">
        <dt>What changes</dt>
        <dd>
          Every {{ form().cadenceHours }} h, up to {{ form().maxFirings }} firings until
          {{ form().expiresAtUtc ? (form().expiresAtUtc | rsUtc: 'd MMM y') : 'no end date' }}: each
          firing spends worker compute (≤ {{ form().computeBudgetSeconds }} s) and up to
          {{ form().trialBudgetPerFiring }} trials ({{ form().totalTrialBudget }} trials in total).
        </dd>
        <dd
          >Base:
          {{ form().baseRevisionId ? revisionText(form().baseRevisionId!) : 'not chosen' }} ({{
            form().generator
          }}).</dd
        >
        <dt>What does not change</dt>
        <dd>The draft, the existing revisions and runs, and anything live.</dd>
        <dt>Undo</dt>
        <dd>Pause or cancel the schedule at any time; firings already run stay recorded.</dd>
      </dl>
    </app-confirm-dialog>

    <app-confirm-dialog
      [open]="!!pending()"
      [title]="pending() ? actionLabel[pending()!.action] + ' schedule #' + pending()!.s.id : ''"
      [message]="pendingMessage()"
      [confirmLabel]="pending() ? actionLabel[pending()!.action] : 'Confirm'"
      [confirmVariant]="pending()?.action === 'cancel' ? 'destructive' : 'primary'"
      [loading]="busy()"
      (confirm)="act()"
      (cancelled)="pending.set(null)"
    />
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      .cons {
        margin: 8px 0 0;
        display: grid;
        gap: 2px;
        font-size: 13px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 0;
      }
      .sform {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 0.75rem;
        margin-bottom: 0.75rem;
      }
      .bar {
        display: inline-block;
        vertical-align: middle;
        width: 4rem;
        margin-right: 0.35rem;
      }
    `,
  ],
})
export class SchedulesPanelComponent {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly studio = inject(ResearchStudioApiService);

  readonly studyId = input.required<number>();
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);
  readonly personText = personText;
  revisionText(id: number): string {
    return revisionByIdText(this.revisions(), id);
  }
  readonly me = input<number | null>(null);
  readonly isManager = input(false);
  readonly canRun = input(false);
  readonly canEdit = input(false);
  readonly writable = input(false);
  /** Why the organisation's policy forbids scheduled experiments (null = allowed). */
  readonly policyRefusal = input<string | null>(null);
  /** The engine's experiment limits (`capabilities.experimentLimits`); null = not read (the engine still refuses). */
  readonly limits = input<ExperimentLimits | null>(null);

  readonly state = signal<PanelState<ResearchSchedule[]>>(LOADING);
  readonly formOpen = signal(false);
  readonly form = signal<ScheduleForm>(this.blank());
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly formError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly pending = signal<{ s: ResearchSchedule; action: ScheduleAction } | null>(null);
  readonly holdoutOf = signal<Record<number, boolean>>({});
  readonly checkingHoldout = signal(false);

  readonly actionLabel: Record<ScheduleAction, string> = {
    pause: 'Pause',
    resume: 'Resume',
    cancel: 'Cancel',
  };

  readonly canCreate = computed(
    () => this.canRun() && this.canEdit() && this.writable() && !this.policyRefusal(),
  );
  readonly createRefusal = computed(() => {
    if (this.policyRefusal()) return this.policyRefusal();
    if (!this.writable())
      return 'You cannot schedule experiments on this study (read-only or quarantined).';
    if (!this.canRun() || !this.canEdit())
      return 'Creating a schedule needs studio.edit and studio.run (its firings run under your authority).';
    return null;
  });
  readonly expiresDate = computed(() => this.form().expiresAtUtc.slice(0, 10));
  readonly problems = computed(() => {
    const id = this.form().baseRevisionId;
    return [
      ...scheduleProblems(this.form(), { holdoutRevision: id != null && !!this.holdoutOf()[id] }),
      ...scheduleLimitProblems(this.form(), this.limits()),
    ];
  });
  /** Generators offered: the engine's list when known. */
  readonly generators = computed(
    () => this.limits()?.scheduleGenerators ?? ['rerun', 'rollForward'],
  );
  readonly pendingMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    return p.action === 'cancel'
      ? 'A cancelled schedule never fires again; finished firings and their results are kept.'
      : p.action === 'pause'
        ? 'The schedule stops firing until its owner resumes it.'
        : 'The schedule fires again on its cadence, under your authority as checked at each firing.';
  });

  constructor() {
    effect(() => {
      this.studyId();
      untracked(() => this.load());
    });
  }

  private blank(): ScheduleForm {
    return {
      baseRevisionId: null,
      generator: 'rerun',
      reason: '',
      cadenceHours: 24,
      trialBudgetPerFiring: 4,
      totalTrialBudget: 16,
      computeBudgetSeconds: 3600,
      maxFirings: 4,
      expiresAtUtc: new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10) + 'T00:00:00Z',
    };
  }

  load(): void {
    this.state.set(LOADING);
    this.gov.schedules(this.studyId()).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The schedules could not be loaded.')),
      error: (e: unknown) => this.state.set(failureState(e, 'The schedules could not be loaded.')),
    });
  }

  usage = scheduleUsage;

  actions(s: ResearchSchedule): ScheduleAction[] {
    return scheduleActions(s, {
      isOwner: this.me() != null && this.me() === s.ownerAdminUserId,
      isManager: this.isManager(),
      canRun: this.canRun(),
    });
  }

  patch(p: Partial<ScheduleForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
    if (p.baseRevisionId) this.checkHoldout(p.baseRevisionId);
  }

  setExpires(date: string): void {
    this.patch({ expiresAtUtc: date ? `${date}T00:00:00Z` : '' });
  }

  /** Reads the base revision once to see whether it reserves a holdout (roll-forward is refused then). */
  private checkHoldout(revisionId: number): void {
    if (revisionId in this.holdoutOf()) return;
    this.checkingHoldout.set(true);
    this.studio.revision(revisionId).subscribe({
      next: (r) => {
        this.checkingHoldout.set(false);
        if (r.data)
          this.holdoutOf.update((m) => ({
            ...m,
            [revisionId]: documentHasHoldout(r.data!.studyJson),
          }));
      },
      error: () => this.checkingHoldout.set(false),
    });
  }

  readonly createConfirm = signal(false);

  /** Checks the form, then asks first (kit §10): a schedule spends compute on every firing. */
  create(): void {
    this.touched.set(true);
    this.formError.set(null);
    if (this.problems().length || this.busy()) return;
    this.createConfirm.set(true);
  }

  sendCreate(): void {
    if (this.problems().length || this.busy()) return;
    const f = this.form();
    this.busy.set(true);
    this.gov
      .createSchedule(this.studyId(), {
        baseRevisionId: f.baseRevisionId!,
        generator: f.generator,
        reason: f.reason.trim(),
        cadenceHours: f.cadenceHours!,
        trialBudgetPerFiring: f.trialBudgetPerFiring!,
        totalTrialBudget: f.totalTrialBudget!,
        computeBudgetSeconds: f.computeBudgetSeconds!,
        maxFirings: f.maxFirings!,
        expiresAtUtc: f.expiresAtUtc,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.createConfirm.set(false);
          if (!r.status) {
            this.formError.set(r.message ?? 'The schedule was refused.');
            return;
          }
          this.formOpen.set(false);
          this.touched.set(false);
          this.form.set(this.blank());
          this.load();
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.createConfirm.set(false);
          this.formError.set(writeFailure(e, 'The schedule was refused.').message);
        },
      });
  }

  ask(s: ResearchSchedule, action: ScheduleAction): void {
    this.actionError.set(null);
    this.pending.set({ s, action });
  }

  act(): void {
    const p = this.pending();
    if (!p) return;
    this.busy.set(true);
    this.gov.setScheduleState(p.s.id, p.action, p.s.version).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.pending.set(null);
        if (!r.status) this.actionError.set(r.message ?? 'The schedule was not changed.');
        this.load();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.pending.set(null);
        this.actionError.set(writeFailure(e, 'The schedule was not changed.').message);
      },
    });
  }
}
