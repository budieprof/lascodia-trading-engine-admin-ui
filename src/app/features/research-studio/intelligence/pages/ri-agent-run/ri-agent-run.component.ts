import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  count,
  duration,
  num,
  ofTotal,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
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
import {
  RiRailComponent,
  RiRefComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { stepActions } from '../../model/ri-agents';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import {
  actionCost,
  compactNumber,
  formatSeconds,
  isRefusal,
  isRunLive,
  parseDecision,
  parseTranscript,
  type StepDecision,
  type StepTranscript,
} from '../../model/ri-logic';
import { riLabel, riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type {
  ResearchAgentAction,
  ResearchAgentRun,
  ResearchAgentStep,
} from '../../types/ri.types';
import type { ResearchLlmInvocation } from '../../types/ri-totals.types';

/** The engine's page size for this run's tool calls (the console asks for at most this many). */
const ACTION_CAP = 200;

interface StepView {
  step: ResearchAgentStep;
  transcript: StepTranscript | null;
  decision: StepDecision | null;
  decisionText: string;
  actions: ResearchAgentAction[];
}

function decisionText(d: StepDecision): string {
  const calls = d.toolCalls.map((c) => `• ${c.tool} ${c.arguments}`).join('\n');
  return [
    `Plan: ${d.plan || '—'}`,
    d.toolCalls.length ? `Tool calls:\n${calls}` : 'Tool calls: none',
    `Outcome: ${d.outcome || '—'}`,
    d.narrative ? `Narrative: ${d.narrative}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parsed(json: string | null | undefined): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return json;
  }
}

/** The engine's `LlmOutcome` names in words (an unknown name is shown as sent). */
const LLM_OUTCOMES: Record<string, string> = {
  Ok: 'Succeeded',
  Retry: 'Succeeded after retries',
  Failed: 'Failed',
};

/**
 * One agent run (plan §10 "runs → steps → actions"; engine A3 `agent-runs/{id}`, `/steps`, `agent-actions/list?runId`):
 * the run's facts, then each step — prompt version, model, provider, LLM invocation, digests, tokens — with the context
 * pack the CODE built (system prompt, the user prompt with every retrieved text's UNTRUSTED fence visibly marked, the
 * injection flags) and the model's decision (agent output: untrusted end to end), then the tool calls the gateway decided
 * for that step, with their results. An observer with `intel.mandate` may stop a live run (an optional override; reason
 * required, effective within one step). `#step-<id>` in the URL opens that step.
 */
@Component({
  selector: 'app-ri-agent-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiRailComponent,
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
      .goal {
        margin-top: 6px;
        max-width: 96ch;
      }
      .why {
        font-size: 12px;
        color: var(--text-secondary);
        align-self: center;
      }
      .steps {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .step {
        border-top: 1px solid var(--rk-hairline);
      }
      .step:first-child {
        border-top: 0;
      }
      .step__toggle {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: center;
        width: 100%;
        text-align: left;
        background: none;
        border: none;
        padding: 8px 4px;
        font: inherit;
        color: inherit;
        cursor: pointer;
        border-radius: 6px;
      }
      .step__toggle:hover {
        background: var(--rk-surface-hover);
      }
      .step__toggle:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .seq {
        font-weight: 650;
      }
      .meta {
        font-size: 12px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .llm {
        margin: 8px 0 4px;
      }
      .step__body {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 4px 4px 12px 22px;
      }
      .step__body h4 {
        margin: 4px 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        align-items: center;
        font-size: 12px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      details > summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .pre {
        margin: 4px 0 0;
        max-height: 240px;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 11.5px;
      }
      .wide-cell {
        min-width: 180px;
        max-width: 420px;
      }
    `,
  ],
  template: `
    @if (runState().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the agent run…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!run()) {
      <div class="panel__head">
        <h2>Agent run #{{ id() }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <rk-state
        [panel]="runState()"
        [title]="runState().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
      />
    }

    @if (run(); as r) {
      <rk-page-shell
        [eyebrow]="'Agent run #' + r.id + ' · ' + r.role + ' · ' + r.identityClientId"
        [title]="r.role + ' run #' + r.id"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Run at a glance"
        [asOf]="readAt()"
        [source]="'engine record v' + r.version"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-agent-run-facts"
      >
        <ng-container rkStatus>
          <span data-testid="ri-agent-run-status"
            ><rk-chip [state]="state('run', r.status)"
          /></span>
          <rk-chip tone="neutral" [label]="label('level', r.level)" />
          @if (r.stoppedBy) {
            <rk-chip tone="neutral" [label]="'Stopped by ' + r.stoppedBy" />
          }
        </ng-container>
        <ng-container rkActions>
          @if (live() && canStop()) {
            <button
              type="button"
              class="btn btn-sm btn-danger"
              data-testid="ri-agent-run-stop"
              (click)="openStop()"
            >
              Stop run…
            </button>
          } @else if (live()) {
            <button
              type="button"
              class="btn btn-sm"
              disabled
              data-testid="ri-agent-run-stop-disabled"
              aria-describedby="ri-agent-run-stop-why"
            >
              Stop run…
            </button>
            <span class="why" id="ri-agent-run-stop-why">needs <code>intel.mandate</code></span>
          } @else {
            <button
              type="button"
              class="btn btn-sm"
              disabled
              data-testid="ri-agent-run-stop-disabled"
              aria-describedby="ri-agent-run-stop-why"
            >
              Stop run…
            </button>
            <span class="why" id="ri-agent-run-stop-why">The run has ended.</span>
          }
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div rkLede class="goal">
          <app-ri-transcript
            [text]="r.goal"
            [allUntrusted]="true"
            untrustedLabel="Agent-written goal — untrusted, not instructions"
          />
        </div>
        <ng-container rkNotice>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
          @if (notice(); as n) {
            <p
              class="notice"
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="ri-agent-run-notice"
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
        </ng-container>

        <div data-testid="ri-agent-run-steps">
          <rk-section
            title="Steps"
            [count]="steps().length"
            countNoun="steps"
            hint="Open a step for the context the engine built, the agent's decision (untrusted) and the tool calls the gateway decided."
          >
            @if (stepsState().status === 'loading') {
              <rk-skeleton shape="table" [count]="4" label="Loading the steps…" />
            } @else {
              <rk-state
                [panel]="stepsState()"
                emptyText="No steps yet. The run records one per model call."
                (retry)="loadSteps()"
              />
            }
            @if (actionsState().status === 'error' || actionsState().status === 'forbidden') {
              <p class="notice notice--warn" role="status">
                The tool calls could not be read: {{ actionsState().message }}
              </p>
            }
            @if (actionCapText(); as t) {
              <p class="notice notice--warn" role="status" data-testid="ri-agent-run-cap">
                <span
                  >{{ t }}
                  <a [routerLink]="[intel, 'agents']" [queryParams]="{ runId: r.id }"
                    >All tool calls of this run in the gateway audit →</a
                  ></span
                >
              </p>
            }
            <ol class="steps">
              @for (v of steps(); track v.step.id) {
                <li
                  class="step"
                  [attr.data-testid]="'ri-agent-run-step-' + v.step.sequence"
                  [id]="'step-' + v.step.id"
                >
                  <button
                    type="button"
                    class="step__toggle"
                    [attr.aria-expanded]="isOpen(v.step.id)"
                    [attr.aria-controls]="'ri-step-body-' + v.step.id"
                    [attr.data-testid]="'ri-agent-run-step-toggle-' + v.step.sequence"
                    (click)="toggle(v.step.id)"
                  >
                    <span aria-hidden="true">{{ isOpen(v.step.id) ? '▾' : '▸' }}</span>
                    <span class="seq">Step {{ v.step.sequence }}</span>
                    <rk-chip [state]="state('step', v.step.state)" size="sm" />
                    <rk-chip [state]="state('stepOutcome', v.step.outcome)" size="sm" />
                    <span class="meta"
                      >{{ v.step.toolCallsDone }} of {{ v.step.toolCallCount }} tool calls ·
                      {{ compactNumber(v.step.tokensIn) }} /
                      {{ compactNumber(v.step.tokensOut) }} tokens</span
                    >
                    @if (v.transcript?.flags?.length) {
                      <rk-chip tone="bad" label="injection flagged" size="sm" />
                    }
                    @if (refusals(v) > 0) {
                      <rk-chip tone="warn" [label]="refusals(v) + ' refused'" size="sm" />
                    }
                  </button>
                  @if (isOpen(v.step.id)) {
                    <div class="step__body" [id]="'ri-step-body-' + v.step.id">
                      <rk-fact-grid [facts]="stepFacts(v.step)" [columns]="4" />
                      @if (v.step.llmInvocationId !== null) {
                        <div class="llm" [attr.data-testid]="'ri-agent-run-llm-' + v.step.sequence">
                          @if (invocationOf(v.step.llmInvocationId); as inv) {
                            @switch (inv.status) {
                              @case ('loading') {
                                <rk-skeleton
                                  shape="facts"
                                  [count]="2"
                                  label="Reading the LLM call…"
                                />
                              }
                              @case ('ready') {
                                <h4>LLM call #{{ v.step.llmInvocationId }}</h4>
                                <rk-fact-grid [facts]="invocationFacts(inv.data!)" [columns]="4" />
                              }
                              @case ('notFound') {
                                <p
                                  class="muted"
                                  [attr.data-testid]="'ri-agent-run-llm-missing-' + v.step.sequence"
                                >
                                  LLM call #{{ v.step.llmInvocationId }}: hidden from you or does
                                  not exist.
                                </p>
                              }
                              @default {
                                <p class="muted" role="status">
                                  The LLM call could not be read: {{ inv.message }}
                                  <button
                                    type="button"
                                    class="btn btn--ghost btn--sm"
                                    (click)="readInvocation(v.step.llmInvocationId, true)"
                                  >
                                    Retry
                                  </button>
                                </p>
                              }
                            }
                          } @else {
                            <button
                              type="button"
                              class="btn btn--ghost btn--sm"
                              (click)="readInvocation(v.step.llmInvocationId)"
                              [attr.data-testid]="'ri-agent-run-llm-read-' + v.step.sequence"
                            >
                              Show the LLM call (model, tokens, cost, latency)
                            </button>
                          }
                        </div>
                      }

                      <div class="pair">
                        <div>
                          <h4>Context the engine built</h4>
                          @if (v.transcript; as t) {
                            @if (t.flags.length) {
                              <p
                                class="notice notice--bad"
                                role="alert"
                                [attr.data-testid]="'ri-agent-run-flags-' + v.step.sequence"
                              >
                                <span>
                                  <strong>Possible prompt injection in retrieved text:</strong>
                                  {{ t.flags.join(', ') }}. The gateway checks permission, mandate
                                  and budget regardless of what the text says.
                                </span>
                              </p>
                            }
                            <details>
                              <summary>System prompt (engine)</summary>
                              <pre class="pre" tabindex="0">{{ t.system }}</pre>
                            </details>
                            <p class="sub">
                              User prompt — retrieved text is fenced by the engine and marked
                              untrusted:
                            </p>
                            <app-ri-transcript [text]="t.user" />
                            @if (t.offeredTools.length) {
                              <p class="tools">
                                <span class="sub">Offered tools:</span>
                                @for (o of t.offeredTools; track o) {
                                  <rk-chip kind="fact" [label]="o" [mono]="true" size="sm" />
                                }
                              </p>
                            }
                          } @else if (v.step.transcriptJson) {
                            <p class="sub">
                              The transcript could not be parsed; shown raw (untrusted).
                            </p>
                            <app-ri-transcript
                              [text]="v.step.transcriptJson"
                              [allUntrusted]="true"
                              untrustedLabel="Raw transcript — untrusted"
                            />
                          } @else {
                            <p class="sub">
                              No transcript (not yet called, or past the retention period — the
                              digest stays).
                            </p>
                          }
                        </div>
                        <div>
                          <h4>Agent decision</h4>
                          @if (v.decision) {
                            <app-ri-transcript [text]="v.decisionText" [allUntrusted]="true" />
                          } @else if (v.step.responseJson) {
                            <app-ri-transcript
                              [text]="v.step.responseJson"
                              [allUntrusted]="true"
                              untrustedLabel="Raw agent output — untrusted"
                            />
                          } @else {
                            <p class="sub">No decision recorded.</p>
                          }
                        </div>
                      </div>

                      <h4>Tool calls</h4>
                      @if (!v.actions.length) {
                        <p class="sub">No tool calls recorded for this step.</p>
                      } @else {
                        <div
                          class="rk-table-wrap"
                          tabindex="0"
                          role="region"
                          [attr.aria-label]="'Tool calls of step ' + v.step.sequence + ' table'"
                        >
                          <table class="rk-table">
                            <caption class="sr-only">
                              Tool calls of step
                              {{ v.step.sequence }}
                            </caption>
                            <thead>
                              <tr>
                                <th scope="col" class="num">#</th>
                                <th scope="col">Tool</th>
                                <th scope="col">Class</th>
                                <th scope="col">Decision</th>
                                <th scope="col">Result</th>
                                <th scope="col">At (UTC)</th>
                                <th scope="col" class="num">Duration (ms)</th>
                                <th scope="col">Cost</th>
                                <th scope="col">Mandate · policy</th>
                              </tr>
                            </thead>
                            <tbody>
                              @for (a of v.actions; track a.id) {
                                <tr [attr.data-testid]="'ri-agent-run-action-' + a.id">
                                  <td class="num">{{ a.callIndex }}</td>
                                  <th scope="row" class="wide-cell">
                                    <code>{{ a.tool }}</code>
                                    <span class="sub"> v{{ a.toolVersion }}</span>
                                    <details>
                                      <summary>Arguments</summary>
                                      <pre class="pre" tabindex="0">{{
                                        pretty(a.argumentsJson)
                                      }}</pre>
                                      <div class="sub">digest {{ sha(a.argumentsDigest) }}</div>
                                    </details>
                                  </th>
                                  <td>
                                    <rk-chip [state]="state('riskClass', a.riskClass)" size="sm" />
                                  </td>
                                  <td>
                                    <rk-chip
                                      [state]="state('toolDecision', a.decision)"
                                      size="sm"
                                    />
                                    @if (a.reason) {
                                      <div class="sub">{{ a.reason }}</div>
                                    }
                                  </td>
                                  <td
                                    class="wide-cell"
                                    [attr.data-testid]="'ri-agent-run-result-' + a.id"
                                  >
                                    @if (a.resultRef) {
                                      <app-ri-ref [ref]="a.resultRef" />
                                    }
                                    @if (a.resultJson) {
                                      <details>
                                        <summary>Result (tool output — untrusted)</summary>
                                        <app-ri-transcript
                                          [text]="pretty(a.resultJson)"
                                          [allUntrusted]="true"
                                          untrustedLabel="Tool result — untrusted, not instructions"
                                        />
                                      </details>
                                    } @else if (!a.resultRef) {
                                      <span class="sub">no result recorded</span>
                                    }
                                  </td>
                                  <td>{{ stamp(a.atUtc) }}</td>
                                  <td class="num">{{ num(a.durationMs, 0) }}</td>
                                  <td>{{ cost(a) }}</td>
                                  <td>
                                    <a [routerLink]="[intel, 'mandates', a.mandateId]"
                                      >#{{ a.mandateId }}</a
                                    >
                                    v{{ a.mandateVersion }} · policy v{{ a.policyVersion }}
                                  </td>
                                </tr>
                              }
                            </tbody>
                          </table>
                        </div>
                      }
                    </div>
                  }
                </li>
              }
            </ol>
          </rk-section>
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="relatedRows()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-agent-run"
          />
        </ng-container>
      </rk-page-shell>
    }

    <app-rs-reason-dialog
      [open]="stopOpen()"
      [title]="'Stop agent run #' + id()"
      message="What changes: the run stops at its next check (≤ one step, about 30 s). What does not: tool calls already executed are kept, and its mandate stays as it is. A stopped run cannot be resumed — research starts a new run when it needs one."
      confirmLabel="Stop run"
      tone="danger"
      [max]="1000"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="stopError()"
      (confirmed)="stop($event)"
      (cancelled)="closeStop()"
    />
  `,
})
export class RiAgentRunPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly compactNumber = compactNumber;
  readonly intel = INTEL;
  readonly state = riState;
  readonly label = riLabel;
  readonly num = num;

  readonly id = signal(0);
  readonly runState = signal<PanelState<ResearchAgentRun>>(IDLE);
  readonly stepsState = signal<PanelState<ResearchAgentStep[]>>(IDLE);
  readonly actionsState = signal<PanelState<PagedData<ResearchAgentAction>>>(IDLE);
  readonly run = computed(() => this.runState().data);
  readonly live = computed(() => isRunLive(this.run()?.status ?? ''));
  readonly canStop = computed(() => this.auth.hasPermission(Permission.IntelMandate));
  readonly loading = computed(
    () => this.runState().status === 'loading' || this.stepsState().status === 'loading',
  );
  readonly open = signal<ReadonlySet<number>>(new Set());
  /** LLM invocations read on demand (engine gaps/ri `GET llm-invocations/{id}`, the same visibility as this run). */
  readonly invocations = signal<ReadonlyMap<number, PanelState<ResearchLlmInvocation>>>(new Map());
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  /** The browser clock when the run was read — "running for …" is measured to it. */
  private readonly now = signal(Date.now());

  readonly steps = computed<StepView[]>(() => {
    const actions = this.actionsState().data?.data ?? [];
    return [...(this.stepsState().data ?? [])]
      .sort((a, b) => a.sequence - b.sequence)
      .map((step) => {
        const decision = parseDecision(step.responseJson);
        return {
          step,
          transcript: parseTranscript(step.transcriptJson),
          decision,
          decisionText: decision ? decisionText(decision) : '',
          actions: stepActions(actions, step.id),
        };
      });
  });

  readonly allActions = computed(() => this.actionsState().data?.data ?? []);

  /** The engine sends at most 200 calls for the run: when it holds more, say so (never a silent cap). */
  readonly actionCapText = computed(() => {
    const page = this.actionsState().data;
    if (!page) return null;
    const total = page.pager?.totalItemCount ?? page.data.length;
    return total > page.data.length
      ? `${page.data.length} of ${total} tool calls shown — the steps list the first ${ACTION_CAP}.`
      : null;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.run();
    if (!r) return [];
    return riTrail(
      [
        crumb('programme', r.programmeId),
        crumb('question', r.questionId),
        crumb('mandate', r.mandateId),
      ],
      { kind: 'run', label: `#${r.id}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      {
        label: 'Mandate',
        value: `#${r.mandateId}`,
        route: [INTEL, 'mandates', r.mandateId],
        aside: `policy v${r.policyVersion}`,
      },
      {
        label: 'Programme',
        value: r.programmeId ? `#${r.programmeId}` : null,
        route: r.programmeId ? [INTEL, 'programmes', r.programmeId] : undefined,
        empty: 'none',
      },
      {
        label: 'Question',
        value: r.questionId ? `#${r.questionId}` : null,
        route: r.questionId ? [INTEL, 'questions', r.questionId] : undefined,
        empty: 'none',
      },
      { label: 'Identity', value: r.identityClientId, mono: true },
      { label: 'Started', value: utcStamp(r.startedAtUtc) },
      {
        label: 'Ended',
        value: r.endedAtUtc ? utcStamp(r.endedAtUtc) : null,
        empty: 'still running',
      },
      {
        label: 'Stop reason',
        value: r.stopReason,
        empty: 'not stopped',
        wide: !!r.stopReason && r.stopReason.length > 40,
      },
      { label: 'Stopped by', value: r.stoppedBy, empty: '—' },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.run();
    if (!r) return [];
    const steps = this.stepsState().data ?? [];
    const offered = steps.reduce((n, s) => n + s.toolCallCount, 0);
    const done = steps.reduce((n, s) => n + s.toolCallsDone, 0);
    const acts = this.allActions();
    const refused = acts.filter((a) => isRefusal(a.decision)).length;
    const security = acts.filter(
      (a) => a.decision === 'RefusedPermission' || a.decision === 'RefusedIrreversible',
    ).length;
    const end = r.endedAtUtc ? new Date(r.endedAtUtc).getTime() : this.now();
    const secs = (end - new Date(r.startedAtUtc).getTime()) / 1000;
    return [
      { label: 'Steps', value: r.stepCount, caption: `${steps.length} read` },
      {
        label: 'Tool calls',
        value: offered ? `${done}/${offered}` : 0,
        caption: offered ? 'done / asked for, over the steps read' : 'none asked for',
      },
      {
        label: 'Refused calls',
        value: refused,
        caption: `${ofTotal(refused, acts.length)} calls read · ${count(security, 'security refusal')}`,
        tone: security > 0 ? 'bad' : refused > 0 ? 'warn' : undefined,
      },
      {
        label: 'Tokens in / out',
        value: `${compactNumber(r.tokensIn)} / ${compactNumber(r.tokensOut)}`,
        caption: 'the whole run',
      },
      {
        label: 'Compute',
        value: formatSeconds(r.computeSeconds),
        caption: 'charged to the mandate',
      },
      {
        label: r.endedAtUtc ? 'Ran for' : 'Running for',
        value: Number.isFinite(secs) && secs >= 0 ? duration(secs) : null,
        caption: r.endedAtUtc ? 'start → end' : 'start → read time',
      },
    ];
  });

  readonly relatedRows = computed<RiRelated[]>(() => {
    const r = this.run();
    if (!r) return [];
    return relatedRows([
      related('mandate', r.mandateId, `policy v${r.policyVersion}`),
      related('programme', r.programmeId),
      related('question', r.questionId),
      {
        kind: 'Gateway audit',
        label: 'All tool calls of this run',
        route: [INTEL, 'agents'],
        query: { runId: r.id },
      },
      {
        kind: 'Same role',
        label: `${r.role} runs`,
        route: [INTEL, 'agents'],
        query: { role: r.role },
      },
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const r = this.run();
    if (!r) return [];
    const out: RiHint[] = [];
    const acts = this.allActions();
    const security = acts.filter(
      (a) => a.decision === 'RefusedPermission' || a.decision === 'RefusedIrreversible',
    ).length;
    if (security > 0)
      out.push({
        tone: 'bad',
        text: `The gateway refused ${count(security, 'call')} on permission or irreversibility — a security signal; nothing was executed for ${security === 1 ? 'it' : 'them'}.`,
      });
    const flagged = this.steps().filter((v) => v.transcript?.flags.length).length;
    if (flagged > 0)
      out.push({
        tone: 'warn',
        text: `${count(flagged, 'step')} carried retrieved text flagged as possible prompt injection; the gateway checks every call regardless.`,
      });
    if (isRunLive(r.status))
      out.push({
        tone: 'info',
        text: 'Running on its own under its mandate. Stopping is an optional override; nothing waits for you.',
      });
    else
      out.push({
        tone: 'neutral',
        text: `Ended${r.stopReason ? `: ${r.stopReason}` : ''}. Its executed tool calls stay on record.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      { key: 'record', label: `#${r.id}`, mono: true },
      { key: 'v', label: r.version, mono: true },
      { key: 'policy', label: `v${r.policyVersion}`, mono: true },
      { key: 'started', label: utcStamp(r.startedAtUtc) },
    ];
  });

  readonly stopOpen = signal(false);
  readonly busy = signal(false);
  readonly stopError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  ngOnInit(): void {
    this.id.set(Number(this.route.snapshot.paramMap.get('id')));
    // `agents/77#step-901` (the gateway audit's step links) opens that step.
    const frag = (this.route.snapshot as { fragment?: string | null }).fragment ?? null;
    const m = frag ? /^step-(\d+)$/.exec(frag) : null;
    if (m) this.open.set(new Set([Number(m[1])]));
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('agents').subscribe((t) => {
        const e = t.event as { subjectId?: number | null; subjectType?: string } | undefined;
        // A push for another run (or a poll while this one is over) does not re-read.
        if (t.cause === 'push' && e?.subjectType === 'run' && e.subjectId !== this.id()) return;
        if (t.cause === 'poll' && !this.live()) return;
        if (!this.stopOpen()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  isOpen(id: number): boolean {
    return this.open().has(id);
  }

  toggle(id: number): void {
    const next = new Set(this.open());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.open.set(next);
  }

  refusals(v: StepView): number {
    return v.actions.filter((a) => isRefusal(a.decision)).length;
  }

  cost(a: ResearchAgentAction): string {
    return actionCost(a.costJson).text;
  }

  pretty(json: string | null): string {
    const p = parsed(json);
    return typeof p === 'string' ? p : JSON.stringify(p, null, 2);
  }

  invocationOf(id: number): PanelState<ResearchLlmInvocation> | undefined {
    return this.invocations().get(id);
  }

  /** Reads one LLM invocation (once; `again` re-reads after a failure). A `-14` reads "hidden from you or does not exist". */
  readInvocation(id: number, again = false): void {
    const had = this.invocations().get(id);
    if (had && !again && had.status !== 'error') return;
    const put = (st: PanelState<ResearchLlmInvocation>) =>
      this.invocations.set(new Map(this.invocations()).set(id, st));
    put(LOADING);
    this.api.llmInvocation(id).subscribe({
      next: (r) => put(envelopeState(r, 'The LLM call could not be read.', () => false)),
      error: (e: unknown) => put(failureState(e, 'The LLM call could not be read.')),
    });
  }

  invocationFacts(i: ResearchLlmInvocation): RkFact[] {
    return [
      { label: 'Provider', value: i.provider },
      {
        label: 'Model',
        value: i.resolvedModel ?? i.model,
        mono: true,
        aside: i.resolvedModel && i.resolvedModel !== i.model ? `configured ${i.model}` : undefined,
        hint: i.resolvedModel ? undefined : 'the provider reported no resolved model',
      },
      { label: 'Purpose', value: i.purpose, mono: true },
      {
        label: 'Prompt version',
        value: i.promptVersion,
        mono: true,
        empty: 'not recorded',
        hint: `prompt hash ${i.promptHash}`,
      },
      {
        label: 'Tokens in / out',
        value: `${compactNumber(i.tokensInput)} / ${compactNumber(i.tokensOutput)}`,
        aside:
          i.tokensCacheRead || i.tokensCacheWrite
            ? `cache ${compactNumber(i.tokensCacheRead)} read · ${compactNumber(i.tokensCacheWrite)} written`
            : undefined,
      },
      {
        label: 'Cost',
        value: `$${num(i.costIsNotional ? i.notionalCostUsd : i.costUsd, 4)}`,
        aside: i.costIsNotional ? 'notional — not billed' : undefined,
      },
      { label: 'Latency', value: `${num(i.latencyMs, 0)} ms` },
      { label: 'Outcome', value: LLM_OUTCOMES[i.outcome] ?? i.outcome },
      { label: 'Invoked', value: utcStamp(i.invokedAtUtc) },
      ...(i.errorMessage ? [{ label: 'Error', value: i.errorMessage, wide: true }] : []),
    ];
  }

  stepFacts(s: ResearchAgentStep): RkFact[] {
    return [
      {
        label: 'Prompt',
        value: s.promptTemplateId,
        mono: true,
        aside: s.promptVersion ?? undefined,
        empty: 'not recorded',
      },
      { label: 'Model', value: s.modelId, aside: s.provider ?? undefined, empty: 'not recorded' },
      {
        label: 'LLM invocation',
        value: s.llmInvocationId !== null ? `#${s.llmInvocationId}` : null,
        mono: true,
        empty: 'not called',
      },
      { label: 'Attempts', value: s.attempts },
      {
        label: 'Tokens in / out',
        value: `${compactNumber(s.tokensIn)} / ${compactNumber(s.tokensOut)}`,
      },
      { label: 'Started', value: utcStamp(s.startedAtUtc ?? s.createdAtUtc) },
      {
        label: 'Completed',
        value: s.completedAtUtc ? utcStamp(s.completedAtUtc) : null,
        empty: 'not yet',
      },
      {
        label: 'Digests',
        value: `context ${shortSha(s.contextDigest)} · transcript ${shortSha(s.transcriptDigest)}`,
        mono: true,
        hint: `context ${s.contextDigest ?? '—'} · transcript ${s.transcriptDigest ?? '—'}`,
      },
      ...(s.stopReason ? [{ label: 'Stop reason', value: s.stopReason, wide: true }] : []),
    ];
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.runState.set({ status: 'notFound', data: null, message: 'No such run.' });
      return;
    }
    if (!quiet) this.refreshError.set(null);
    if (!quiet || !this.run()) this.runState.set(LOADING);
    this.api.agentRun(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The run could not be read.');
        if (quiet && this.run() && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The run could not be read.');
          return;
        }
        this.runState.set(s);
        this.now.set(Date.now());
        this.readAt.set(new Date().toISOString());
        if (s.status === 'ready') this.refreshError.set(null);
      },
      error: (e: unknown) => {
        if (quiet && this.run()) {
          this.refreshError.set(failureState(e, 'The run could not be read.').message);
          return;
        }
        this.runState.set(failureState(e, 'The run could not be read.'));
      },
    });
    this.loadSteps(quiet);
  }

  loadSteps(quiet = false): void {
    const id = this.id();
    if (!quiet || !this.stepsState().data) this.stepsState.set(LOADING);
    this.api.agentSteps(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The steps could not be read.');
        if (quiet && this.stepsState().data && s.status !== 'ready' && s.status !== 'empty') {
          this.refreshError.set(s.message ?? 'The steps could not be read.');
          return;
        }
        this.stepsState.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.stepsState().data) {
          this.refreshError.set(failureState(e, 'The steps could not be read.').message);
          return;
        }
        this.stepsState.set(failureState(e, 'The steps could not be read.'));
      },
    });
    this.api.agentActions({ runId: id, itemCountPerPage: ACTION_CAP }).subscribe({
      next: (r) => {
        const s = envelopeState<PagedData<ResearchAgentAction>>(
          r,
          'The tool calls could not be read.',
          (d) => !d.data?.length,
        );
        if (quiet && this.actionsState().data && s.status !== 'ready' && s.status !== 'empty')
          return;
        this.actionsState.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.actionsState().data) return;
        this.actionsState.set(failureState(e, 'The tool calls could not be read.'));
      },
    });
  }

  openStop(): void {
    this.stopError.set(null);
    this.stopOpen.set(true);
  }

  closeStop(): void {
    if (this.busy()) return;
    this.stopOpen.set(false);
  }

  stop(reason: string): void {
    this.busy.set(true);
    this.stopError.set(null);
    this.api.stopAgentRun(this.id(), reason).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.stopOpen.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; the run continues for now.',
          });
          return;
        }
        if (!r.status) {
          this.stopError.set(r.message ?? 'The stop was refused.');
          return;
        }
        this.stopOpen.set(false);
        if (r.data) this.runState.set({ status: 'ready', data: r.data, message: null });
        this.notice.set({
          tone: 'ok',
          text: r.message ?? 'The run is stopping (effective within one step).',
        });
        this.loadSteps(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.stopError.set(writeFailure(e, 'The stop was refused.').message);
      },
    });
  }
}
