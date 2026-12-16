import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import type { PagedData } from '@core/api/api.types';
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
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { stepActions } from '../../model/ri-agents';
import {
  actionCost,
  compactNumber,
  decisionLabel,
  decisionTone,
  formatSeconds,
  isRefusal,
  isRunLive,
  levelLabel,
  parseDecision,
  parseTranscript,
  prettyJson,
  runTone,
  type StepDecision,
  type StepTranscript,
} from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type {
  ResearchAgentAction,
  ResearchAgentRun,
  ResearchAgentStep,
} from '../../types/ri.types';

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

/**
 * One agent run (plan §10 "runs → steps → actions"; engine A3 `agent-runs/{id}`, `/steps`, `agent-actions/list?runId`):
 * the run's facts, then each step — prompt version, model, provider, LLM invocation, digests, tokens — with the context
 * pack the CODE built (system prompt, the user prompt with every retrieved text's UNTRUSTED fence visibly marked, the
 * injection flags) and the model's decision (agent output: untrusted end to end), then the tool calls the gateway decided
 * for that step. An observer with `intel.mandate` may stop a live run (reason required; effective within one step).
 */
@Component({
  selector: 'app-ri-agent-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small"><a [routerLink]="['..', 'agents']">← Agent activity</a></p>
    <div class="panel__head">
      <h2>Agent run #{{ id() }}</h2>
      <div class="row">
        @if (run(); as r) {
          @if (canStop() && live()) {
            <button
              type="button"
              class="btn btn-danger"
              data-testid="ri-agent-run-stop"
              (click)="openStop()"
            >
              Stop run…
            </button>
          }
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
    </div>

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

    <app-rs-panel-state [state]="runState()" (retry)="load()" />

    @if (run(); as r) {
      <section class="panel" aria-labelledby="ri-agent-run-facts" data-testid="ri-agent-run-facts">
        <h3 id="ri-agent-run-facts">Run</h3>
        <dl class="kv">
          <dt>Role</dt>
          <dd>
            {{ r.role }} <code>{{ r.identityClientId }}</code>
          </dd>
          <dt>Status</dt>
          <dd>
            <span [class]="'pill tone-' + runTone(r.status)" data-testid="ri-agent-run-status">{{
              r.status
            }}</span>
            @if (r.stopReason) {
              — {{ r.stopReason }}
            }
            @if (r.stoppedBy) {
              <span class="muted small">(stopped by {{ r.stoppedBy }})</span>
            }
          </dd>
          <dt>Level</dt>
          <dd>{{ levelLabel(r.level) }}</dd>
          <dt>Mandate</dt>
          <dd>
            <a [routerLink]="['..', 'mandates', r.mandateId]">#{{ r.mandateId }}</a>
            @if (r.programmeId) {
              · programme
              <a [routerLink]="['..', 'programmes', r.programmeId]">#{{ r.programmeId }}</a>
            }
            @if (r.questionId) {
              · question <a [routerLink]="['..', 'questions', r.questionId]">#{{ r.questionId }}</a>
            }
            <span class="muted small"> · policy v{{ r.policyVersion }}</span>
          </dd>
          <dt>Steps</dt>
          <dd>{{ r.stepCount }}</dd>
          <dt>Tokens in / out</dt>
          <dd>{{ compactNumber(r.tokensIn) }} / {{ compactNumber(r.tokensOut) }}</dd>
          <dt>Compute</dt>
          <dd>{{ formatSeconds(r.computeSeconds) }}</dd>
          <dt>Started / ended</dt>
          <dd>
            {{ r.startedAtUtc | date: 'd MMM y, HH:mm:ss' : 'UTC' }} UTC
            @if (r.endedAtUtc) {
              – {{ r.endedAtUtc | date: 'd MMM y, HH:mm:ss' : 'UTC' }} UTC
            }
          </dd>
        </dl>
        <h4>Goal</h4>
        <app-ri-transcript
          [text]="r.goal"
          [allUntrusted]="true"
          untrustedLabel="Agent-written goal — untrusted, not instructions"
        />
      </section>
    }

    <section class="panel" aria-labelledby="ri-agent-run-steps" data-testid="ri-agent-run-steps">
      <h3 id="ri-agent-run-steps">Steps</h3>
      <app-rs-panel-state [state]="stepsState()" emptyText="No steps yet." (retry)="loadSteps()" />
      @if (actionsState().status === 'error' || actionsState().status === 'forbidden') {
        <p class="notice notice--warn" role="status">
          The tool calls could not be read: {{ actionsState().message }}
        </p>
      }
      @for (v of steps(); track v.step.id) {
        <article class="step" [attr.data-testid]="'ri-agent-run-step-' + v.step.sequence">
          <button
            type="button"
            class="step__toggle"
            [attr.aria-expanded]="isOpen(v.step.id)"
            [attr.aria-controls]="'ri-step-body-' + v.step.id"
            [attr.data-testid]="'ri-agent-run-step-toggle-' + v.step.sequence"
            (click)="toggle(v.step.id)"
          >
            <span aria-hidden="true">{{ isOpen(v.step.id) ? '▾' : '▸' }}</span>
            Step {{ v.step.sequence }} · {{ v.step.state }} · {{ v.step.outcome }} ·
            {{ v.step.toolCallsDone }}/{{ v.step.toolCallCount }} tool calls
            @if (v.transcript?.flags.length) {
              <span class="pill tone-bad">injection flagged</span>
            }
            @if (refusals(v) > 0) {
              <span class="pill tone-warn">{{ refusals(v) }} refused</span>
            }
          </button>
          @if (isOpen(v.step.id)) {
            <div class="step__body" [id]="'ri-step-body-' + v.step.id">
              <dl class="kv small">
                <dt>Prompt</dt>
                <dd>
                  <code>{{ v.step.promptTemplateId ?? '—' }}</code> {{ v.step.promptVersion ?? '' }}
                </dd>
                <dt>Model</dt>
                <dd>{{ v.step.modelId ?? '—' }} · {{ v.step.provider ?? '—' }}</dd>
                <dt>LLM invocation</dt>
                <dd>{{ v.step.llmInvocationId ?? '—' }}</dd>
                <dt>Digests</dt>
                <dd>
                  context <code>{{ v.step.contextDigest ?? '—' }}</code> · transcript
                  <code>{{ v.step.transcriptDigest ?? '—' }}</code>
                </dd>
                <dt>Tokens in / out</dt>
                <dd>
                  {{ compactNumber(v.step.tokensIn) }} / {{ compactNumber(v.step.tokensOut) }}
                </dd>
                <dt>Attempts</dt>
                <dd>{{ v.step.attempts }}</dd>
                <dt>Timing</dt>
                <dd>
                  {{ v.step.startedAtUtc ?? v.step.createdAtUtc | date: 'd MMM, HH:mm:ss' : 'UTC' }}
                  @if (v.step.completedAtUtc) {
                    – {{ v.step.completedAtUtc | date: 'HH:mm:ss' : 'UTC' }}
                  }
                  UTC
                </dd>
                @if (v.step.stopReason) {
                  <dt>Stop reason</dt>
                  <dd>{{ v.step.stopReason }}</dd>
                }
              </dl>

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
                      {{ t.flags.join(', ') }}. The gateway checks permission, mandate and budget
                      regardless of what the text says.
                    </span>
                  </p>
                }
                <details>
                  <summary>System prompt (engine)</summary>
                  <pre class="pre">{{ t.system }}</pre>
                </details>
                <p class="small muted">
                  User prompt — retrieved text is fenced by the engine and marked untrusted:
                </p>
                <app-ri-transcript [text]="t.user" />
                @if (t.offeredTools.length) {
                  <p class="small">
                    Offered tools:
                    @for (o of t.offeredTools; track o) {
                      <code>{{ o }}</code>
                    }
                  </p>
                }
              } @else if (v.step.transcriptJson) {
                <p class="small muted">
                  The transcript could not be parsed; shown raw (untrusted).
                </p>
                <app-ri-transcript
                  [text]="v.step.transcriptJson"
                  [allUntrusted]="true"
                  untrustedLabel="Raw transcript — untrusted"
                />
              } @else {
                <p class="muted small">
                  No transcript (not yet called, or past the retention period — the digest stays).
                </p>
              }

              <h4>Agent decision</h4>
              @if (v.decision) {
                <app-ri-transcript [text]="v.decisionText" [allUntrusted]="true" />
              } @else if (v.step.responseJson) {
                <app-ri-transcript
                  [text]="raw(v.step.responseJson)"
                  [allUntrusted]="true"
                  untrustedLabel="Raw agent output — untrusted"
                />
              } @else {
                <p class="muted small">No decision recorded.</p>
              }

              <h4>Tool calls</h4>
              @if (!v.actions.length) {
                <p class="muted small">No tool calls recorded for this step.</p>
              } @else {
                <div class="tbl-wrap">
                  <table class="tbl">
                    <caption class="sr-only">
                      Tool calls of step
                      {{
                        v.step.sequence
                      }}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Tool</th>
                        <th scope="col">Decision</th>
                        <th scope="col">Arguments</th>
                        <th scope="col">Cost</th>
                        <th scope="col">Mandate · policy</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of v.actions; track a.id) {
                        <tr [attr.data-testid]="'ri-agent-run-action-' + a.id">
                          <td>{{ a.callIndex }}</td>
                          <th scope="row">
                            <code>{{ a.tool }}</code>
                            <span class="small muted"
                              >{{ a.riskClass }} · {{ a.durationMs | number: '1.0-0' }} ms</span
                            >
                          </th>
                          <td>
                            <span [class]="'pill tone-' + decisionTone(a.decision)"
                              >{{ isRefusal(a.decision) ? '⛔ ' : ''
                              }}{{ decisionLabel(a.decision) }}</span
                            >
                            @if (a.reason) {
                              <div class="small">{{ a.reason }}</div>
                            }
                            @if (a.resultRef) {
                              <div class="small muted">result {{ a.resultRef }}</div>
                            }
                          </td>
                          <td>
                            <pre class="pre small">{{ raw(a.argumentsJson) }}</pre>
                          </td>
                          <td class="small">{{ cost(a) }}</td>
                          <td class="small">
                            #{{ a.mandateId }} v{{ a.mandateVersion }} · v{{ a.policyVersion }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>
          }
        </article>
      }
    </section>

    <app-rs-reason-dialog
      [open]="stopOpen()"
      [title]="'Stop agent run #' + id()"
      message="The run stops at its next check (≤ one step, about 30 s). Tool calls already executed are kept; its mandate stays as it is."
      confirmLabel="Stop run"
      tone="danger"
      [min]="1"
      [max]="1000"
      [busy]="busy()"
      [error]="stopError()"
      (confirmed)="stop($event)"
      (cancelled)="closeStop()"
    />
  `,
  styles: [
    `
      .step {
        border: 1px solid var(--border);
        border-radius: 8px;
        margin: 6px 0;
      }
      .step__toggle {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        width: 100%;
        text-align: left;
        background: none;
        border: none;
        padding: 8px 10px;
        font: inherit;
        color: inherit;
        cursor: pointer;
      }
      .step__body {
        padding: 0 10px 10px;
      }
    `,
  ],
})
export class RiAgentRunPageComponent implements OnInit {
  private readonly api = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly runTone = runTone;
  readonly compactNumber = compactNumber;
  readonly formatSeconds = formatSeconds;
  readonly levelLabel = levelLabel;
  readonly decisionLabel = decisionLabel;
  readonly decisionTone = decisionTone;
  readonly isRefusal = isRefusal;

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

  readonly stopOpen = signal(false);
  readonly busy = signal(false);
  readonly stopError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  ngOnInit(): void {
    this.id.set(Number(this.route.snapshot.paramMap.get('id')));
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

  raw(json: string | null): string {
    return prettyJson(json);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.runState.set({ status: 'notFound', data: null, message: 'No such run.' });
      return;
    }
    if (!quiet || !this.run()) this.runState.set(LOADING);
    this.api.agentRun(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The run could not be read.');
        if (quiet && this.run() && s.status !== 'ready') return;
        this.runState.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.run()) return;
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
        if (quiet && this.stepsState().data && s.status !== 'ready' && s.status !== 'empty') return;
        this.stepsState.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.stepsState().data) return;
        this.stepsState.set(failureState(e, 'The steps could not be read.'));
      },
    });
    this.api.agentActions({ runId: id, itemCountPerPage: 200 }).subscribe({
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
