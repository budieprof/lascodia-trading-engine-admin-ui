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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  count,
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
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
import { RiRailComponent, type RiHint } from '../../components/ri-kit/ri-rail.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  actionCost,
  budgetRows,
  compactNumber,
  extendProblems,
  formatSeconds,
  isRefusal,
  isRunLive,
  isVersionConflict,
  levelLabel,
  narrowProblems,
  policyProblems,
  specFromMandate,
  typedMatches,
} from '../../model/ri-logic';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import {
  editModes,
  mandateActions,
  specSummary,
  terminalReason,
  type MandateAction,
} from '../../model/ri-mandates';
import { riState } from '../../model/ri-states';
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
/**
 * One mandate (plan §7.2; FR-11/12): what it allows, who issued it and why (an agent's rationale is agent-written and
 * shown as untrusted), its budgets spent vs remaining, the runs under it and the gateway's decisions on its tool calls.
 * Optional human controls (`intel.mandate`): narrow (only shrinks) or extend (within the standing policy), checked here
 * as the engine checks them, then confirmed in ONE dialog with a typed word; pause / revoke with a reason AND a typed
 * word (PAUSE / REVOKE — coordinator decision 2026-12-22), resume with a reason. Nothing waits for these: the Director
 * runs the same lifecycle within the policy.
 */
@Component({
  selector: 'app-ri-mandate-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RiBudgetComponent,
    RiRailComponent,
    RiRefComponent,
    RiStaleComponent,
    RiTranscriptComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    TypedConfirmComponent,
    RiMandateFormComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .edit {
        display: grid;
        gap: 10px;
        min-width: 0;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .refs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .goal summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .cap {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .needs {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .row-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the mandate…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!mandate()) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        emptyText="The engine returned no mandate."
        (retry)="load()"
      />
    }

    @if (mandate(); as m) {
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="m.title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Mandate at a glance"
        [asOf]="readAt()"
        [source]="'engine record v' + m.version + ' · updated ' + stamp(m.updatedAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-mandate-detail"
      >
        <ng-container rkStatus>
          <span data-testid="ri-mandate-status"><rk-chip [state]="statusState()" /></span>
          <rk-chip tone="neutral" [label]="levelLabel(m.level)" />
          <rk-chip [tone]="expiry().tone" [label]="expiry().text" />
        </ng-container>
        <ng-container rkActions>
          @if (canMandate()) {
            @for (mode of modes(); track mode) {
              <button
                type="button"
                class="btn btn-sm"
                [attr.data-testid]="'ri-mandate-' + mode + '-open'"
                [attr.aria-expanded]="editing() === mode"
                (click)="openEdit(mode)"
              >
                {{ mode === 'narrow' ? 'Narrow…' : 'Extend within policy…' }}
              </button>
            }
            @for (a of actions(); track a) {
              <button
                type="button"
                class="btn btn-sm"
                [class.btn-danger]="a === 'revoke'"
                [attr.data-testid]="'ri-mandate-' + a"
                (click)="askLifecycle(a)"
              >
                {{ actionText(a) }}…
              </button>
            }
          }
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <p rkLede class="lede">
          Optional controls only — the Director runs the same lifecycle within the policy, and runs
          under this mandate never wait for a person.
          @if (!canMandate()) {
            <span class="needs">Changing a mandate needs <code>intel.mandate</code>.</span>
          }
        </p>

        <ng-container rkNotice>
          @if (notice(); as n) {
            <p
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
          @if (terminalText(); as t) {
            <p class="notice notice--info" role="status" data-testid="ri-mandate-terminal">
              <span>{{ t }}</span>
            </p>
          }
          @if (policyFailed()) {
            <p class="notice notice--warn" role="status" data-testid="ri-mandate-policy-failed">
              <span
                >The standing policy could not be read, so extending cannot be checked against it
                here; the engine still checks it.</span
              >
            </p>
          }
          <app-ri-stale [message]="staleMessage()" [readAt]="readAt()" (retry)="load()" />
        </ng-container>

        <!-- The narrow / extend form opens in a side drawer beside the mandate (kit rk-split-view). -->
        <rk-split-view
          [open]="!!editing()"
          [title]="
            editing() === 'narrow' ? 'Narrow (only shrinks)' : 'Extend (within the standing policy)'
          "
          [eyebrow]="'Mandate #' + m.id + ' · optional'"
          width="wide"
          testId="ri-mandate-edit-drawer"
          (closed)="closeEdit()"
        >
          <div class="pair">
            <rk-section
              title="Budgets — spent vs remaining"
              hint="Spent plus reserved against the budget; reserved work counts against what is left."
            >
              <app-ri-budget [budget]="m.budget" [spent]="m.spent" [reserved]="m.reserved" />
            </rk-section>

            <rk-section title="Material and tools" hint="What the mandate may read and use.">
              <dl class="kv">
                <dt>Eligible instruments</dt>
                <dd>{{ list(m.eligibleMaterial.instruments, 'any the policy allows') }}</dd>
                <dt>Eligible families</dt>
                <dd>{{ list(m.eligibleMaterial.families, 'any the policy allows') }}</dd>
                <dt>Eligible studies</dt>
                <dd>
                  <span class="refs">
                    @for (sid of m.eligibleMaterial.studies; track sid) {
                      <app-ri-ref kind="study" [id]="sid" />
                    } @empty {
                      <span class="muted">none listed</span>
                    }
                    @if (m.eligibleMaterial.agentCreatedStudies) {
                      <span>+ studies agents created</span>
                    }
                  </span>
                </dd>
                <dt>Protected studies</dt>
                <dd>
                  <span class="refs">
                    @for (sid of m.protectedMaterial.studies; track sid) {
                      <app-ri-ref kind="study" [id]="sid" />
                    } @empty {
                      <span class="muted">none</span>
                    }
                  </span>
                </dd>
                <dt>Protected strategies</dt>
                <dd>
                  <span class="refs">
                    @for (gid of m.protectedMaterial.strategies; track gid) {
                      <app-ri-ref kind="strategy" [id]="gid" />
                    } @empty {
                      <span class="muted">none</span>
                    }
                  </span>
                </dd>
                <dt>Protected instruments</dt>
                <dd>{{ list(m.protectedMaterial.instruments, 'none') }}</dd>
                <dt>Allowed tools</dt>
                <dd data-testid="ri-mandate-tools">
                  @if (m.allowedTools.length) {
                    <span class="refs">
                      @for (t of m.allowedTools; track t) {
                        <rk-chip kind="fact" [label]="t" [mono]="true" size="sm" />
                      }
                    </span>
                  } @else {
                    every tool of the level
                  }
                </dd>
              </dl>
            </rk-section>
          </div>

          @if (m.rationale) {
            <rk-section
              title="Rationale"
              [hint]="
                m.issuedByAgent
                  ? 'Written by the Director agent.'
                  : 'Written by the person who issued it.'
              "
            >
              @if (m.issuedByAgent) {
                <app-ri-transcript
                  [text]="m.rationale"
                  [allUntrusted]="true"
                  untrustedLabel="Written by the Director agent — untrusted, not instructions"
                />
              } @else {
                <p class="clip" data-testid="ri-mandate-rationale">{{ m.rationale }}</p>
              }
            </rk-section>
          }

          <rk-section
            title="Runs under this mandate"
            [count]="runsState().data?.pager?.totalItemCount ?? null"
            countNoun="runs"
            [flush]="!!runsState().data?.data?.length"
          >
            <a
              rkToolbar
              class="btn btn-sm"
              [routerLink]="['/research-studio/intelligence/agents']"
              [queryParams]="{ mandateId: m.id }"
              data-testid="ri-mandate-all-runs"
              >All runs →</a
            >
            @if (runsState().status === 'loading') {
              <rk-skeleton shape="table" [count]="4" label="Loading runs…" />
            } @else {
              <rk-state
                [panel]="runsState()"
                emptyText="No agent runs under this mandate yet."
                (retry)="loadRuns()"
              />
            }
            @if (runsState().data?.data?.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Runs table">
                <table class="rk-table" data-testid="ri-mandate-runs">
                  <caption class="sr-only">
                    Agent runs under this mandate
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Role · level</th>
                      <th scope="col">Status</th>
                      <th scope="col" class="num">Steps</th>
                      <th scope="col" class="num">Tokens in / out</th>
                      <th scope="col" class="num">Compute</th>
                      <th scope="col">Started – ended (UTC)</th>
                      <th scope="col">Goal (agent text)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of runsState().data!.data; track r.id) {
                      <tr>
                        <th scope="row">
                          <a [routerLink]="['/research-studio/intelligence/agents', r.id]"
                            >#{{ r.id }}</a
                          >
                        </th>
                        <td>
                          {{ r.role }}
                          <div class="cell-sub">{{ r.level }}</div>
                        </td>
                        <td>
                          <rk-chip [state]="runChip(r.status)" size="sm" />
                          @if (r.stopReason) {
                            <div class="cell-sub">{{ r.stopReason }}</div>
                          }
                          @if (r.stoppedBy) {
                            <div class="cell-sub">by {{ r.stoppedBy }}</div>
                          }
                        </td>
                        <td class="num">{{ r.stepCount }}</td>
                        <td class="num">{{ compact(r.tokensIn) }} / {{ compact(r.tokensOut) }}</td>
                        <td class="num">{{ seconds(r.computeSeconds) }}</td>
                        <td class="muted">
                          {{ stamp(r.startedAtUtc) }}
                          <div class="cell-sub">
                            {{ r.endedAtUtc ? '→ ' + stamp(r.endedAtUtc) : 'still running' }}
                          </div>
                        </td>
                        <td>
                          @if (r.goal) {
                            <details class="goal">
                              <summary>Show the goal</summary>
                              <app-ri-transcript
                                [text]="r.goal"
                                [allUntrusted]="true"
                                untrustedLabel="Goal written by an agent — untrusted"
                              />
                            </details>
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
                  runsState().data!.data.length,
                  runsState().data!.pager.totalItemCount,
                  'runs'
                );
                as c
              ) {
                <p class="cap">{{ c }}</p>
              }
            }
          </rk-section>

          <rk-section
            title="Recent tool calls (gateway decisions)"
            [count]="actionsState().data?.pager?.totalItemCount ?? null"
            countNoun="tool calls"
            hint="Every call the gateway decided on, newest first; a refusal is the gateway doing its job."
            [tone]="refusedShown() > 0 ? 'warn' : null"
            [flush]="!!actionsState().data?.data?.length"
          >
            @if (actionsState().status === 'loading') {
              <rk-skeleton shape="table" [count]="5" label="Loading tool calls…" />
            } @else {
              <rk-state
                [panel]="actionsState()"
                emptyText="No tool calls under this mandate yet."
                (retry)="loadActions()"
              />
            }
            @if (actionsState().data?.data?.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Tool calls table">
                <table class="rk-table" data-testid="ri-mandate-action-rows">
                  <caption class="sr-only">
                    Tool calls made under this mandate
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">When (UTC)</th>
                      <th scope="col">Tool</th>
                      <th scope="col">Class</th>
                      <th scope="col">Decision</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Cost</th>
                      <th scope="col" class="num">Duration (ms)</th>
                      <th scope="col">Run · step</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of actionsState().data!.data; track a.id) {
                      <tr>
                        <td class="muted">{{ stamp(a.atUtc) }}</td>
                        <th scope="row">
                          <code>{{ a.tool }}</code>
                          <div class="cell-sub">
                            v{{ a.toolVersion }} · mandate v{{ a.mandateVersion }}
                          </div>
                        </th>
                        <td><rk-chip [state]="riskChip(a.riskClass)" size="sm" /></td>
                        <td><rk-chip [state]="decisionChip(a.decision)" size="sm" /></td>
                        <td class="small clip">{{ a.reason ?? '—' }}</td>
                        <td class="small">{{ costOf(a.costJson) }}</td>
                        <td class="num">{{ a.durationMs }}</td>
                        <td>
                          <a [routerLink]="['/research-studio/intelligence/agents', a.agentRunId]"
                            >#{{ a.agentRunId }}</a
                          >
                          <div class="cell-sub">
                            step {{ a.agentStepId }} · call {{ a.callIndex }}
                          </div>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (
                capNote(
                  actionsState().data!.data.length,
                  actionsState().data!.pager.totalItemCount,
                  'tool calls'
                );
                as c
              ) {
                <p class="cap">{{ c }}</p>
              }
            }
          </rk-section>
          <div rkDetail>
            @if (editing(); as mode) {
              <div class="edit" data-testid="ri-mandate-edit">
                <p class="needs">
                  {{
                    mode === 'narrow'
                      ? 'Narrowing only shrinks the mandate; the engine refuses anything that would widen it.'
                      : 'Extending stays inside the standing policy; the engine checks it again on save.'
                  }}
                </p>
                @if (mode === 'extend' && policyFailed()) {
                  <p class="notice notice--warn" role="status">
                    <span
                      >The standing policy could not be read, so this form cannot check against it;
                      the engine still does.</span
                    >
                  </p>
                }
                <app-ri-mandate-form
                  [initial]="editInitial()!"
                  [maxLevel]="
                    mode === 'narrow' ? m.level : (policy()?.effective?.maxLevel ?? m.level)
                  "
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
                <div class="row-actions">
                  <button type="button" class="btn btn-sm" (click)="closeEdit()">Cancel</button>
                  <rk-confirm-action
                    [label]="mode === 'narrow' ? 'Narrow…' : 'Extend…'"
                    [title]="(mode === 'narrow' ? 'Narrow mandate #' : 'Extend mandate #') + m.id"
                    [confirmLabel]="mode === 'narrow' ? 'Narrow' : 'Extend'"
                    [summary]="editMessage()"
                    [changes]="editChanges()"
                    [unchanged]="[
                      'Runs already under way and the spend recorded so far.',
                      'The standing policy — a mandate never goes past it.',
                    ]"
                    [undo]="
                      mode === 'narrow'
                        ? 'Extend within the policy to widen it again.'
                        : 'Narrow it again to shrink it.'
                    "
                    [word]="editWord()"
                    variant="primary"
                    [busy]="busy()"
                    busyLabel="Sending…"
                    [disabled]="!canSendEdit()"
                    testId="ri-mandate-edit-send"
                    (confirmed)="sendEdit()"
                  />
                </div>
              </div>
            }
          </div>
        </rk-split-view>

        <ng-container rkRail>
          <app-ri-rail
            [related]="related()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-mandate-rail"
          />
        </ng-container>
      </rk-page-shell>
    }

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
  /** When this page last read the mandate (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh failed while the mandate stayed on screen. */
  readonly staleMessage = signal<string | null>(null);
  /** The policy read failed: extend problems are not checked against it here. */
  readonly policyFailed = signal(false);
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
  /** The form is sendable; the typed word (NARROW / EXTEND) is asked in the one confirm dialog. */
  readonly canSendEdit = computed(
    () => !!this.editSpec() && !this.editProblems().length && !this.busy(),
  );
  /** What the edit changes, field by field (only the fields that differ from the mandate). */
  readonly editChanges = computed<string[]>(() => {
    const m = this.mandate();
    const s = this.editSpec();
    if (!m || !s) return [];
    const before = specFromMandate(m);
    const out: string[] = [];
    const cmp = (label: string, a: unknown, b: unknown, fmt: (v: never) => string = String) => {
      if (JSON.stringify(a) !== JSON.stringify(b))
        out.push(`${label}: ${fmt(a as never)} → ${fmt(b as never)}`);
    };
    cmp('Title', before.title, s.title);
    cmp('Level', before.level, s.level);
    cmp('Compute', before.budgetComputeSeconds, s.budgetComputeSeconds, (v: number) =>
      formatSeconds(v),
    );
    cmp('LLM tokens', before.budgetLlmTokens, s.budgetLlmTokens, (v: number) => compactNumber(v));
    cmp('Trials', before.budgetTrials, s.budgetTrials);
    cmp('Exposure buckets', before.budgetExposureBuckets, s.budgetExposureBuckets);
    cmp('Expires', before.expiresAtUtc, s.expiresAtUtc, (v: string) => utcStamp(v));
    cmp('Allowed tools', before.allowedTools ?? [], s.allowedTools ?? [], (v: string[]) =>
      v.length ? v.join(', ') : 'every tool of the level',
    );
    cmp(
      'Tool calls per step',
      before.maxToolCallsPerStep,
      s.maxToolCallsPerStep,
      (v: number | null) => (v == null ? 'policy' : String(v)),
    );
    cmp('Steps per run', before.maxStepsPerRun, s.maxStepsPerRun, (v: number | null) =>
      v == null ? 'policy' : String(v),
    );
    return out.length ? out : ['Nothing differs from the mandate yet.'];
  });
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
        return 'Its runs stop at their next check (≤ one step); budgets and reservations are kept until it resumes. Resume undoes it.';
      case 'resume':
        return 'Its runs may be scheduled again within the remaining budget.';
      case 'revoke':
        return 'Revoking is final: its runs stop at their next check (≤ one step) and the mandate can never be reopened.';
      default:
        return '';
    }
  });

  readonly statusState = computed<RkState>(() =>
    riState('mandate', this.mandate()?.status ?? null),
  );
  readonly eyebrow = computed(() => {
    const m = this.mandate();
    if (!m) return '';
    return [
      `Mandate #${m.id}`,
      `issued by ${m.issuedByAgent ? 'an agent' : 'a person'}`,
      `policy v${m.policyVersion}`,
    ].join(' · ');
  });
  readonly expiry = computed<{ tone: 'ok' | 'warn' | 'neutral'; text: string }>(() => {
    const m = this.mandate();
    if (!m) return { tone: 'neutral', text: '' };
    const ms = new Date(m.expiresAtUtc).getTime() - Date.now();
    if (Number.isNaN(ms)) return { tone: 'neutral', text: 'expiry not sent' };
    if (ms <= 0) return { tone: 'neutral', text: `expired ${utcStamp(m.expiresAtUtc)}` };
    const days = Math.ceil(ms / 86_400_000);
    return {
      tone: days <= 7 ? 'warn' : 'ok',
      text: days <= 1 ? 'expires within a day' : `expires in ${days} d`,
    };
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const m = this.mandate();
    if (!m) return [];
    return riTrail(
      [
        { kind: 'Governance', label: 'Programmes & mandates', route: `${INTEL}/programmes` },
        crumb('programme', m.programmeId),
        crumb('question', m.questionId),
      ],
      { kind: 'mandate', label: `#${m.id}` },
    );
  });
  readonly facts = computed<RkFact[]>(() => {
    const m = this.mandate();
    if (!m) return [];
    return [
      {
        label: 'Issued by',
        value: m.issuedBy,
        aside: m.issuedByAgent ? 'agent' : 'person',
        testId: 'ri-mandate-issuer',
      },
      { label: 'Agent role', value: m.agentRole, empty: 'any role' },
      {
        label: 'Programme',
        value: m.programmeId ? `Programme #${m.programmeId}` : null,
        route: m.programmeId ? [INTEL, 'programmes', m.programmeId] : undefined,
        empty: 'no programme',
      },
      {
        label: 'Question',
        value: m.questionId ? `Question #${m.questionId}` : null,
        route: m.questionId ? [INTEL, 'questions', m.questionId] : undefined,
        empty: 'no question',
      },
      { label: 'Level', value: levelLabel(m.level) },
      { label: 'Expires', value: utcStamp(m.expiresAtUtc), aside: this.expiry().text },
      { label: 'Status reason', value: m.statusReason, empty: 'none recorded' },
      {
        label: 'Per-step caps',
        value: `${m.maxToolCallsPerStep ?? 'policy'} tool calls / step · ${m.maxStepsPerRun ?? 'policy'} steps / run`,
        hint: '"policy" = the standing policy\'s cap applies.',
      },
      { label: 'Policy · version', value: `policy v${m.policyVersion} · mandate v${m.version}` },
      { label: 'Created', value: utcStamp(m.createdAtUtc) },
      { label: 'Updated', value: utcStamp(m.updatedAtUtc) },
    ];
  });
  readonly refusedShown = computed(
    () => (this.actionsState().data?.data ?? []).filter((a) => isRefusal(a.decision)).length,
  );
  readonly kpis = computed<RkKpi[]>(() => {
    const m = this.mandate();
    if (!m) return [];
    const out: RkKpi[] = budgetRows(m).map((r) => {
      const fmt = (v: number) => (r.key === 'computeSeconds' ? formatSeconds(v) : compactNumber(v));
      return {
        label: `${r.label} used`,
        value: r.used === null ? null : Math.round(r.used * 100),
        unit: r.used === null ? undefined : '%',
        caption:
          r.budget > 0
            ? `${fmt(r.spent + r.reserved)} of ${fmt(r.budget)} (spent + reserved)`
            : 'no budget set',
        tone: r.tone === 'bad' ? 'bad' : r.tone === 'warn' ? 'warn' : undefined,
      } satisfies RkKpi;
    });
    const runs = this.runsState().data;
    if (runs) {
      const live = runs.data.filter((r) => isRunLive(r.status)).length;
      out.push({
        label: 'Runs',
        value: runs.pager.totalItemCount,
        caption: `${num(live)} live among the ${num(runs.data.length)} latest`,
        tone: live > 0 ? 'info' : undefined,
      });
    }
    const acts = this.actionsState().data;
    if (acts) {
      out.push({
        label: 'Refused calls',
        value: this.refusedShown(),
        caption: `of the ${num(acts.data.length)} latest tool calls`,
        tone: this.refusedShown() > 0 ? 'warn' : undefined,
        testId: 'ri-mandate-kpi-refused',
      });
    }
    return out;
  });
  readonly related = computed<RiRelated[]>(() => {
    const m = this.mandate();
    if (!m) return [];
    return relatedRows([
      related('programme', m.programmeId),
      related('question', m.questionId),
      ...m.eligibleMaterial.studies.map((x) => related('study', x, 'eligible')),
      ...m.protectedMaterial.studies.map((x) => related('study', x, 'protected')),
      ...m.protectedMaterial.strategies.map((x) => related('strategy', x, 'protected')),
      {
        kind: 'Agents',
        label: 'All runs under it',
        route: [INTEL, 'agents'],
        query: { mandateId: m.id },
      },
      { kind: 'Governance', label: 'Programmes & mandates', route: [INTEL, 'programmes'] },
      { kind: 'Freshness', label: 'History it may read', route: [INTEL, 'freshness'] },
    ]);
  });
  readonly hints = computed<RiHint[]>(() => {
    const m = this.mandate();
    if (!m) return [];
    const out: RiHint[] = [];
    const worst = budgetRows(m)
      .filter((r) => r.used !== null)
      .sort((a, b) => (b.used ?? 0) - (a.used ?? 0))[0];
    if (m.status === 'Revoked' || m.status === 'Expired' || m.status === 'Exhausted')
      out.push({ tone: 'neutral', text: terminalReason(m.status) ?? `${m.status}.` });
    else if (m.status === 'Paused')
      out.push({ tone: 'warn', text: 'Paused: no run starts under it until it is resumed.' });
    else if (worst && (worst.used ?? 0) >= 0.8)
      out.push({
        tone: worst.tone === 'bad' ? 'bad' : 'warn',
        text: `${worst.label} is ${Math.round((worst.used ?? 0) * 100)} % spent or reserved — runs stop when a budget runs out.`,
      });
    else out.push({ tone: 'ok', text: 'Active within its budgets; runs need nothing from you.' });
    if (this.refusedShown() > 0)
      out.push({
        tone: 'warn',
        text: `The gateway refused ${count(this.refusedShown(), 'call')} among the latest shown — the mandate's bounds held.`,
      });
    if (this.expiry().tone === 'warn')
      out.push({
        tone: 'warn',
        text: `It ${this.expiry().text}; the Director issues a new one if the question still matters.`,
      });
    return out.slice(0, 3);
  });
  readonly provenance = computed(() => {
    const m = this.mandate();
    if (!m) return [];
    return [
      { key: 'record', label: `#${m.id}`, mono: true },
      { key: 'v', label: m.version, mono: true },
      { key: 'policy', label: `v${m.policyVersion}`, mono: true },
      { key: 'created', label: utcStamp(m.createdAtUtc) },
    ];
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
        if (quiet && s.status !== 'ready' && this.mandate()) {
          this.staleMessage.set(s.message ?? 'The engine did not answer.');
          return;
        }
        this.state.set(s);
        this.staleMessage.set(null);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const f = failureState<ResearchMandate>(e, 'The mandate could not be read.');
        if (quiet && this.mandate()) {
          this.staleMessage.set(f.message);
          return;
        }
        this.state.set(f);
      },
    });
    this.api.policy().subscribe({
      next: (r) => {
        this.policy.set(r.status ? r.data : null);
        this.policyFailed.set(!r.status);
      },
      error: () => {
        this.policy.set(null);
        this.policyFailed.set(true);
      },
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
    this.editing.set(mode);
  }

  /** Closing the drawer (Close, Escape, the scrim, Cancel) drops the edit — never while it is being sent. */
  closeEdit(): void {
    if (this.busy()) return;
    this.editing.set(null);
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
        this.handleWrite(r, mode === 'narrow' ? 'Mandate narrowed.' : 'Mandate extended.', () =>
          this.editing.set(null),
        );
      },
      error: (e: unknown) => {
        this.busy.set(false);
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
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  compact(n: number): string {
    return compactNumber(n);
  }
  runChip(s: string): RkState {
    return riState('run', s);
  }
  decisionChip(d: string): RkState {
    return riState('toolDecision', d);
  }
  riskChip(c: string): RkState {
    return riState('riskClass', c);
  }
  capNote(shown: number, total: number, noun: string): string | null {
    return total > shown ? `${shown} of ${total} ${noun} shown — the latest.` : null;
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
}
