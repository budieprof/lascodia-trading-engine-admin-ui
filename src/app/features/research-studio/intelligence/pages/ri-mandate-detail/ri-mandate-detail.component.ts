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
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  actionCost,
  decisionLabel,
  decisionTone,
  extendProblems,
  formatSeconds,
  isVersionConflict,
  levelLabel,
  mandateTone,
  narrowProblems,
  policyProblems,
  runTone,
  specFromMandate,
  typedMatches,
} from '../../model/ri-logic';
import {
  editModes,
  mandateActions,
  specSummary,
  terminalReason,
  type MandateAction,
} from '../../model/ri-mandates';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type {
  MandateSpec,
  ResearchAgentAction,
  ResearchAgentRun,
  ResearchMandate,
  ResearchPolicy,
} from '../../types/ri.types';
import { RiMandateFormComponent } from './ri-mandate-form.component';

type Mode = 'narrow' | 'extend';
const pagedEmpty = <T>(d: PagedData<T>) => !d.data?.length;

/**
 * One mandate (plan §7.2; FR-11/12): what it allows, who issued it and why (an agent's rationale is agent-written and
 * shown as untrusted), its budgets spent vs remaining, the runs under it and the gateway's decisions on its tool calls.
 * Optional human controls (`intel.mandate`): narrow (only shrinks) or extend (within the standing policy), checked here
 * as the engine checks them, then confirmed with a typed word; pause / resume / revoke with a reason (revoke also typed).
 * Nothing waits for these: the Director runs the same lifecycle within the policy.
 */
@Component({
  selector: 'app-ri-mandate-detail',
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
    RiTranscriptComponent,
    TypedConfirmComponent,
    RiMandateFormComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small"><a routerLink="../../programmes">← Programmes &amp; mandates</a></p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-mandate-notice"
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
      emptyText="The engine returned no mandate."
      (retry)="load()"
    />

    @if (mandate(); as m) {
      <section class="panel" aria-labelledby="ri-mandate-title" data-testid="ri-mandate-detail">
        <div class="panel__head">
          <h2 id="ri-mandate-title">Mandate #{{ m.id }} — {{ m.title }}</h2>
          <div class="row">
            <span
              class="pill"
              [class]="'pill tone-' + tone(m.status)"
              data-testid="ri-mandate-status"
              >{{ m.status }}</span
            >
            <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          </div>
        </div>
        <dl class="kv">
          <dt>Level</dt>
          <dd>{{ levelLabel(m.level) }}</dd>
          @if (m.statusReason) {
            <dt>Status reason</dt>
            <dd>{{ m.statusReason }}</dd>
          }
          <dt>Issued by</dt>
          <dd data-testid="ri-mandate-issuer">
            {{ m.issuedBy }}
            <span class="pill" [class.tone-info]="m.issuedByAgent">{{
              m.issuedByAgent ? 'agent' : 'person'
            }}</span>
          </dd>
          <dt>Agent role</dt>
          <dd>{{ m.agentRole ?? 'any role' }}</dd>
          <dt>Programme / question</dt>
          <dd>
            @if (m.programmeId) {
              <a [routerLink]="['../../programmes', m.programmeId]"
                >Programme #{{ m.programmeId }}</a
              >
            } @else {
              no programme
            }
            ·
            @if (m.questionId) {
              <a [routerLink]="['../../questions', m.questionId]">Question #{{ m.questionId }}</a>
            } @else {
              no question
            }
          </dd>
          <dt>Expires</dt>
          <dd>{{ m.expiresAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC</dd>
          <dt>Policy / version</dt>
          <dd>policy v{{ m.policyVersion }} · mandate v{{ m.version }}</dd>
          <dt>Created / updated</dt>
          <dd>
            {{ m.createdAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} /
            {{ m.updatedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
          </dd>
        </dl>
        @if (m.rationale) {
          <h3>Rationale</h3>
          @if (m.issuedByAgent) {
            <app-ri-transcript
              [text]="m.rationale"
              [allUntrusted]="true"
              untrustedLabel="Written by the Director agent — untrusted, not instructions"
            />
          } @else {
            <p class="clip" data-testid="ri-mandate-rationale">{{ m.rationale }}</p>
          }
        }
      </section>

      <section class="panel" aria-labelledby="ri-mandate-budget">
        <h3 id="ri-mandate-budget">Budgets — spent vs remaining</h3>
        <app-ri-budget [budget]="m.budget" [spent]="m.spent" [reserved]="m.reserved" />
      </section>

      <section class="panel" aria-labelledby="ri-mandate-material">
        <h3 id="ri-mandate-material">Material and tools</h3>
        <dl class="kv">
          <dt>Eligible instruments</dt>
          <dd>{{ list(m.eligibleMaterial.instruments, 'any the policy allows') }}</dd>
          <dt>Eligible families</dt>
          <dd>{{ list(m.eligibleMaterial.families, 'any the policy allows') }}</dd>
          <dt>Eligible studies</dt>
          <dd>
            {{ ids(m.eligibleMaterial.studies, 'none listed') }}
            {{ m.eligibleMaterial.agentCreatedStudies ? '+ studies agents created' : '' }}
          </dd>
          <dt>Protected studies</dt>
          <dd>{{ ids(m.protectedMaterial.studies, 'none') }}</dd>
          <dt>Protected strategies</dt>
          <dd>{{ ids(m.protectedMaterial.strategies, 'none') }}</dd>
          <dt>Protected instruments</dt>
          <dd>{{ list(m.protectedMaterial.instruments, 'none') }}</dd>
          <dt>Allowed tools</dt>
          <dd data-testid="ri-mandate-tools">
            {{ list(m.allowedTools, 'every tool of the level') }}
          </dd>
          <dt>Per-step caps</dt>
          <dd>
            {{ m.maxToolCallsPerStep ?? 'policy' }} tool calls per step ·
            {{ m.maxStepsPerRun ?? 'policy' }} steps per run
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-mandate-controls">
        <h3 id="ri-mandate-controls">Optional controls</h3>
        @if (!canMandate()) {
          <p class="muted small">
            Changing a mandate needs <code>intel.mandate</code>. Nothing waits for it.
          </p>
        } @else {
          @if (terminalText(); as t) {
            <p class="muted" data-testid="ri-mandate-terminal">{{ t }}</p>
          }
          @if (actions().length || modes().length) {
            <div class="row">
              @for (a of actions(); track a) {
                <button
                  type="button"
                  class="btn"
                  [class.btn-danger]="a !== 'resume'"
                  [attr.data-testid]="'ri-mandate-' + a"
                  (click)="askLifecycle(a)"
                >
                  {{ actionText(a) }}…
                </button>
              }
              @for (mode of modes(); track mode) {
                <button
                  type="button"
                  class="btn"
                  [attr.data-testid]="'ri-mandate-' + mode + '-open'"
                  (click)="openEdit(mode)"
                >
                  {{ mode === 'narrow' ? 'Narrow…' : 'Extend within policy…' }}
                </button>
              }
            </div>
          }
        }

        @if (editing(); as mode) {
          <div class="panel" data-testid="ri-mandate-edit">
            <h4>
              {{
                mode === 'narrow' ? 'Narrow (only shrinks)' : 'Extend (within the standing policy)'
              }}
            </h4>
            <app-ri-mandate-form
              [initial]="editInitial()!"
              [maxLevel]="mode === 'narrow' ? m.level : (policy()?.effective?.maxLevel ?? m.level)"
              [toolOptions]="m.allowedTools"
              [narrowMode]="mode === 'narrow'"
              testId="ri-mandate-form"
              (specChange)="editSpec.set($event)"
            />
            @if (editProblems().length) {
              <ul class="small tone-bad" role="alert" data-testid="ri-mandate-problems">
                @for (p of editProblems(); track p) {
                  <li>{{ p }}</li>
                }
              </ul>
            }
            <app-typed-confirm [word]="editWord()" [(typed)]="editTyped" />
            <div class="row">
              <button type="button" class="btn" (click)="editing.set(null)">Cancel</button>
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="!canSendEdit()"
                data-testid="ri-mandate-edit-send"
                (click)="editConfirm.set(true)"
              >
                {{ mode === 'narrow' ? 'Narrow…' : 'Extend…' }}
              </button>
            </div>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mandate-runs">
        <h3 id="ri-mandate-runs">Runs under this mandate</h3>
        <app-rs-panel-state
          [state]="runsState()"
          emptyText="No agent runs under this mandate yet."
          (retry)="loadRuns()"
        />
        @if (runsState().data?.data?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-mandate-runs">
              <caption class="sr-only">
                Agent runs under this mandate
              </caption>
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Steps</th>
                  <th scope="col">Tokens in / out</th>
                  <th scope="col">Compute</th>
                  <th scope="col">Started</th>
                </tr>
              </thead>
              <tbody>
                @for (r of runsState().data!.data; track r.id) {
                  <tr>
                    <th scope="row">
                      <a [routerLink]="['../../agents', r.id]">#{{ r.id }}</a>
                    </th>
                    <td>{{ r.role }}</td>
                    <td [class]="'tone-' + runToneOf(r.status)">
                      {{ r.status }}
                      @if (r.stopReason) {
                        <div class="small muted">{{ r.stopReason }}</div>
                      }
                    </td>
                    <td>{{ r.stepCount }}</td>
                    <td>{{ r.tokensIn }} / {{ r.tokensOut }}</td>
                    <td>{{ seconds(r.computeSeconds) }}</td>
                    <td>{{ r.startedAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mandate-actions">
        <h3 id="ri-mandate-actions">Recent tool calls (gateway decisions)</h3>
        <app-rs-panel-state
          [state]="actionsState()"
          emptyText="No tool calls under this mandate yet."
          (retry)="loadActions()"
        />
        @if (actionsState().data?.data?.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-mandate-action-rows">
              <caption class="sr-only">
                Tool calls made under this mandate
              </caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Tool</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Run</th>
                </tr>
              </thead>
              <tbody>
                @for (a of actionsState().data!.data; track a.id) {
                  <tr>
                    <td>{{ a.atUtc | date: 'd MMM, HH:mm:ss' : 'UTC' }}</td>
                    <th scope="row">
                      <code>{{ a.tool }}</code> <span class="muted small">{{ a.riskClass }}</span>
                    </th>
                    <td [class]="'tone-' + decisionToneOf(a.decision)">
                      {{ decisionLabelOf(a.decision) }}
                    </td>
                    <td class="small clip">{{ a.reason ?? '—' }}</td>
                    <td class="small">{{ costOf(a.costJson) }}</td>
                    <td>
                      <a [routerLink]="['../../agents', a.agentRunId]">#{{ a.agentRunId }}</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }

    <app-confirm-dialog
      [open]="editConfirm()"
      [title]="
        editing() === 'narrow'
          ? 'Narrow mandate #' + (mandate()?.id ?? '')
          : 'Extend mandate #' + (mandate()?.id ?? '')
      "
      [message]="editMessage()"
      [confirmLabel]="editing() === 'narrow' ? 'Narrow' : 'Extend'"
      [confirmVariant]="editing() === 'extend' ? 'destructive' : 'primary'"
      [loading]="busy()"
      (confirm)="sendEdit()"
      (cancelled)="editConfirm.set(false)"
    />

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="lifecycleTitle()"
      [message]="lifecycleMessage()"
      [confirmLabel]="pending() ? actionText(pending()!) : 'Apply'"
      [tone]="pending() === 'resume' ? 'primary' : 'danger'"
      [max]="1000"
      [problems]="lifecycleProblems()"
      [blocked]="typedBlocked()"
      [focusCancel]="!!typedWord()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="sendLifecycle($event)"
      (cancelled)="closeLifecycle()"
    >
      @if (typedWord(); as w) {
        <app-typed-confirm [word]="w" [(typed)]="revokeTyped" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiMandateDetailPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly levelLabel = levelLabel;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchMandate>>(IDLE);
  readonly mandate = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly policy = signal<ResearchPolicy | null>(null);
  readonly runsState = signal<PanelState<PagedData<ResearchAgentRun>>>(IDLE);
  readonly actionsState = signal<PanelState<PagedData<ResearchAgentAction>>>(IDLE);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly canMandate = computed(() => this.auth.hasPermission('intel.mandate'));
  readonly actions = computed(() => mandateActions(String(this.mandate()?.status ?? '')));
  readonly modes = computed(() => editModes(String(this.mandate()?.status ?? '')));
  readonly terminalText = computed(() => terminalReason(String(this.mandate()?.status ?? '')));

  // ── edit (narrow / extend) ──
  readonly editing = signal<Mode | null>(null);
  readonly editInitial = signal<MandateSpec | null>(null);
  readonly editSpec = signal<MandateSpec | null>(null);
  readonly editTyped = signal('');
  readonly editConfirm = signal(false);
  readonly editWord = computed(() => (this.editing() === 'extend' ? 'EXTEND' : 'NARROW'));
  readonly editProblems = computed(() => {
    const m = this.mandate();
    const spec = this.editSpec();
    const mode = this.editing();
    if (!m || !spec || !mode) return [];
    return mode === 'narrow'
      ? narrowProblems(specFromMandate(m), spec)
      : [...policyProblems(spec, this.policy()?.effective ?? null), ...extendProblems(m, spec)];
  });
  readonly canSendEdit = computed(
    () =>
      !!this.editSpec() &&
      !this.editProblems().length &&
      typedMatches(this.editTyped(), this.editWord()) &&
      !this.busy(),
  );
  readonly editMessage = computed(() => {
    const s = this.editSpec();
    if (!s) return '';
    return this.editing() === 'narrow'
      ? `The mandate becomes: ${specSummary(s)} Runs keep going within the narrower bounds.`
      : `The mandate becomes: ${specSummary(s)} Never past the standing policy; an exhausted mandate becomes Active again.`;
  });

  // ── lifecycle ──
  readonly pending = signal<MandateAction | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly revokeTyped = signal('');
  /** Pause and revoke are confirmed with a typed word (coordinator decision 2026-12-22); resume is not. */
  readonly typedWord = computed(() =>
    this.pending() === 'revoke' ? 'REVOKE' : this.pending() === 'pause' ? 'PAUSE' : null,
  );
  /** The confirm stays disabled until the word is typed — without an error on opening. */
  readonly typedBlocked = computed(() => {
    const w = this.typedWord();
    return !!w && !typedMatches(this.revokeTyped(), w);
  });
  /** A problem only once something WRONG has been typed. */
  readonly lifecycleProblems = computed(() => {
    const w = this.typedWord();
    return w && this.revokeTyped().trim() !== '' && !typedMatches(this.revokeTyped(), w)
      ? [`Type ${w} to confirm.`]
      : [];
  });
  readonly lifecycleTitle = computed(() => {
    const p = this.pending();
    const m = this.mandate();
    return p && m ? `${this.actionText(p)} mandate #${m.id}` : '';
  });
  readonly lifecycleMessage = computed(() => {
    switch (this.pending()) {
      case 'pause':
        return 'Its runs stop at their next check (≤ one step); budgets and reservations are kept until it resumes.';
      case 'resume':
        return 'Its runs may be scheduled again within the remaining budget.';
      case 'revoke':
        return 'Revoking is final: its runs stop at their next check (≤ one step) and the mandate can never be reopened.';
      default:
        return '';
    }
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.editing.set(null);
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('mandates').subscribe(() => {
        if (!this.pending() && !this.editing() && !this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such mandate.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.mandate()) this.state.set(LOADING);
    this.api.mandate(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The mandate could not be read.');
        if (quiet && s.status !== 'ready' && this.mandate()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.mandate()) return;
        this.state.set(failureState<ResearchMandate>(e, 'The mandate could not be read.'));
      },
    });
    this.api.policy().subscribe({
      next: (r) => this.policy.set(r.status ? r.data : null),
      error: () => this.policy.set(null),
    });
    this.loadRuns();
    this.loadActions();
  }

  loadRuns(): void {
    this.runsState.set(LOADING);
    this.api.agentRuns({ mandateId: this.id(), itemCountPerPage: 20 }).subscribe({
      next: (r) => this.runsState.set(envelopeState(r, 'The runs could not be read.', pagedEmpty)),
      error: (e: unknown) => this.runsState.set(failureState(e, 'The runs could not be read.')),
    });
  }

  loadActions(): void {
    this.actionsState.set(LOADING);
    this.api.agentActions({ mandateId: this.id(), itemCountPerPage: 25 }).subscribe({
      next: (r) =>
        this.actionsState.set(envelopeState(r, 'The tool calls could not be read.', pagedEmpty)),
      error: (e: unknown) =>
        this.actionsState.set(failureState(e, 'The tool calls could not be read.')),
    });
  }

  openEdit(mode: Mode): void {
    const m = this.mandate();
    if (!m) return;
    const spec = specFromMandate(m);
    this.editInitial.set(spec);
    this.editSpec.set(spec);
    this.editTyped.set('');
    this.editing.set(mode);
  }

  sendEdit(): void {
    const m = this.mandate();
    const spec = this.editSpec();
    const mode = this.editing();
    if (!m || !spec || !mode) return;
    this.busy.set(true);
    this.api.updateMandate(m.id, { expectedVersion: m.version, mode, spec }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.editConfirm.set(false);
        this.handleWrite(r, mode === 'narrow' ? 'Mandate narrowed.' : 'Mandate extended.', () =>
          this.editing.set(null),
        );
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.editConfirm.set(false);
        this.notice.set({ tone: 'bad', text: writeFailure(e).message });
      },
    });
  }

  askLifecycle(a: MandateAction): void {
    this.dialogError.set(null);
    this.revokeTyped.set('');
    this.pending.set(a);
  }

  closeLifecycle(): void {
    if (!this.busy()) this.pending.set(null);
  }

  sendLifecycle(reason: string): void {
    const m = this.mandate();
    const a = this.pending();
    if (!m || !a || this.typedBlocked()) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api.changeMandate(m.id, a, { expectedVersion: m.version, reason }).subscribe({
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
        this.handleWrite(
          r,
          `Mandate ${a === 'pause' ? 'paused' : a === 'resume' ? 'resumed' : 'revoked'}.`,
        );
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e).message);
      },
    });
  }

  private handleWrite(r: ResponseData<ResearchMandate>, okText: string, onOk?: () => void): void {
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
          text: `The mandate changed since this page loaded (${msg}). It was reloaded — check it and try again.`,
        });
        this.editing.set(null);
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
    this.loadRuns();
    this.loadActions();
  }

  actionText(a: MandateAction): string {
    return a === 'pause' ? 'Pause' : a === 'resume' ? 'Resume' : 'Revoke';
  }
  tone(s: string): string {
    return mandateTone(s);
  }
  runToneOf(s: string): string {
    return runTone(s);
  }
  decisionToneOf(d: string): string {
    return decisionTone(d);
  }
  decisionLabelOf(d: string): string {
    return decisionLabel(d);
  }
  costOf(c: string): string {
    return actionCost(c).text;
  }
  seconds(s: number): string {
    return formatSeconds(s);
  }
  list(xs: readonly string[] | null | undefined, empty: string): string {
    return xs?.length ? xs.join(', ') : empty;
  }
  ids(xs: readonly number[] | null | undefined, empty: string): string {
    return xs?.length ? xs.map((x) => `#${x}`).join(', ') : empty;
  }
}
