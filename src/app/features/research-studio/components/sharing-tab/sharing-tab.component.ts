import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RkChipComponent, type RkState } from '@shared/components/research-kit';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { GOVERNANCE_STYLES } from '../governance-styles';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { ReasonDialogComponent } from '../reason-dialog/reason-dialog.component';
import { ShareFormComponent } from '../share-form/share-form.component';
import { ProposalCardComponent } from '../proposal-card/proposal-card.component';
import { SchedulesPanelComponent } from '../schedules-panel/schedules-panel.component';
import { QuarantineReviewComponent } from '../quarantine-review/quarantine-review.component';
import { OwnerPickerComponent } from '../owner-picker/owner-picker.component';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  ROLE_TEXT,
  acceptOffer,
  acceptanceReading,
  limitsText,
  proposalLimitProblems,
  personIdFromUserKey,
  proposalProblems,
  shareRefusal,
  shareState,
  studyRole,
  visibilityChangeText,
  visibilityText,
} from '../../model/governance';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import type {
  EffectiveDataUsePolicy,
  ExperimentLimits,
  ResearchProposal,
  ResearchQuarantine,
  ResearchStudyShare,
  StudyOwnerCandidate,
} from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';
import { engineUtcMs, personText } from '../../model/studio-format';

type ReasonAction =
  | { kind: 'revoke'; share: ResearchStudyShare }
  | { kind: 'claim' }
  | { kind: 'quarantine' }
  | { kind: 'reject'; proposal: ResearchProposal };

/**
 * "Sharing & experiments" (W8): who sees this study and why (visibility, owner, the caller's role), its read-only
 * shares (grant — owner only — and revoke — owner or research manager), the research manager's actions (name an owner,
 * quarantine the study and review its quarantines), the experiment proposals as approval cards (a person accepts or
 * rejects; a person holding studio.propose may propose from the current draft) and the study's schedules. A recipient
 * sees the read-only notice and no controls. The engine re-checks every request.
 */
@Component({
  selector: 'app-rs-sharing-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    ConfirmDialogComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    ShareFormComponent,
    ProposalCardComponent,
    SchedulesPanelComponent,
    QuarantineReviewComponent,
    OwnerPickerComponent,
    RouterLink,
    RkChipComponent,
  ],
  template: `
    @if (study(); as s) {
      @if (readOnlyReason()) {
        <p class="note note--warn" role="status" data-testid="rs-sharing-readonly">
          {{ readOnlyReason() }}
        </p>
      }
      <!-- Two groups (2026-12-22 redesign): who can see the study, then the experiments proposed or scheduled on it. -->
      <div class="grp" role="group" aria-labelledby="rs-grp-access" data-testid="rs-sharing-access">
        <p class="grp-title" id="rs-grp-access">Access</p>
        <!-- Access and visibility -->
        <section class="gv-card" aria-labelledby="rs-vis-title" data-testid="rs-visibility">
          <header class="gv-head">
            <h3 id="rs-vis-title">Who sees this study</h3>
            <!-- Private is the normal state of a study: a neutral chip, never the error tone. -->
            <span data-testid="rs-visibility-badge"
              ><rk-chip [state]="visibilityState()" size="sm"
            /></span>
          </header>
          <p data-testid="rs-role">{{ roleText() }}</p>
          <p class="muted small">
            {{ visibilityLine() }} Owner:
            <span data-testid="rs-owner-name">{{
              personText(
                s.ownerDisplayName,
                s.ownerAdminUserId,
                'none (a research manager names one)'
              )
            }}</span>.
          </p>
          @if (role() === 'recipient' && s.access; as a) {
            <p class="note" role="status">
              Your share covers
              {{
                a.wholeStudy
                  ? 'the whole study'
                  : a.revisionIds.length + ' revision(s) and ' + a.runIds.length + ' run(s)'
              }}
              with {{ a.rights.length ? 'the rights ' + a.rights.join(', ') : 'the summary only' }}.
              You cannot edit, run, fork, release, export beyond those rights, or share it on.
            </p>
          }
          @if (role() === 'owner' && readOnly() && readOnlyReason()) {
            <!-- The page's one write gate names the actual block (archived / read-only share / quarantine). -->
            <p class="muted small" data-testid="rs-visibility-readonly">{{ readOnlyReason() }}</p>
          } @else if (s.isArchived && role() === 'owner') {
            <p class="muted small" data-testid="rs-visibility-archived">
              The study is archived: restore it from History before changing who sees it.
            </p>
          } @else if (canChangeVisibility()) {
            <button
              type="button"
              class="btn"
              (click)="askVisibility()"
              data-testid="rs-visibility-change"
            >
              Make {{ s.visibility === 'Private' ? 'visible to the organisation' : 'private' }}…
            </button>
          } @else if (role() === 'owner' && !hasShare()) {
            <p class="muted small">Changing visibility needs studio.share.</p>
          }
          @if (visibilityError()) {
            <p class="err" role="alert">{{ visibilityError() }}</p>
          }
        </section>

        <!-- Shares -->
        @if (role() === 'owner' || role() === 'manager') {
          <section class="gv-card" aria-labelledby="rs-shares-title" data-testid="rs-shares">
            <header class="gv-head">
              <h3 id="rs-shares-title">Read-only shares</h3>
              <label class="check small"
                ><input
                  type="checkbox"
                  [ngModel]="showRevoked()"
                  (ngModelChange)="showRevoked.set($event)"
                />
                Show revoked and expired</label
              >
            </header>
            <app-rs-panel-state
              [state]="shares()"
              emptyText="Not shared with anyone."
              (retry)="loadShares()"
            />
            @if (visibleShares().length) {
              <div class="tbl-wrap" tabindex="0" role="region" aria-label="Shares table">
                <table class="tbl">
                  <caption class="sr-only"> Shares of this study </caption>
                  <thead>
                    <tr>
                      <th scope="col">With</th>
                      <th scope="col">Covers</th>
                      <th scope="col">Rights</th>
                      <th scope="col">Expires</th>
                      <th scope="col">Granted</th>
                      <th scope="col">State</th>
                      <th scope="col"><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (sh of visibleShares(); track sh.id) {
                      @let st = shareStateOf(sh);
                      <tr [attr.data-testid]="'rs-share-' + sh.id">
                        <td>
                          {{ sh.principalType === 'Team' ? 'Team' : 'Member' }}
                          {{ sh.principalName ?? '#' + sh.principalId }}
                          @if (sh.note) {
                            <div class="muted small">{{ sh.note }}</div>
                          }
                        </td>
                        <td>
                          @if (sh.scope === 'Revision' && sh.subjectId) {
                            Revision
                            <a
                              [routerLink]="['/research-studio', studyId()]"
                              [queryParams]="{ tab: 'history' }"
                              [attr.data-testid]="'rs-share-subject-' + sh.id"
                              >{{ revisionLabel(sh.subjectId) }}</a
                            >
                          } @else if (sh.scope === 'Run' && sh.subjectId) {
                            <a
                              [routerLink]="['/research-studio', studyId()]"
                              [queryParams]="{ tab: 'results', run: sh.subjectId }"
                              [attr.data-testid]="'rs-share-subject-' + sh.id"
                              >Run #{{ sh.subjectId }}</a
                            >
                          } @else {
                            {{ sh.scope === 'Study' ? 'Whole study' : sh.scope
                            }}{{ sh.subjectId ? ' #' + sh.subjectId : '' }}
                          }
                        </td>
                        <td>{{ sh.rights.length ? sh.rights.join(', ') : 'summary only' }}</td>
                        <td>
                          {{ sh.expiresAtUtc ? (sh.expiresAtUtc | rsUtc: 'd MMM y') : 'never' }}
                        </td>
                        <td>
                          {{ sh.grantedBy }}
                          <div class="muted small">
                            {{ sh.grantedAtUtc | rsUtc: 'd MMM y, HH:mm' }}
                          </div>
                        </td>
                        <td>
                          <rk-chip [state]="shareChip(st)" size="sm" />
                          @if (sh.revokedAtUtc) {
                            <div class="muted small">
                              by {{ sh.revokedBy }} · {{ sh.revokedAtUtc | rsUtc: 'd MMM y' }}
                              @if (sh.revokeReason) {
                                — {{ sh.revokeReason }}
                              }
                            </div>
                          }
                        </td>
                        <td>
                          @if (st === 'live' && canRevoke()) {
                            <button
                              type="button"
                              class="btn btn-sm"
                              (click)="askReason({ kind: 'revoke', share: sh })"
                              [attr.data-testid]="'rs-share-revoke-' + sh.id"
                            >
                              Revoke…
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (shareBlocked(); as why) {
              <p class="note muted small" data-testid="rs-share-blocked">{{ why }}</p>
            } @else {
              <app-rs-share-form
                [studyId]="studyId()"
                [policy]="policy()"
                [revisions]="s.revisions"
                [runs]="runs()"
                (shared)="loadShares()"
              />
            }
          </section>
        }

        <!-- Quarantine and research-manager actions -->
        <section class="gv-card" aria-labelledby="rs-q-title" data-testid="rs-study-quarantine">
          <header class="gv-head">
            <h3 id="rs-q-title">Quarantine</h3>
            @if (isManager()) {
              <span class="row">
                <button
                  type="button"
                  class="btn"
                  (click)="askReason({ kind: 'claim' })"
                  data-testid="rs-claim-owner"
                >
                  Name the owner…
                </button>
                @if (!s.quarantineId) {
                  <button
                    type="button"
                    class="btn"
                    (click)="askReason({ kind: 'quarantine' })"
                    data-testid="rs-quarantine-study"
                  >
                    Quarantine this study…
                  </button>
                }
              </span>
            }
          </header>
          <app-rs-panel-state
            [state]="quarantines()"
            emptyText="Nothing of this study is or was quarantined."
            (retry)="loadQuarantines()"
          />
          @if (quarantines().data?.length) {
            <app-rs-quarantine-review
              [rows]="quarantines().data!"
              [isManager]="isManager()"
              [showStudy]="false"
              caption="Quarantines of this study"
              (reviewed)="loadQuarantines(); studyChanged.emit()"
            />
          }
          @if (managerMessage()) {
            <p class="ok" role="status">{{ managerMessage() }}</p>
          }
        </section>
      </div>

      <div
        class="grp"
        role="group"
        aria-labelledby="rs-grp-exp"
        data-testid="rs-sharing-experiments"
      >
        <p class="grp-title" id="rs-grp-exp">Experiments</p>
        <!-- Proposals -->
        <section class="gv-card" aria-labelledby="rs-props-title" data-testid="rs-proposals">
          <header class="gv-head">
            <h3 id="rs-props-title">Experiment proposals</h3>
            @if (canPropose()) {
              <button
                type="button"
                class="btn"
                (click)="proposeOpen.set(!proposeOpen())"
                [attr.aria-expanded]="proposeOpen()"
                data-testid="rs-propose-open"
              >
                {{ proposeOpen() ? 'Close' : 'Propose from the draft…' }}
              </button>
            }
          </header>
          <p class="muted small">
            Proposals freeze nothing and spend nothing. The assistant offers them as approval cards;
            only a person accepts one — which freezes its revision and, with studio.run, queues its
            run under the proposal's budgets.
            @if (policy() && !policy()!.allowAssistantProposals) {
              <strong>The organisation's policy does not allow assistant proposals.</strong>
            }
          </p>
          @if (proposeOpen() && canPropose()) {
            <form class="pform" (ngSubmit)="propose()" aria-label="Propose an experiment">
              <p class="muted small">
                Proposes the CURRENT draft{{ dirty() ? ' (including your unsaved edits)' : '' }}
                against the latest revision, for someone (you included) to accept.
              </p>
              @if (limitsLine(); as ll) {
                <p class="muted small" data-testid="rs-propose-limits">Engine limits: {{ ll }}.</p>
              }
              <label class="col"
                >Why<input
                  class="input"
                  name="preason"
                  maxlength="2000"
                  [ngModel]="pReason()"
                  (ngModelChange)="pReason.set($event)"
                  data-testid="rs-propose-reason"
              /></label>
              <div class="row">
                <label class="col"
                  >Trial budget<input
                    class="input"
                    type="number"
                    min="1"
                    name="ptb"
                    [ngModel]="pTrials()"
                    (ngModelChange)="pTrials.set(+$event || null)"
                /></label>
                <label class="col"
                  >Compute budget (s)<input
                    class="input"
                    type="number"
                    min="60"
                    name="pcb"
                    [ngModel]="pCompute()"
                    (ngModelChange)="pCompute.set(+$event || null)"
                /></label>
                <label class="check"
                  ><input
                    type="checkbox"
                    name="pq"
                    [ngModel]="pQueue()"
                    (ngModelChange)="pQueue.set($event)"
                  />
                  <span>Request a run on acceptance</span></label
                >
              </div>
              @if (proposeTouched()) {
                @for (p of proposeProblems(); track p) {
                  <p class="err">{{ p }}</p>
                }
              }
              @if (proposeError()) {
                <p class="err" role="alert">{{ proposeError() }}</p>
              }
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="busy()"
                data-testid="rs-propose-submit"
              >
                Propose…
              </button>
            </form>
          }
          <app-rs-panel-state
            [state]="proposals()"
            emptyText="No proposals for this study."
            (retry)="loadProposals()"
          />
          @for (p of openProposals(); track p.id) {
            <app-rs-proposal-card
              [proposal]="p"
              [offer]="offerFor(p)"
              [revisions]="s.revisions"
              (accept)="askAccept($event)"
              (reject)="askReason({ kind: 'reject', proposal: $event })"
              (openRun)="openRun.emit({ runId: $event })"
            />
          }
          @if (decidedProposals().length) {
            <details>
              <summary>{{ decidedProposals().length }} decided or expired proposal(s)</summary>
              @for (p of decidedProposals(); track p.id) {
                <app-rs-proposal-card
                  [proposal]="p"
                  [offer]="offerFor(p)"
                  [revisions]="s.revisions"
                  (openRun)="openRun.emit({ runId: $event })"
                />
              }
            </details>
          }
          @if (proposalMessage(); as m) {
            <p
              [class]="proposalTone() === 'warn' ? 'err' : 'ok'"
              role="status"
              data-testid="rs-proposal-message"
            >
              {{ m }}
            </p>
          }
        </section>

        <app-rs-schedules-panel
          [studyId]="studyId()"
          [revisions]="s.revisions"
          [me]="me()"
          [isManager]="s.access?.canManage ?? false"
          [canRun]="hasRun()"
          [canEdit]="hasEdit()"
          [limits]="limits()"
          [writable]="!readOnly() && role() !== 'recipient'"
          [policyRefusal]="
            policy() && !policy()!.allowScheduledExperiments
              ? 'The organisation’s data-use policy does not allow scheduled experiments.'
              : null
          "
        />
      </div>
    } @else {
      <p class="muted" role="status">Loading the study…</p>
    }

    <app-confirm-dialog
      [open]="visibilityConfirm()"
      [title]="
        'Make this study ' +
        (study()?.visibility === 'Private' ? 'visible to the organisation' : 'private') +
        '?'
      "
      [message]="visibilityConfirmText()"
      confirmLabel="Change visibility"
      [loading]="busy()"
      (confirm)="changeVisibility()"
      (cancelled)="visibilityConfirm.set(false)"
    />

    <!-- Kit §10: proposing is recorded for someone to accept — it asks first. -->
    <app-confirm-dialog
      [open]="proposeConfirm()"
      title="Propose this experiment?"
      message="Records a proposal from the current draft for a person (you included) to accept."
      confirmLabel="Propose"
      [loading]="busy()"
      (confirm)="sendProposal()"
      (cancelled)="proposeConfirm.set(false)"
    >
      <dl class="cons" data-testid="rs-propose-confirm">
        <dt>What changes</dt>
        <dd
          >A proposal card is added to this study: trial budget {{ pTrials() }} trials, compute
          budget {{ pCompute() }} s{{ pQueue() ? ', a run is requested on acceptance' : '' }}.</dd
        >
        <dt>What does not change</dt>
        <dd
          >Nothing is frozen, run or spent until a person accepts it; the saved draft is
          untouched.</dd
        >
        <dt>Undo</dt>
        <dd>Reject the proposal, or let it expire.</dd>
      </dl>
    </app-confirm-dialog>

    <app-confirm-dialog
      [open]="!!accepting()"
      [title]="'Accept proposal #' + (accepting()?.id ?? '')"
      [message]="accepting() ? offerFor(accepting()!).note : ''"
      [confirmLabel]="accepting() && offerFor(accepting()!).queueRun ? 'Accept and run' : 'Accept'"
      [loading]="busy()"
      (confirm)="accept()"
      (cancelled)="accepting.set(null)"
    >
      <label class="col"
        >Note (optional)<input
          class="input"
          maxlength="2000"
          [ngModel]="acceptNote()"
          (ngModelChange)="acceptNote.set($event)"
          data-testid="rs-proposal-accept-note"
      /></label>
      @if (acceptError()) {
        <p class="err" role="alert">{{ acceptError() }}</p>
      }
    </app-confirm-dialog>

    <app-rs-reason-dialog
      [open]="!!reasonAction()"
      [title]="reasonTitle()"
      [message]="reasonMessage()"
      [confirmLabel]="reasonConfirm()"
      [tone]="reasonAction()?.kind === 'claim' ? 'primary' : 'danger'"
      [reasonLabel]="reasonAction()?.kind === 'reject' ? 'Why reject it' : 'Reason'"
      [min]="reasonAction()?.kind === 'reject' ? 1 : 5"
      [problems]="reasonProblems()"
      [busy]="busy()"
      [error]="reasonError()"
      (confirmed)="runReason($event)"
      (cancelled)="reasonAction.set(null)"
    >
      @if (reasonAction()?.kind === 'claim') {
        <!-- The same member picker as the governance page (never a raw admin user id). -->
        <app-rs-owner-picker [studyId]="studyId()" (picked)="onOwnerPicked($event)" />
      }
    </app-rs-reason-dialog>
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      .grp {
        display: block;
        min-width: 0;
      }
      .grp + .grp {
        margin-top: 1.25rem;
      }
      .grp-title {
        margin: 0 0 0.5rem;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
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
      .pform {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 0.75rem;
        margin-bottom: 0.75rem;
      }
    `,
  ],
})
export class SharingTabComponent {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly models = inject(StudioModelsApiService);
  private readonly auth = inject(AuthService);

  // The editor page binds these (keep every one; unused ones stay for the page's contract).
  readonly personText = personText;
  readonly studyId = input(0);
  readonly study = input<ResearchStudyDetail | null>(null);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  /** The study's own block in words (archived / shared read-only / quarantined); empty when it is open to writes. */
  readonly readOnlyReason = input<string>('');
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

  readonly me = computed(() => personIdFromUserKey(this.auth.storageIdentity?.()?.userKey));
  readonly role = computed(() => studyRole(this.study(), this.me()));
  readonly roleText = computed(() => ROLE_TEXT[this.role()]);
  readonly visibilityLine = computed(() => visibilityText(this.study()?.visibility));
  readonly hasShare = computed(() => this.auth.hasPermission('studio.share'));
  readonly hasEdit = computed(() => this.auth.hasPermission('studio.edit'));
  readonly hasRun = computed(() => this.auth.hasPermission('studio.run'));
  readonly isManager = computed(() => this.auth.hasPermission('studio.manage'));
  readonly canChangeVisibility = computed(
    () =>
      this.role() === 'owner' &&
      this.hasShare() &&
      !this.readOnly() &&
      !this.study()?.quarantineId &&
      !this.study()?.isArchived,
  );
  /** Private is a study's normal state (neutral); visible to the organisation is informational. */
  readonly visibilityState = computed<RkState>(() =>
    (this.study()?.visibility ?? 'Organisation') === 'Private'
      ? {
          tone: 'neutral',
          label: 'Private',
          hint: 'Only its owner and the people it is shared with.',
        }
      : {
          tone: 'info',
          label: this.study()?.visibility ?? 'Organisation',
          hint: 'Every member holding studio.read sees it.',
        },
  );
  readonly canRevoke = computed(
    () => this.hasShare() && (this.role() === 'owner' || this.isManager()),
  );
  readonly canPropose = computed(
    () =>
      this.auth.hasPermission('studio.propose') && !this.readOnly() && this.role() !== 'recipient',
  );

  readonly policy = signal<EffectiveDataUsePolicy | null>(null);
  readonly shares = signal<PanelState<ResearchStudyShare[]>>(IDLE);
  readonly quarantines = signal<PanelState<ResearchQuarantine[]>>(IDLE);
  readonly proposals = signal<PanelState<ResearchProposal[]>>(IDLE);
  readonly showRevoked = signal(false);
  readonly busy = signal(false);

  readonly visibilityConfirm = signal(false);
  readonly visibilityError = signal<string | null>(null);
  readonly reasonAction = signal<ReasonAction | null>(null);
  readonly reasonError = signal<string | null>(null);
  readonly claimId = signal<number | null>(null);
  readonly managerMessage = signal<string | null>(null);
  readonly accepting = signal<ResearchProposal | null>(null);
  readonly acceptNote = signal('');
  readonly acceptError = signal<string | null>(null);
  readonly proposalMessage = signal<string | null>(null);
  readonly proposalTone = signal<'ok' | 'warn'>('ok');
  readonly proposeOpen = signal(false);
  readonly proposeConfirm = signal(false);
  readonly proposeTouched = signal(false);
  readonly proposeError = signal<string | null>(null);
  readonly pReason = signal('');
  readonly pTrials = signal<number | null>(4);
  readonly pCompute = signal<number | null>(1800);
  readonly pQueue = signal(true);

  readonly shareBlocked = computed(() => {
    if (!this.hasShare()) return this.role() === 'owner' ? 'Sharing needs studio.share.' : null;
    // Release review: the page's one write gate (archived / read-only share / quarantine) names the block first.
    if (this.role() === 'owner' && this.readOnly() && this.readOnlyReason())
      return this.readOnlyReason();
    return shareRefusal(this.study(), this.role(), this.policy());
  });
  readonly visibleShares = computed(() => {
    const all = this.shares().data ?? [];
    return this.showRevoked() ? all : all.filter((s) => shareState(s) === 'live');
  });
  readonly liveShares = computed(
    () => (this.shares().data ?? []).filter((s) => shareState(s) === 'live').length,
  );
  readonly visibilityConfirmText = computed(() =>
    visibilityChangeText(
      this.study()?.visibility === 'Private' ? 'Organisation' : 'Private',
      this.liveShares(),
    ),
  );
  readonly openProposals = computed(() =>
    (this.proposals().data ?? []).filter(
      (p) => p.status === 'Proposed' && (engineUtcMs(p.expiresAtUtc) ?? NaN) > Date.now(),
    ),
  );
  readonly decidedProposals = computed(() =>
    (this.proposals().data ?? []).filter(
      (p) => !(p.status === 'Proposed' && (engineUtcMs(p.expiresAtUtc) ?? NaN) > Date.now()),
    ),
  );
  /** The engine's experiment limits (`GET capabilities` → `experimentLimits`); null until read. */
  readonly limits = signal<ExperimentLimits | null>(null);
  readonly limitsLine = computed(() => {
    const l = this.limits();
    return l ? limitsText(l) : null;
  });
  readonly proposeProblems = computed(() => [
    ...proposalProblems({
      reason: this.pReason(),
      generatorName: 'person',
      generatorVersion: '1',
      trialBudget: this.pTrials(),
      computeBudgetSeconds: this.pCompute(),
    }),
    ...proposalLimitProblems(
      { trialBudget: this.pTrials(), computeBudgetSeconds: this.pCompute() },
      this.limits(),
      this.openProposals().length,
    ),
  ]);

  readonly reasonTitle = computed(() => {
    const a = this.reasonAction();
    if (!a) return '';
    switch (a.kind) {
      case 'revoke':
        return `Revoke the share with ${a.share.principalName ?? (a.share.principalType === 'Team' ? 'team' : 'member') + ' #' + a.share.principalId}`;
      case 'claim':
        return 'Name the study’s owner';
      case 'quarantine':
        return 'Quarantine this study';
      case 'reject':
        return `Reject proposal #${a.proposal.id}`;
    }
  });
  readonly reasonMessage = computed(() => {
    const a = this.reasonAction();
    if (!a) return '';
    switch (a.kind) {
      case 'revoke':
        return 'Their reads stop at once in every engine process. Revoking is recorded in the study’s history.';
      case 'claim':
        return 'For a study created before sharing existed or whose owner left. The new owner gets full access; nothing else changes.';
      case 'quarantine':
        return 'Quarantines the study and everything derived from it — runs are cancelled, live releases withdrawn, proposals and schedules stopped, shares stop reading — until a research manager clears it.';
      case 'reject':
        return 'Nothing is frozen or run. The note is kept with the proposal.';
    }
  });
  readonly reasonConfirm = computed(() => {
    const k = this.reasonAction()?.kind;
    return k === 'revoke'
      ? 'Revoke'
      : k === 'claim'
        ? 'Name owner'
        : k === 'quarantine'
          ? 'Quarantine'
          : 'Reject';
  });
  readonly reasonProblems = computed(() =>
    this.reasonAction()?.kind === 'claim' && !this.claimId() ? ['Pick the new owner.'] : [],
  );

  constructor() {
    effect(() => {
      const id = this.studyId();
      const role = this.role();
      untracked(() => {
        if (!id) return;
        this.loadPolicy();
        if (role === 'owner' || role === 'manager') this.loadShares();
        this.loadQuarantines();
        this.loadProposals();
        this.loadLimits();
      });
    });
  }

  /** The engine's limits; a failed read leaves the engine to refuse out-of-range values (its message is shown). */
  loadLimits(): void {
    this.models.capabilities().subscribe({
      next: (r) => this.limits.set(r.data?.experimentLimits ?? null),
      error: () => this.limits.set(null),
    });
  }

  shareStateOf(s: ResearchStudyShare): string {
    return shareState(s);
  }

  shareChip(st: string): RkState {
    return {
      tone: st === 'live' ? 'ok' : st === 'revoked' ? 'neutral' : 'warn',
      label: st,
    };
  }

  /** "2" for revision id 902 when the study lists it; else the id, said as an id. */
  revisionLabel(revisionId: number): string {
    const r = this.study()?.revisions.find((x) => x.id === revisionId);
    return r ? String(r.revisionNumber) : `id ${revisionId}`;
  }

  onOwnerPicked(c: StudyOwnerCandidate | null): void {
    this.claimId.set(c?.adminUserId ?? null);
  }

  offerFor(p: ResearchProposal) {
    return acceptOffer(p, {
      canEdit: this.hasEdit(),
      canRun: this.hasRun(),
      writable: !this.readOnly() && this.role() !== 'recipient',
    });
  }

  loadPolicy(): void {
    this.gov.dataPolicy().subscribe({
      next: (r) => this.policy.set(r.status && r.data ? r.data.policy : null),
      error: () => this.policy.set(null),
    });
  }

  loadShares(): void {
    this.shares.set(LOADING);
    this.gov.shares(this.studyId()).subscribe({
      next: (r) => this.shares.set(envelopeState(r, 'The shares could not be loaded.')),
      error: (e: unknown) => this.shares.set(failureState(e, 'The shares could not be loaded.')),
    });
  }

  loadQuarantines(): void {
    this.quarantines.set(LOADING);
    this.gov.quarantines({ studyId: this.studyId(), openOnly: false }).subscribe({
      next: (r) => this.quarantines.set(envelopeState(r, 'The quarantines could not be loaded.')),
      error: (e: unknown) =>
        this.quarantines.set(failureState(e, 'The quarantines could not be loaded.')),
    });
  }

  loadProposals(): void {
    this.proposals.set(LOADING);
    this.gov.proposals(this.studyId()).subscribe({
      next: (r) => this.proposals.set(envelopeState(r, 'The proposals could not be loaded.')),
      error: (e: unknown) =>
        this.proposals.set(failureState(e, 'The proposals could not be loaded.')),
    });
  }

  askVisibility(): void {
    this.visibilityError.set(null);
    this.visibilityConfirm.set(true);
  }

  changeVisibility(): void {
    const s = this.study();
    if (!s) return;
    const to = s.visibility === 'Private' ? 'Organisation' : 'Private';
    this.busy.set(true);
    this.gov.setVisibility(s.id, to).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.visibilityConfirm.set(false);
        if (!r.status) {
          this.visibilityError.set(r.message ?? 'The visibility was not changed.');
          return;
        }
        this.studyChanged.emit();
        if (this.role() === 'owner') this.loadShares();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.visibilityConfirm.set(false);
        this.visibilityError.set(writeFailure(e, 'The visibility was not changed.').message);
      },
    });
  }

  askReason(a: ReasonAction): void {
    this.reasonError.set(null);
    this.managerMessage.set(null);
    if (a.kind === 'claim') this.claimId.set(null);
    this.reasonAction.set(a);
  }

  runReason(reason: string): void {
    const a = this.reasonAction();
    if (!a) return;
    this.busy.set(true);
    this.reasonError.set(null);
    const done = (ok: boolean, message: string | null, fallback: string, after: () => void) => {
      this.busy.set(false);
      if (!ok) {
        this.reasonError.set(message ?? fallback);
        return;
      }
      this.reasonAction.set(null);
      after();
    };
    const fail = (fallback: string) => (e: unknown) => {
      this.busy.set(false);
      this.reasonError.set(writeFailure(e, fallback).message);
    };
    switch (a.kind) {
      case 'revoke':
        this.gov.revokeShare(a.share.id, reason).subscribe({
          next: (r) =>
            done(r.status, r.message, 'The share was not revoked.', () => this.loadShares()),
          error: fail('The share was not revoked.'),
        });
        return;
      case 'claim':
        this.gov.claimOwner(this.studyId(), this.claimId()!, reason).subscribe({
          next: (r) =>
            done(r.status, r.message, 'The owner was not changed.', () => {
              this.managerMessage.set(r.message ?? 'Owner named.');
              this.studyChanged.emit();
            }),
          error: fail('The owner was not changed.'),
        });
        return;
      case 'quarantine':
        this.gov.quarantineStudy(this.studyId(), reason).subscribe({
          next: (r) =>
            done(r.status, r.message, 'The study was not quarantined.', () => {
              this.managerMessage.set(r.message ?? `Quarantined (${r.data ?? 0} row(s) opened).`);
              this.loadQuarantines();
              this.studyChanged.emit();
            }),
          error: fail('The study was not quarantined.'),
        });
        return;
      case 'reject':
        this.gov
          .rejectProposal(a.proposal.id, { expectedVersion: a.proposal.version, note: reason })
          .subscribe({
            next: (r) =>
              done(r.status, r.message, 'The proposal was not rejected.', () => {
                this.proposalTone.set('ok');
                this.proposalMessage.set(r.message ?? `Proposal #${a.proposal.id} rejected.`);
                this.loadProposals();
              }),
            error: fail('The proposal was not rejected.'),
          });
        return;
    }
  }

  askAccept(p: ResearchProposal): void {
    this.acceptError.set(null);
    this.acceptNote.set('');
    this.accepting.set(p);
  }

  accept(): void {
    const p = this.accepting();
    if (!p) return;
    const offer = this.offerFor(p);
    this.busy.set(true);
    this.gov
      .acceptProposal(p.id, {
        expectedVersion: p.version,
        note: this.acceptNote().trim() || null,
        queueRun: offer.queueRun,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (!r.status) {
            this.acceptError.set(r.message ?? 'The proposal was not accepted.');
            return;
          }
          this.accepting.set(null);
          if (!r.data) {
            this.proposalMessage.set(r.message ?? `Proposal #${p.id} accepted.`);
          } else {
            const reading = acceptanceReading(r.data);
            this.proposalMessage.set(reading.text);
            this.proposalTone.set(reading.tone);
            if (reading.runId) this.openRun.emit({ runId: reading.runId });
          }
          this.studyChanged.emit();
          this.loadProposals();
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.acceptError.set(writeFailure(e, 'The proposal was not accepted.').message);
        },
      });
  }

  /** Checks the form, then asks first (kit §10); `sendProposal` writes. */
  propose(): void {
    this.proposeTouched.set(true);
    this.proposeError.set(null);
    if (this.proposeProblems().length || this.busy()) return;
    this.proposeConfirm.set(true);
  }

  sendProposal(): void {
    if (this.proposeProblems().length || this.busy()) return;
    const base = this.study()?.revisions[0]?.id ?? null;
    this.busy.set(true);
    this.gov
      .propose(this.studyId(), {
        baseRevisionId: base,
        studyJson: this.studyJson(),
        featureSource: this.featureSource(),
        reason: this.pReason().trim(),
        generatorName: 'person',
        generatorVersion: '1',
        trialBudget: this.pTrials()!,
        computeBudgetSeconds: this.pCompute()!,
        queueRun: this.pQueue(),
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.proposeConfirm.set(false);
          if (!r.status) {
            this.proposeError.set(r.message ?? 'The proposal was refused.');
            return;
          }
          this.proposeOpen.set(false);
          this.proposeTouched.set(false);
          this.pReason.set('');
          this.proposalTone.set('ok');
          this.proposalMessage.set(r.message ?? `Proposal #${r.data} recorded.`);
          this.loadProposals();
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.proposeConfirm.set(false);
          this.proposeError.set(writeFailure(e, 'The proposal was refused.').message);
        },
      });
  }
}
