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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  count,
  num,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  actionCost,
  compactNumber,
  decisionLabel,
  formatSeconds,
  isRefusal,
} from '../../model/ri-logic';
import { riLabel, riOptions, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import {
  ACTION_DECISIONS,
  AGENT_ROLES,
  AGENT_RUN_STATUSES,
  type ResearchAgentAction,
  type ResearchAgentRun,
  type ResearchIdentity,
  type ResearchRole,
} from '../../types/ri.types';
import {
  countOf,
  type AgentActionTotals,
  type AgentRunTotals,
  type RiPage,
} from '../../types/ri-totals.types';

const RUN_PAGE = 20;
const ACTION_PAGE = 50;
/** The tool filter is free text: wait for the person to stop typing before asking the engine. */
const TOOL_DEBOUNCE_MS = 350;

function positiveInt(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Refusals that are security signals (plan §12 alert "refusals by permission > 0"). */
const SECURITY_REFUSALS = new Set(['RefusedPermission', 'RefusedIrreversible']);
/** A KPI the engine did not count (an older engine without list totals) — never counted over the page. */
const NOT_COUNTED = 'not counted by the engine';

/**
 * Agent activity (plan §10 "Agent activity", FR-17; engine A3 `agent-runs/list`, `agent-actions/list`,
 * `agent-identities`, B1 `agent-roles`): every agent run with its cost and stop reason, the append-only gateway audit
 * (each tool call: decision or refusal and its reason, cost, mandate and policy versions) and the service identities
 * agents act as, with their roles. Read-only; stopping a run is on its own page (`agents/:id`). Filters and pages live in
 * the URL.
 */
@Component({
  selector: 'app-ri-agents',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
    RiTranscriptComponent,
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
      .tb {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: flex-end;
      }
      .tb label {
        display: grid;
        gap: 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .tb .input,
      .tb select {
        min-width: 0;
        max-width: 180px;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
        align-items: start;
      }
      tr.refused > * {
        background: color-mix(in srgb, var(--rk-tone-warn) 7%, transparent);
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .goal summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .goal {
        max-width: 46ch;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .mono {
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
      }
      .tools summary {
        cursor: pointer;
        color: var(--accent);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [eyebrow]="eyebrow()"
      title="Agent activity"
      [kpis]="kpis()"
      kpiLabel="Agent fleet at a glance"
      [asOf]="kpiAsOf()"
      source="agent-runs/list · agent-actions/list (engine totals)"
      testId="ri-agents-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="refreshing()" (refresh)="loadAll()" />
      </ng-container>
      <p rkLede class="lede">
        Every agent call goes through the tool gateway; refusals are recorded like executions. Read
        only — research runs on its own; stopping a run is an optional override on the run's page.
        Agent-written goals are untrusted text.
      </p>
      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="loadAll()" />
      </ng-container>

      <div data-testid="ri-agents-runs">
        <rk-section
          title="Runs"
          [count]="runs().data?.pager?.totalItemCount ?? null"
          countNoun="runs"
          hint="One row per agent run: what it cost, where it stands and why it stopped."
          [flush]="!!runs().data?.data?.length"
        >
          <div rkToolbar class="tb">
            <label>
              Status
              <select
                class="input"
                [ngModel]="status()"
                (ngModelChange)="setRunFilter('status', $event)"
                data-testid="ri-agents-status"
              >
                <option value="">Any</option>
                @for (s of runStatusOptions; track s.value) {
                  <option [value]="s.value">{{ s.label }}</option>
                }
              </select>
            </label>
            <label>
              Role
              <select
                class="input"
                [ngModel]="role()"
                (ngModelChange)="setRunFilter('role', $event)"
                data-testid="ri-agents-role"
              >
                <option value="">Any</option>
                @for (r of roles; track r) {
                  <option [value]="r">{{ r }}</option>
                }
              </select>
            </label>
            <label>
              Mandate id
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="mandateId()"
                (ngModelChange)="setRunFilter('mandateId', $event)"
                data-testid="ri-agents-mandate"
              />
            </label>
          </div>
          @if (runs().status === 'loading') {
            <div data-testid="rs-panel-loading">
              <rk-skeleton shape="table" [count]="6" label="Loading the agent runs…" />
            </div>
          } @else {
            <rk-state
              [panel]="runs()"
              [emptyText]="
                filtered()
                  ? 'No agent runs match these filters.'
                  : 'No agent runs yet. The Director starts one when it funds a step.'
              "
              (retry)="loadRuns()"
            />
          }
          @if (runs().data; as page) {
            @if (page.data.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Agent runs table">
                <table class="rk-table">
                  <caption class="sr-only"> Agent runs </caption>
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Level</th>
                      <th scope="col" class="num">Steps</th>
                      <th scope="col" class="num">Tokens in / out</th>
                      <th scope="col" class="num">Compute</th>
                      <th scope="col">Started (UTC)</th>
                      <th scope="col">Ended (UTC)</th>
                      <th scope="col">Serves</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of page.data; track r.id) {
                      <tr [attr.data-testid]="'ri-agents-run-' + r.id">
                        <th scope="row">
                          <a [routerLink]="['..', 'agents', r.id]">#{{ r.id }}</a>
                          <details class="goal">
                            <summary>Goal</summary>
                            <app-ri-transcript [text]="r.goal" [allUntrusted]="true" />
                          </details>
                        </th>
                        <td>
                          <a
                            [routerLink]="[]"
                            [queryParams]="{ role: r.role }"
                            queryParamsHandling="merge"
                            >{{ r.role }}</a
                          >
                          <div class="sub mono">{{ r.identityClientId }}</div>
                        </td>
                        <td>
                          <rk-chip [state]="state('run', r.status)" size="sm" />
                          @if (r.stopReason) {
                            <div class="sub">{{ r.stopReason }}</div>
                          }
                          @if (r.stoppedBy) {
                            <div class="sub">stopped by {{ r.stoppedBy }}</div>
                          }
                        </td>
                        <td>{{ label('level', r.level) }}</td>
                        <td class="num">{{ r.stepCount }}</td>
                        <td class="num">
                          {{ compactNumber(r.tokensIn) }} / {{ compactNumber(r.tokensOut) }}
                        </td>
                        <td class="num">{{ formatSeconds(r.computeSeconds) }}</td>
                        <td>{{ stamp(r.startedAtUtc) }}</td>
                        <td>
                          @if (r.endedAtUtc) {
                            {{ stamp(r.endedAtUtc) }}
                          } @else {
                            <span class="muted">still running</span>
                          }
                        </td>
                        <td>
                          <div class="chips">
                            <app-ri-ref kind="mandate" [id]="r.mandateId" />
                            @if (r.programmeId) {
                              <app-ri-ref kind="programme" [id]="r.programmeId" />
                            }
                            @if (r.questionId) {
                              <app-ri-ref kind="question" [id]="r.questionId" />
                            }
                          </div>
                          <div class="sub">policy v{{ r.policyVersion }}</div>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <div>
              <app-ri-pager
                [page]="runPage()"
                [size]="runSize"
                [shown]="page.data.length"
                [total]="page.pager.totalItemCount"
                label="Agent run pages"
                testId="ri-agents-runs-page"
                (go)="goRuns($event)"
              />
            </div>
          }
        </rk-section>
      </div>

      <div data-testid="ri-agents-actions">
        <rk-section
          title="Gateway audit"
          [count]="actions().data?.pager?.totalItemCount ?? null"
          countNoun="tool calls"
          hint="Append-only: every tool call with the gateway's decision. Permission and irreversibility refusals are security signals (■)."
          [tone]="(securityRefusals() ?? 0) > 0 ? 'bad' : null"
          [flush]="!!actions().data?.data?.length"
        >
          <div rkToolbar class="tb">
            <label>
              Decision
              <select
                class="input"
                [ngModel]="decision()"
                (ngModelChange)="setActionFilter('decision', $event)"
                data-testid="ri-agents-decision"
              >
                <option value="">Any</option>
                @for (d of decisions; track d) {
                  <option [value]="d">{{ decisionLabel(d) }}</option>
                }
              </select>
            </label>
            <label>
              Tool
              <input
                class="input"
                [ngModel]="tool()"
                (ngModelChange)="setToolFilter($event)"
                [attr.list]="'ri-agents-tool-names'"
                data-testid="ri-agents-tool"
              />
              <datalist id="ri-agents-tool-names">
                @for (t of toolNames(); track t) {
                  <option [value]="t"></option>
                }
              </datalist>
            </label>
            <label>
              Run id
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="runId()"
                (ngModelChange)="setActionFilter('runId', $event)"
                data-testid="ri-agents-run-filter"
              />
            </label>
          </div>
          @if (actions().status === 'loading') {
            <rk-skeleton shape="table" [count]="6" label="Loading the gateway audit…" />
          } @else {
            <rk-state [panel]="actions()" emptyText="No actions match." (retry)="loadActions()" />
          }
          @if (actions().data; as page) {
            @if (page.data.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Gateway audit table"
              >
                <table class="rk-table">
                  <caption class="sr-only"> Agent actions </caption>
                  <thead>
                    <tr>
                      <th scope="col">When (UTC)</th>
                      <th scope="col">Tool</th>
                      <th scope="col">Class</th>
                      <th scope="col">Decision</th>
                      <th scope="col">Result</th>
                      <th scope="col">Cost</th>
                      <th scope="col">Mandate · policy</th>
                      <th scope="col" class="num">Duration (ms)</th>
                      <th scope="col">Run · step · call</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of page.data; track a.id) {
                      <tr
                        [attr.data-testid]="'ri-agents-action-' + a.id"
                        [class.refused]="isRefusal(a.decision)"
                      >
                        <td>{{ stamp(a.atUtc) }}</td>
                        <th scope="row">
                          <code>{{ a.tool }}</code>
                          <span class="muted small"> v{{ a.toolVersion }}</span>
                        </th>
                        <td><rk-chip [state]="state('riskClass', a.riskClass)" size="sm" /></td>
                        <td>
                          <span [attr.data-testid]="'ri-agents-decision-' + a.id"
                            ><rk-chip [state]="state('toolDecision', a.decision)" size="sm"
                          /></span>
                          @if (a.reason) {
                            <div class="sub">{{ a.reason }}</div>
                          }
                        </td>
                        <td>
                          @if (a.resultRef) {
                            <app-ri-ref [ref]="a.resultRef" />
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                        <td>{{ cost(a) }}</td>
                        <td>
                          <a [routerLink]="['..', 'mandates', a.mandateId]">#{{ a.mandateId }}</a>
                          v{{ a.mandateVersion }} · policy v{{ a.policyVersion }}
                        </td>
                        <td class="num">{{ num(a.durationMs, 0) }}</td>
                        <td>
                          <a [routerLink]="['..', 'agents', a.agentRunId]">#{{ a.agentRunId }}</a> ·
                          <a
                            [routerLink]="['..', 'agents', a.agentRunId]"
                            [fragment]="'step-' + a.agentStepId"
                            [attr.aria-label]="'Step ' + a.agentStepId + ' of run ' + a.agentRunId"
                            >step {{ a.agentStepId }}</a
                          >
                          · call {{ a.callIndex }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <div>
              <app-ri-pager
                [page]="actionPage()"
                [size]="actionSize"
                [shown]="page.data.length"
                [total]="page.pager.totalItemCount"
                label="Gateway audit pages"
                testId="ri-agents-actions-page"
                (go)="goActions($event)"
              />
            </div>
          }
        </rk-section>
      </div>

      <div class="pair">
        <div data-testid="ri-agents-identities">
          <rk-section
            title="Service identities"
            [count]="identities().data?.length ?? null"
            countNoun="identities"
            hint="Agents act as ri-agent-{role}: no login, no token; the permission set comes from the earned level."
            [flush]="!!identities().data?.length"
          >
            @if (identities().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" />
            } @else {
              <rk-state
                [panel]="identities()"
                emptyText="No agent identities yet."
                (retry)="loadIdentities()"
              />
            }
            @if (identities().data; as ids) {
              @if (ids.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Service identities table"
                >
                  <table class="rk-table">
                    <caption class="sr-only"> Service identities </caption>
                    <thead>
                      <tr>
                        <th scope="col">Role</th>
                        <th scope="col">Identity</th>
                        <th scope="col">Level</th>
                        <th scope="col">State</th>
                        <th scope="col">Permissions</th>
                        <th scope="col">Reconciled (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (i of ids; track i.clientId) {
                        <tr [attr.data-testid]="'ri-agents-identity-' + i.role">
                          <th scope="row">
                            <a
                              [routerLink]="[]"
                              [queryParams]="{ role: i.role }"
                              queryParamsHandling="merge"
                              >{{ i.role }}</a
                            >
                          </th>
                          <td
                            ><code>{{ i.clientId }}</code></td
                          >
                          <td>{{ label('level', i.level) }}</td>
                          <td>
                            <rk-chip
                              [tone]="i.isActive ? 'ok' : 'neutral'"
                              [label]="i.isActive ? 'Active' : 'Inactive'"
                              size="sm"
                            />
                          </td>
                          <td>
                            <details class="tools">
                              <summary>{{ count(i.permissions.length, 'permission') }}</summary>
                              <div class="chips">
                                @for (p of i.permissions; track p) {
                                  <code class="mono">{{ p }}</code>
                                }
                              </div>
                            </details>
                          </td>
                          <td>{{ stamp(i.reconciledAtUtc) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            }
          </rk-section>
        </div>

        <div data-testid="ri-agents-roles">
          <rk-section
            title="Agent roles"
            [count]="roleCatalog().data?.length ?? null"
            countNoun="roles"
            hint="The prompt, model tier and tools each role may call."
            [flush]="!!roleCatalog().data?.length"
          >
            @if (roleCatalog().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" />
            } @else {
              <rk-state
                [panel]="roleCatalog()"
                emptyText="No roles defined."
                (retry)="loadRoles()"
              />
            }
            @if (roleCatalog().data; as rs) {
              @if (rs.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Agent roles table"
                >
                  <table class="rk-table">
                    <caption class="sr-only"> Agent roles </caption>
                    <thead>
                      <tr>
                        <th scope="col">Role</th>
                        <th scope="col">Prompt</th>
                        <th scope="col">Model tier</th>
                        <th scope="col">Tools</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of rs; track r.role) {
                        <tr>
                          <th scope="row">
                            <a
                              [routerLink]="[]"
                              [queryParams]="{ role: r.role }"
                              queryParamsHandling="merge"
                              >{{ r.role }}</a
                            >
                            @if (r.identityLevel) {
                              <div class="sub">{{ label('level', r.identityLevel) }}</div>
                            }
                          </th>
                          <td>
                            <code>{{ r.templateId }}</code>
                            <div class="sub mono">{{ r.promptVersion }}</div>
                          </td>
                          <td>
                            {{ r.deepTier ? 'Deep' : 'Quick' }}
                            <div class="sub">{{ r.llmPurpose }}</div>
                          </td>
                          <td>
                            <details class="tools">
                              <summary>{{ count(r.allowedTools.length, 'tool') }} allowed</summary>
                              <div class="chips">
                                @for (t of r.allowedTools; track t) {
                                  <code class="mono">{{ t }}</code>
                                }
                              </div>
                            </details>
                            <div class="sub">
                              Delivers with: {{ r.deliverableTools.join(', ') || 'none' }}
                            </div>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            }
          </rk-section>
        </div>
      </div>
    </rk-page-shell>
  `,
})
export class RiAgentsPageComponent implements OnInit {
  private readonly gov = inject(RiGovernanceApiService);
  private readonly agentsApi = inject(RiAgentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly runStatusOptions = riOptions('run', AGENT_RUN_STATUSES);
  readonly roles = AGENT_ROLES;
  readonly decisions = ACTION_DECISIONS;
  readonly runSize = RUN_PAGE;
  readonly actionSize = ACTION_PAGE;
  readonly compactNumber = compactNumber;
  readonly formatSeconds = formatSeconds;
  readonly decisionLabel = decisionLabel;
  readonly isRefusal = isRefusal;
  readonly state = riState;
  readonly label = riLabel;
  readonly num = num;
  readonly count = count;

  readonly status = signal('');
  readonly role = signal('');
  readonly mandateId = signal<number | null>(null);
  readonly runPage = signal(1);
  readonly decision = signal('');
  readonly tool = signal('');
  readonly runId = signal<number | null>(null);
  readonly actionPage = signal(1);
  private toolTimer: ReturnType<typeof setTimeout> | null = null;

  readonly runs = signal<PanelState<RiPage<ResearchAgentRun, AgentRunTotals>>>(IDLE);
  readonly actions = signal<PanelState<RiPage<ResearchAgentAction, AgentActionTotals>>>(IDLE);
  readonly identities = signal<PanelState<ResearchIdentity[]>>(IDLE);
  readonly roleCatalog = signal<PanelState<ResearchRole[]>>(IDLE);
  /** A quiet refresh that failed: the rows stay, the bar says so. */
  readonly refreshError = signal<string | null>(null);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshing = computed(
    () =>
      this.runs().status === 'loading' ||
      this.actions().status === 'loading' ||
      this.identities().status === 'loading',
  );
  readonly filtered = computed(() => !!(this.status() || this.role() || this.mandateId()));

  readonly toolNames = computed(() => {
    const names = new Set<string>();
    for (const r of this.roleCatalog().data ?? []) for (const t of r.allowedTools) names.add(t);
    return [...names].sort();
  });

  /** Security refusals over the WHOLE filtered action set (engine totals; null = the engine did not count them). */
  readonly securityRefusals = computed<number | null>(() => {
    const t = this.actions().data?.totals;
    if (!t) return null;
    return [...SECURITY_REFUSALS].reduce((n, k) => n + countOf(t.byDecision, k), 0);
  });

  readonly eyebrow = computed(() => {
    const t = this.runs().data?.pager?.totalItemCount;
    return `Research Intelligence · agents${t != null ? ` · ${count(t, 'run')}` : ''}`;
  });

  /** The engine's count time (engine gaps/ri) — the strip's as-of; the read time only when the engine sent no totals. */
  readonly kpiAsOf = computed(
    () =>
      this.runs().data?.totals?.computedAtUtc ??
      this.actions().data?.totals?.computedAtUtc ??
      this.readAt(),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const runs = this.runs().data;
    const acts = this.actions().data;
    const rt = runs?.totals ?? null;
    const at = acts?.totals ?? null;
    const security = this.securityRefusals();
    const scope = this.filtered() ? 'matching the filters, all pages' : 'visible to you, all pages';
    const ids = this.identities().data;
    const out: RkKpi[] = [
      {
        label: 'Live runs',
        value: rt ? rt.live : null,
        caption: runs ? (rt ? `running or awaiting evidence · ${scope}` : NOT_COUNTED) : 'not read',
        tone: rt && rt.live > 0 ? 'info' : undefined,
        testId: 'ri-agents-kpi-live',
      },
      {
        label: 'Runs',
        value: runs ? runs.pager.totalItemCount : null,
        caption: this.filtered() ? 'matching the filters' : 'all time',
      },
      {
        label: 'Refused calls',
        value: at ? at.refused : null,
        caption: acts
          ? at
            ? `of ${num(at.total)} calls · ${count(security ?? 0, 'security refusal')}`
            : NOT_COUNTED
          : 'not read',
        tone: security ? 'bad' : at && at.refused > 0 ? 'warn' : undefined,
        testId: 'ri-agents-kpi-refused',
      },
      {
        label: 'Tokens in / out',
        value: rt ? `${compactNumber(rt.tokensIn)} / ${compactNumber(rt.tokensOut)}` : null,
        caption: runs ? (rt ? `over every run · ${scope}` : NOT_COUNTED) : 'not read',
      },
      {
        label: 'Compute',
        value: rt ? formatSeconds(rt.computeSeconds) : null,
        caption: runs ? (rt ? `over every run · ${scope}` : NOT_COUNTED) : 'not read',
      },
      {
        label: 'Active identities',
        value: ids ? `${ids.filter((i) => i.isActive).length} of ${ids.length}` : null,
        caption: 'service identities agents act as',
      },
    ];
    return out;
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParams;
    this.status.set(readStr(qp, 'status'));
    this.role.set(readStr(qp, 'role'));
    this.mandateId.set(readInt(qp, 'mandateId'));
    this.decision.set(readStr(qp, 'decision'));
    this.tool.set(readStr(qp, 'tool'));
    this.runId.set(readInt(qp, 'runId'));
    this.runPage.set(readInt(qp, 'runPage', 1) ?? 1);
    this.actionPage.set(readInt(qp, 'actionPage', 1) ?? 1);
    this.loadAll();
    // A role link on this page (`?role=`) changes only the query: follow it.
    const qs = this.route.queryParamMap.subscribe((m) => {
      const r = m.get('role') ?? '';
      if (r !== this.role()) {
        this.role.set(r);
        this.runPage.set(1);
        this.loadRuns();
      }
    });
    this.destroyRef.onDestroy(() => {
      qs.unsubscribe();
      if (this.toolTimer) clearTimeout(this.toolTimer);
    });
    if (this.activity) {
      const sub = this.activity.changes('agents').subscribe(() => {
        this.loadRuns(true);
        this.loadActions(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  cost(a: ResearchAgentAction): string {
    return actionCost(a.costJson).text;
  }

  loadAll(): void {
    this.refreshError.set(null);
    this.loadRuns(!!this.runs().data);
    this.loadActions(!!this.actions().data);
    this.loadIdentities();
    this.loadRoles();
  }

  setRunFilter(key: 'status' | 'role' | 'mandateId', value: unknown): void {
    if (key === 'mandateId') this.mandateId.set(positiveInt(value));
    else (key === 'status' ? this.status : this.role).set(String(value ?? ''));
    this.runPage.set(1);
    this.syncUrl();
    this.loadRuns();
  }

  setActionFilter(key: 'decision' | 'runId', value: unknown): void {
    if (key === 'runId') this.runId.set(positiveInt(value));
    else this.decision.set(String(value ?? ''));
    this.actionPage.set(1);
    this.syncUrl();
    this.loadActions();
  }

  /** Free text: debounced, so the engine is not asked once per keystroke. */
  setToolFilter(value: unknown): void {
    this.tool.set(String(value ?? ''));
    if (this.toolTimer) clearTimeout(this.toolTimer);
    this.toolTimer = setTimeout(() => {
      this.toolTimer = null;
      this.actionPage.set(1);
      this.syncUrl();
      this.loadActions();
    }, TOOL_DEBOUNCE_MS);
  }

  goRuns(page: number): void {
    this.runPage.set(page);
    this.syncUrl();
    this.loadRuns();
  }

  goActions(page: number): void {
    this.actionPage.set(page);
    this.syncUrl();
    this.loadActions();
  }

  loadRuns(quiet = false): void {
    this.read(
      this.runs,
      this.gov.agentRuns({
        status: this.status() || null,
        role: this.role() || null,
        mandateId: this.mandateId(),
        currentPage: this.runPage(),
        itemCountPerPage: RUN_PAGE,
      }),
      'The agent runs could not be read.',
      quiet,
    );
  }

  loadActions(quiet = false): void {
    this.read(
      this.actions,
      this.gov.agentActions({
        decision: this.decision() || null,
        tool: this.tool().trim() || null,
        runId: this.runId(),
        currentPage: this.actionPage(),
        itemCountPerPage: ACTION_PAGE,
      }),
      'The action audit could not be read.',
      quiet,
    );
  }

  loadIdentities(): void {
    if (!this.identities().data) this.identities.set(LOADING);
    this.gov.identities().subscribe({
      next: (r) => this.identities.set(envelopeState(r, 'The identities could not be read.')),
      error: (e: unknown) =>
        this.identities.set(failureState(e, 'The identities could not be read.')),
    });
  }

  loadRoles(): void {
    if (!this.roleCatalog().data) this.roleCatalog.set(LOADING);
    this.agentsApi.roles().subscribe({
      next: (r) => this.roleCatalog.set(envelopeState(r, 'The roles could not be read.')),
      error: (e: unknown) => {
        this.roleCatalog.set(failureState(e, 'The roles could not be read.'));
      },
    });
  }

  private read<P extends PagedData<unknown>>(
    target: WritableSignal<PanelState<P>>,
    call: Observable<ResponseData<P>>,
    fallback: string,
    quiet: boolean,
  ): void {
    const had = target().data;
    if (!quiet || !had) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState<P>(r, fallback, (d) => !d.data?.length);
        if (quiet && had && s.status !== 'ready' && s.status !== 'empty') {
          this.refreshError.set(s.message ?? fallback);
          return;
        }
        target.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        if (quiet && had) {
          this.refreshError.set(failureState(e, fallback).message ?? fallback);
          return;
        }
        target.set(failureState<P>(e, fallback));
      },
    });
  }

  private syncUrl(): void {
    writeQuery(this.router, this.route, {
      status: this.status() || null,
      role: this.role() || null,
      mandateId: this.mandateId(),
      decision: this.decision() || null,
      tool: this.tool().trim() || null,
      runId: this.runId(),
      runPage: this.runPage() > 1 ? this.runPage() : null,
      actionPage: this.actionPage() > 1 ? this.actionPage() : null,
    });
  }
}
