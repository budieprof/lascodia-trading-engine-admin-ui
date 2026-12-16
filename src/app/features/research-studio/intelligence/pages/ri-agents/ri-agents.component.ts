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
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import {
  actionCost,
  compactNumber,
  decisionLabel,
  decisionTone,
  formatSeconds,
  isRefusal,
  isRouteMissing,
  levelLabel,
  runTone,
} from '../../model/ri-logic';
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

const RUN_PAGE = 20;
const ACTION_PAGE = 50;

function positiveInt(v: string | null): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Agent activity (plan §10 "Agent activity", FR-17; engine A3 `agent-runs/list`, `agent-actions/list`,
 * `agent-identities`, B1 `agent-roles`): every agent run with its cost and stop reason, the append-only action audit
 * (each tool call: decision or refusal and its reason, cost, mandate and policy versions) and the service identities
 * agents act as. Read-only; stopping a run is on its own page (`agents/:id`). Filters live in the URL.
 */
@Component({
  selector: 'app-ri-agents',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Agent activity</h2>
      <app-refresh-button [refreshing]="refreshing()" (refresh)="loadAll()" />
    </div>
    <p class="muted small">
      Every agent call goes through the tool gateway; refusals are recorded like executions.
      Agent-written text (goals, plans) is the agents' own words — open a run to see its transcript
      with untrusted text marked.
    </p>

    <section class="panel" aria-labelledby="ri-agents-runs-h" data-testid="ri-agents-runs">
      <h3 id="ri-agents-runs-h">Runs</h3>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="status()"
            (ngModelChange)="setRunFilter('status', $event)"
            data-testid="ri-agents-status"
          >
            <option value="">Any</option>
            @for (s of runStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          Role
          <select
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
      <app-rs-panel-state [state]="runs()" emptyText="No agent runs match." (retry)="loadRuns()" />
      @if (runs().data; as page) {
        @if (page.data.length) {
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Agent runs
              </caption>
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Role</th>
                  <th scope="col">Goal</th>
                  <th scope="col">Level</th>
                  <th scope="col">Status</th>
                  <th scope="col">Steps</th>
                  <th scope="col">Tokens in / out</th>
                  <th scope="col">Compute</th>
                  <th scope="col">Started / ended</th>
                  <th scope="col">Mandate</th>
                </tr>
              </thead>
              <tbody>
                @for (r of page.data; track r.id) {
                  <tr [attr.data-testid]="'ri-agents-run-' + r.id">
                    <th scope="row">
                      <a [routerLink]="['..', 'agents', r.id]">#{{ r.id }}</a>
                    </th>
                    <td>{{ r.role }}</td>
                    <td class="clip small">{{ r.goal }}</td>
                    <td>{{ r.level }}</td>
                    <td>
                      <span [class]="'pill tone-' + runTone(r.status)">{{ r.status }}</span>
                      @if (r.stopReason) {
                        <div class="small muted">{{ r.stopReason }}</div>
                      }
                    </td>
                    <td>{{ r.stepCount }}</td>
                    <td>{{ compactNumber(r.tokensIn) }} / {{ compactNumber(r.tokensOut) }}</td>
                    <td>{{ formatSeconds(r.computeSeconds) }}</td>
                    <td class="small">
                      {{ r.startedAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}
                      @if (r.endedAtUtc) {
                        – {{ r.endedAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}
                      }
                    </td>
                    <td>
                      <a [routerLink]="['..', 'mandates', r.mandateId]">#{{ r.mandateId }}</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="runPage() <= 1"
              (click)="goRuns(runPage() - 1)"
            >
              Previous
            </button>
            <span class="small" data-testid="ri-agents-runs-page"
              >Page {{ runPage() }} of {{ pages(page.pager.totalItemCount, runSize) }} ·
              {{ page.pager.totalItemCount }} runs</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="runPage() >= pages(page.pager.totalItemCount, runSize)"
              (click)="goRuns(runPage() + 1)"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-agents-actions-h" data-testid="ri-agents-actions">
      <h3 id="ri-agents-actions-h">Action audit</h3>
      <p class="muted small">
        Append-only: every tool call, with the gateway's decision. Permission and irreversibility
        refusals are security signals.
      </p>
      <div class="filters">
        <label>
          Decision
          <select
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
            (ngModelChange)="setActionFilter('tool', $event)"
            data-testid="ri-agents-tool"
          />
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
      <app-rs-panel-state
        [state]="actions()"
        emptyText="No actions match."
        (retry)="loadActions()"
      />
      @if (actions().data; as page) {
        @if (page.data.length) {
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Agent actions
              </caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Tool</th>
                  <th scope="col">Class</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Mandate · policy</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Run / step</th>
                </tr>
              </thead>
              <tbody>
                @for (a of page.data; track a.id) {
                  <tr
                    [attr.data-testid]="'ri-agents-action-' + a.id"
                    [class.refused]="isRefusal(a.decision)"
                  >
                    <td class="small">{{ a.atUtc | date: 'd MMM, HH:mm:ss' : 'UTC' }}</td>
                    <th scope="row">
                      <code>{{ a.tool }}</code>
                      <span class="muted small">v{{ a.toolVersion }}</span>
                    </th>
                    <td>{{ a.riskClass }}</td>
                    <td>
                      <span
                        [class]="'pill tone-' + decisionTone(a.decision)"
                        [attr.data-testid]="'ri-agents-decision-' + a.id"
                      >
                        {{ isRefusal(a.decision) ? '⛔ ' : '' }}{{ decisionLabel(a.decision) }}
                      </span>
                      @if (a.reason) {
                        <div class="small">{{ a.reason }}</div>
                      }
                    </td>
                    <td class="small">{{ cost(a) }}</td>
                    <td class="small">
                      <a [routerLink]="['..', 'mandates', a.mandateId]">#{{ a.mandateId }}</a> v{{
                        a.mandateVersion
                      }}
                      · policy v{{ a.policyVersion }}
                    </td>
                    <td class="small">{{ a.durationMs | number: '1.0-0' }} ms</td>
                    <td class="small">
                      <a [routerLink]="['..', 'agents', a.agentRunId]">#{{ a.agentRunId }}</a> ·
                      step {{ a.agentStepId }} · call {{ a.callIndex }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="actionPage() <= 1"
              (click)="goActions(actionPage() - 1)"
            >
              Previous
            </button>
            <span class="small"
              >Page {{ actionPage() }} of {{ pages(page.pager.totalItemCount, actionSize) }} ·
              {{ page.pager.totalItemCount }} actions</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="actionPage() >= pages(page.pager.totalItemCount, actionSize)"
              (click)="goActions(actionPage() + 1)"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <div class="grid2">
      <section class="panel" aria-labelledby="ri-agents-ids-h" data-testid="ri-agents-identities">
        <h3 id="ri-agents-ids-h">Service identities</h3>
        <p class="muted small">
          Agents act as <code>ri-agent-&#123;role&#125;</code>: no login, no token; the permission
          set comes from the earned level.
        </p>
        <app-rs-panel-state
          [state]="identities()"
          emptyText="No agent identities yet."
          (retry)="loadIdentities()"
        />
        @if (identities().data; as ids) {
          <ul class="plain">
            @for (i of ids; track i.clientId) {
              <li [attr.data-testid]="'ri-agents-identity-' + i.role">
                <strong>{{ i.role }}</strong> <code>{{ i.clientId }}</code> ·
                {{ levelLabel(i.level) }}
                <span [class]="i.isActive ? 'tone-ok' : 'tone-muted'">
                  · {{ i.isActive ? 'active' : 'inactive' }}</span
                >
                <span class="small muted">
                  · reconciled {{ i.reconciledAtUtc | date: 'd MMM, HH:mm' : 'UTC' }}</span
                >
                <details>
                  <summary>{{ i.permissions.length }} permission(s)</summary>
                  <ul class="small">
                    @for (p of i.permissions; track p) {
                      <li>
                        <code>{{ p }}</code>
                      </li>
                    }
                  </ul>
                </details>
              </li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ri-agents-roles-h" data-testid="ri-agents-roles">
        <h3 id="ri-agents-roles-h">Agent roles</h3>
        @if (rolesPending()) {
          <app-ri-pending
            detail="the engine does not publish the role catalogue yet."
            waitsOn="feat/ri-b1"
          />
        } @else {
          <app-rs-panel-state
            [state]="roleCatalog()"
            emptyText="No roles defined."
            (retry)="loadRoles()"
          />
          @if (roleCatalog().data; as rs) {
            <div class="tbl-wrap">
              <table class="tbl">
                <caption class="sr-only">
                  Agent roles
                </caption>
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
                        {{ r.role }}
                        @if (r.identityLevel) {
                          <span class="muted small">({{ r.identityLevel }})</span>
                        }
                      </th>
                      <td class="small">
                        <code>{{ r.templateId }}</code> {{ r.promptVersion }}
                      </td>
                      <td class="small">
                        {{ r.deepTier ? 'deep' : 'quick' }} · {{ r.llmPurpose }}
                      </td>
                      <td class="small">
                        {{ r.allowedTools.length }} allowed ·
                        {{ r.deliverableTools.join(', ') || '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </section>
    </div>
  `,
  styles: [
    `
      tr.refused td,
      tr.refused th {
        background: color-mix(in srgb, var(--warning, #9a5b00) 6%, transparent);
      }
      .plain {
        list-style: none;
        padding: 0;
        margin: 0;
      }
      .plain > li {
        padding: 4px 0;
        border-bottom: 1px solid var(--border);
      }
    `,
  ],
})
export class RiAgentsPageComponent implements OnInit {
  private readonly gov = inject(RiGovernanceApiService);
  private readonly agentsApi = inject(RiAgentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly runStatuses = AGENT_RUN_STATUSES;
  readonly roles = AGENT_ROLES;
  readonly decisions = ACTION_DECISIONS;
  readonly runSize = RUN_PAGE;
  readonly actionSize = ACTION_PAGE;
  readonly runTone = runTone;
  readonly compactNumber = compactNumber;
  readonly formatSeconds = formatSeconds;
  readonly decisionLabel = decisionLabel;
  readonly decisionTone = decisionTone;
  readonly isRefusal = isRefusal;
  readonly levelLabel = levelLabel;

  readonly status = signal('');
  readonly role = signal('');
  readonly mandateId = signal<number | null>(null);
  readonly runPage = signal(1);
  readonly decision = signal('');
  readonly tool = signal('');
  readonly runId = signal<number | null>(null);
  readonly actionPage = signal(1);

  readonly runs = signal<PanelState<PagedData<ResearchAgentRun>>>(IDLE);
  readonly actions = signal<PanelState<PagedData<ResearchAgentAction>>>(IDLE);
  readonly identities = signal<PanelState<ResearchIdentity[]>>(IDLE);
  readonly roleCatalog = signal<PanelState<ResearchRole[]>>(IDLE);
  readonly rolesPending = signal(false);
  readonly refreshing = computed(
    () =>
      this.runs().status === 'loading' ||
      this.actions().status === 'loading' ||
      this.identities().status === 'loading',
  );

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.status.set(qp.get('status') ?? '');
    this.role.set(qp.get('role') ?? '');
    this.mandateId.set(positiveInt(qp.get('mandateId')));
    this.decision.set(qp.get('decision') ?? '');
    this.tool.set(qp.get('tool') ?? '');
    this.runId.set(positiveInt(qp.get('runId')));
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('agents').subscribe(() => {
        this.loadRuns(true);
        this.loadActions(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pages(total: number, size: number): number {
    return Math.max(1, Math.ceil(total / size));
  }

  cost(a: ResearchAgentAction): string {
    return actionCost(a.costJson).text;
  }

  loadAll(): void {
    this.loadRuns();
    this.loadActions();
    this.loadIdentities();
    this.loadRoles();
  }

  setRunFilter(key: 'status' | 'role' | 'mandateId', value: unknown): void {
    if (key === 'mandateId') this.mandateId.set(positiveInt(value == null ? null : String(value)));
    else (key === 'status' ? this.status : this.role).set(String(value ?? ''));
    this.runPage.set(1);
    this.syncUrl();
    this.loadRuns();
  }

  setActionFilter(key: 'decision' | 'tool' | 'runId', value: unknown): void {
    if (key === 'runId') this.runId.set(positiveInt(value == null ? null : String(value)));
    else (key === 'decision' ? this.decision : this.tool).set(String(value ?? ''));
    this.actionPage.set(1);
    this.syncUrl();
    this.loadActions();
  }

  goRuns(page: number): void {
    this.runPage.set(page);
    this.loadRuns();
  }

  goActions(page: number): void {
    this.actionPage.set(page);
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
    this.identities.set(LOADING);
    this.gov.identities().subscribe({
      next: (r) => this.identities.set(envelopeState(r, 'The identities could not be read.')),
      error: (e: unknown) =>
        this.identities.set(failureState(e, 'The identities could not be read.')),
    });
  }

  loadRoles(): void {
    this.roleCatalog.set(LOADING);
    this.rolesPending.set(false);
    this.agentsApi.roles().subscribe({
      next: (r) => this.roleCatalog.set(envelopeState(r, 'The roles could not be read.')),
      error: (e: unknown) => {
        if (isRouteMissing(e)) {
          this.rolesPending.set(true);
          this.roleCatalog.set(IDLE);
          return;
        }
        this.roleCatalog.set(failureState(e, 'The roles could not be read.'));
      },
    });
  }

  private read<T>(
    target: WritableSignal<PanelState<PagedData<T>>>,
    call: Observable<ResponseData<PagedData<T>>>,
    fallback: string,
    quiet: boolean,
  ): void {
    const had = target().data;
    if (!quiet || !had) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState<PagedData<T>>(r, fallback, (d) => !d.data?.length);
        if (quiet && had && s.status !== 'ready' && s.status !== 'empty') return;
        target.set(s);
      },
      error: (e: unknown) => {
        if (quiet && had) return;
        target.set(failureState<PagedData<T>>(e, fallback));
      },
    });
  }

  private syncUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: {
        status: this.status() || null,
        role: this.role() || null,
        mandateId: this.mandateId(),
        decision: this.decision() || null,
        tool: this.tool().trim() || null,
        runId: this.runId(),
      },
    });
  }
}
