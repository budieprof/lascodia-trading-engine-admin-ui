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
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';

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
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { RiTypedConfirmComponent } from '../../components/ri-typed-confirm/ri-typed-confirm.component';
import {
  isRouteMissing,
  isVersionConflict,
  prettyJson,
  typedMatches,
  type Tone,
} from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDeployApiService } from '../../services/ri-deploy-api.service';
import {
  CONFIRMATION_STATUSES,
  DEPLOY_REASON_MAX,
  DEPLOY_REASON_MIN,
  HANDOFF_STATUSES,
  type ResearchConfirmation,
  type ResearchDeploymentStatus,
  type ResearchHandoff,
} from '../../types/ri-deploy.types';

const WAITS = 'feat/ri-c (wave C merge)';

/** A wave C read: a route the deployed engine does not serve yet is `pending`, never an error. */
type Read<T> = PanelState<T> | { status: 'pending'; data: null; message: null };

type Pending =
  | { kind: 'halt'; handoff: ResearchHandoff }
  | { kind: 'retire'; handoff: ResearchHandoff }
  | { kind: 'haltAll' }
  | { kind: 'resumeAll' };

export function verdictTone(v: string): Tone {
  return v === 'Diverged' || v === 'DrawdownBreach' ? 'bad' : v === 'Within' ? 'ok' : 'muted';
}

export function handoffTone(s: string): Tone {
  switch (s) {
    case 'Live':
      return 'ok';
    case 'Paper':
    case 'Qualifying':
      return 'info';
    case 'Paused':
      return 'warn';
    case 'Halted':
      return 'bad';
    default:
      return 'muted';
  }
}

export function confirmationTone(s: string): Tone {
  return s === 'Confirmed'
    ? 'ok'
    : s === 'NotConfirmed'
      ? 'muted'
      : s === 'Failed'
        ? 'bad'
        : 'info';
}

/**
 * Wave C (engine feat/ri-c, `ResearchIntelligenceDeploymentController`): the deployment status with the research-origin
 * risk caps in effect (policy, and an account's when an id is given), holdout-protocol confirmations, handoffs into the
 * autonomous strategy pipeline with their FR-23 accountability records, and the OPTIONAL overrides (`intel.mandate`):
 * halt / retire one research strategy, halt / resume all research deployment — each with a reason of 10–1000 characters
 * and a typed word. The pipeline never waits for any of them.
 */
@Component({
  selector: 'app-ri-deploy-wave-c',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    PanelStateComponent,
    ReasonDialogComponent,
    RiPendingComponent,
    RiTypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-deploy-notice"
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

    <section class="panel" aria-labelledby="ri-dep-status">
      <h3 id="ri-dep-status">Deployment status and research-origin risk caps</h3>
      <div class="filters">
        <label>
          Trading account id (optional — its caps)
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            [ngModel]="accountId()"
            (ngModelChange)="accountId.set($event)"
            data-testid="ri-deploy-account"
          />
        </label>
        <button
          type="button"
          class="btn"
          (click)="loadStatus()"
          data-testid="ri-deploy-account-apply"
        >
          Show
        </button>
      </div>
      @if (status().status === 'pending') {
        <app-ri-pending
          detail="the deployment status is not served by this engine yet."
          [waitsOn]="waits"
        />
      } @else {
        <app-rs-panel-state [state]="$any(status())" (retry)="loadStatus()" />
      }
      @if (statusData(); as s) {
        <dl class="kv" data-testid="ri-deploy-status">
          <dt>Research deployment</dt>
          <dd [class.bad]="s.deploymentHalted" data-testid="ri-deploy-halted">
            {{ s.deploymentHalted ? 'HALTED' : 'Running' }}
            @if (s.deploymentHalted) {
              by {{ s.deploymentHaltedBy ?? 'unknown' }}
              @if (s.deploymentHaltedAtUtc) {
                at {{ s.deploymentHaltedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
              }
              @if (s.deploymentHaltedReason) {
                — “{{ s.deploymentHaltedReason }}”
              }
            }
          </dd>
          <dt>Confirmation threshold</dt>
          <dd>deflated significance ≥ {{ s.confirmationMinDeflatedSignificance }}</dd>
          <dt>Risk check step</dt>
          <dd>
            <code>{{ s.riskStep }}</code>
          </dd>
          <dt>Confirmations</dt>
          <dd>{{ counts(s.confirmations) }}</dd>
          <dt>Handoffs</dt>
          <dd>{{ counts(s.handoffs) }}</dd>
        </dl>
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-deploy-caps">
            <caption>
              Research-origin risk caps in effect
            </caption>
            <thead>
              <tr>
                <th scope="col">Layer</th>
                <th scope="col">Share of account risk</th>
                <th scope="col">Initial lot cap</th>
                <th scope="col">For first live days</th>
                <th scope="col">Drawdown auto-pause</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Policy</th>
                <td>{{ s.policyCaps.riskSharePct }} %</td>
                <td>{{ s.policyCaps.initialLotCap }} lot</td>
                <td>{{ s.policyCaps.initialLotCapDays }}</td>
                <td>{{ s.policyCaps.drawdownAutoPause ? 'on' : 'off' }}</td>
                <td>{{ s.policyCaps.source }}</td>
              </tr>
              @if (s.accountCaps; as a) {
                <tr data-testid="ri-deploy-account-caps">
                  <th scope="row">Account #{{ s.tradingAccountId }}</th>
                  <td>{{ a.riskSharePct }} %</td>
                  <td>{{ a.initialLotCap }} lot</td>
                  <td>{{ a.initialLotCapDays }}</td>
                  <td>{{ a.drawdownAutoPause ? 'on' : 'off' }}</td>
                  <td>{{ a.source }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (s.activeHandoffs.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-deploy-active">
              <caption>
                Active research strategies and their initial lot cap
              </caption>
              <thead>
                <tr>
                  <th scope="col">Handoff</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Status</th>
                  <th scope="col">Live trading days</th>
                  <th scope="col">Initial lot cap</th>
                </tr>
              </thead>
              <tbody>
                @for (a of s.activeHandoffs; track a.handoffId) {
                  <tr>
                    <th scope="row">#{{ a.handoffId }}</th>
                    <td>
                      <a [routerLink]="['/strategies', a.strategyId]"
                        >Strategy #{{ a.strategyId }}</a
                      >
                    </td>
                    <td [class]="'tone-' + handoffTone(a.status)">{{ a.status }}</td>
                    <td>{{ a.liveTradingDays }}</td>
                    <td>
                      {{
                        a.initialLotCapActive ? a.initialLotCapDaysLeft + ' day(s) left' : 'lifted'
                      }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted small" role="status">No active research-origin strategy.</p>
        }
        @if (canOverride()) {
          <div class="row">
            @if (s.deploymentHalted) {
              <button
                type="button"
                class="btn btn-lg"
                data-testid="ri-deploy-resume-all"
                (click)="ask({ kind: 'resumeAll' })"
              >
                Resume research deployment…
              </button>
            } @else {
              <button
                type="button"
                class="btn btn-lg btn-danger"
                data-testid="ri-deploy-halt-all"
                (click)="ask({ kind: 'haltAll' })"
              >
                Halt all research deployment…
              </button>
            }
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-dep-conf">
      <h3 id="ri-dep-conf">Confirmations (holdout protocol)</h3>
      <p class="muted small">
        Pre-registered, frozen candidates evaluated exactly once on an Untouched window and disposed
        by the pre-registered rule. No retry, no threshold change.
      </p>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="confStatus()"
            (ngModelChange)="confStatus.set($event); loadConfirmations()"
            data-testid="ri-deploy-conf-status"
          >
            <option value="">All</option>
            @for (s of confirmationStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
      </div>
      @if (confirmations().status === 'pending') {
        <app-ri-pending
          detail="holdout-protocol confirmations are not served by this engine yet."
          [waitsOn]="waits"
        />
      } @else {
        <app-rs-panel-state
          [state]="$any(confirmations())"
          emptyText="No confirmation has run yet."
          (retry)="loadConfirmations()"
        />
      }
      @if (confirmations().data?.data; as rows) {
        @if (rows.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-deploy-confirmations">
              <caption class="sr-only">
                Holdout-protocol confirmations
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Candidate</th>
                  <th scope="col">Window</th>
                  <th scope="col">Deflated significance</th>
                  <th scope="col">Status</th>
                  <th scope="col">Provenance</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows; track c.id) {
                  <tr [attr.data-testid]="'ri-deploy-conf-' + c.id">
                    <th scope="row">
                      <button
                        type="button"
                        class="link-btn"
                        [attr.aria-expanded]="openConf() === c.id"
                        (click)="toggleConf(c)"
                      >
                        #{{ c.id }}
                      </button>
                    </th>
                    <td>
                      <code>{{ c.candidateKey }}</code>
                      <div class="small">{{ c.symbol }} {{ c.timeframe }} · {{ c.familyKey }}</div>
                    </td>
                    <td class="small">
                      {{ c.windowFromUtc | date: 'MMM y' : 'UTC' }} –
                      {{ c.windowToUtc | date: 'MMM y' : 'UTC' }}
                    </td>
                    <td>
                      {{ c.deflatedSignificance }}
                      <span class="muted small">({{ c.familyTrialCount }} family trials)</span>
                    </td>
                    <td [class]="'tone-' + confirmationTone(c.status)">
                      {{ c.status }}
                      @if (c.dispositionReason) {
                        <div class="small">{{ c.dispositionReason }}</div>
                      }
                    </td>
                    <td class="small">
                      registration #{{ c.registrationId }}
                      <code>{{ c.registrationDesignHash.slice(0, 12) }}</code> ·
                      <a [routerLink]="['/research-studio', c.researchStudyId]"
                        >study #{{ c.researchStudyId }}</a
                      >
                      · holdout #{{ c.holdoutEvaluationId }} ·
                      <a [routerLink]="['../agents', c.agentRunId]">run #{{ c.agentRunId }}</a> ·
                      <a [routerLink]="['../mandates', c.mandateId]">mandate #{{ c.mandateId }}</a>
                      @if (c.questionId) {
                        ·
                        <a [routerLink]="['../questions', c.questionId]"
                          >question #{{ c.questionId }}</a
                        >
                      }
                    </td>
                  </tr>
                  @if (openConf() === c.id) {
                    <tr>
                      <td colspan="6" data-testid="ri-deploy-conf-detail">
                        <app-rs-panel-state [state]="confDetail()" (retry)="toggleConf(c, true)" />
                        @if (confDetail().data; as d) {
                          <h4>Preconditions (checked by code)</h4>
                          <pre class="pre">{{ pretty(d.preconditions) }}</pre>
                          <h4>Decision rule (pre-registered)</h4>
                          <pre class="pre">{{ pretty(d.decisionRule) }}</pre>
                          <h4>Result</h4>
                          <pre class="pre">{{ pretty(d.result) || 'not disposed yet' }}</pre>
                          @if (d.significanceComputationId) {
                            <p class="small">
                              Significance computation #{{ d.significanceComputationId }}
                            </p>
                          }
                        }
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-dep-hand">
      <h3 id="ri-dep-hand">Handoffs — research-origin strategies</h3>
      <p class="muted small">
        Confirmed candidates created as Draft strategies (generation source ResearchIntelligence)
        with full provenance; the autonomous gate stack decides. Live and paper results are compared
        with the registered prediction (FR-23): a divergence retires the strategy and demotes its
        programme automatically.
      </p>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="handStatus()"
            (ngModelChange)="handStatus.set($event); loadHandoffs()"
            data-testid="ri-deploy-hand-status"
          >
            <option value="">All</option>
            @for (s of handoffStatuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <a routerLink="/strategies" data-testid="ri-deployment-strategies-link">All strategies →</a>
      </div>
      @if (handoffs().status === 'pending') {
        <app-ri-pending
          detail="candidate handoffs are not served by this engine yet."
          [waitsOn]="waits"
        />
      } @else {
        <app-rs-panel-state
          [state]="$any(handoffs())"
          emptyText="No candidate has been handed off yet."
          (retry)="loadHandoffs()"
        />
      }
      @if (handoffs().data?.data; as rows) {
        @for (h of rows; track h.id) {
          <article
            class="panel"
            [attr.data-testid]="'ri-deploy-handoff-' + h.id"
            [attr.aria-label]="'Handoff ' + h.id"
          >
            <div class="panel__head">
              <h4>
                Handoff #{{ h.id }} →
                <a [routerLink]="['/strategies', h.strategyId]">strategy #{{ h.strategyId }}</a>
                <span class="pill" [class]="'pill tone-' + handoffTone(h.status)">{{
                  h.status
                }}</span>
              </h4>
              @if (canOverride() && h.status !== 'Retired') {
                <div class="row">
                  @if (h.status !== 'Halted') {
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      [attr.data-testid]="'ri-deploy-halt-' + h.id"
                      (click)="ask({ kind: 'halt', handoff: h })"
                    >
                      Halt…
                    </button>
                  }
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    [attr.data-testid]="'ri-deploy-retire-' + h.id"
                    (click)="ask({ kind: 'retire', handoff: h })"
                  >
                    Retire…
                  </button>
                </div>
              }
            </div>
            <dl class="kv small">
              <dt>Strategy</dt>
              <dd>{{ h.strategyLifecycleStage ?? '—' }} / {{ h.strategyStatus ?? '—' }}</dd>
              @if (h.statusReason) {
                <dt>Status reason</dt>
                <dd>{{ h.statusReason }}</dd>
              }
              <dt>Confirmation</dt>
              <dd>#{{ h.confirmationId }} · holdout evaluation #{{ h.holdoutEvaluationId }}</dd>
              <dt>Registration</dt>
              <dd>
                #{{ h.registrationId }} <code>{{ h.registrationDesignHash }}</code>
              </dd>
              <dt>Question / findings</dt>
              <dd>
                @if (h.questionId) {
                  <a [routerLink]="['../questions', h.questionId]">question #{{ h.questionId }}</a>
                }
                @for (f of h.findingIds; track f) {
                  · <a [routerLink]="['../findings', f]">finding #{{ f }}</a>
                }
              </dd>
              <dt>Created by</dt>
              <dd>
                <a [routerLink]="['../agents', h.agentRunId]"
                  >{{ h.agentRole }} run #{{ h.agentRunId }}</a
                >
              </dd>
              <dt>Model</dt>
              <dd>
                @if (h.releaseId) {
                  release #{{ h.releaseId }},
                }
                @if (h.bindingId) {
                  binding #{{ h.bindingId }}
                }
                {{ h.bindingAlias ? '(' + h.bindingAlias + ')' : 'none' }}
              </dd>
              <dt>Script hash</dt>
              <dd>
                <code>{{ h.scriptHash }}</code>
              </dd>
              <dt>Timeline</dt>
              <dd>
                created {{ h.createdAtUtc | date: 'd MMM y' : 'UTC' }}
                @if (h.firstPaperAtUtc) {
                  · paper {{ h.firstPaperAtUtc | date: 'd MMM y' : 'UTC' }}
                }
                @if (h.firstLiveAtUtc) {
                  · live {{ h.firstLiveAtUtc | date: 'd MMM y' : 'UTC' }}
                }
                @if (h.haltRequestedAtUtc) {
                  · halt requested {{ h.haltRequestedAtUtc | date: 'd MMM y' : 'UTC' }} (“{{
                    h.haltReason
                  }}”)
                }
                @if (h.retiredAtUtc) {
                  · retired {{ h.retiredAtUtc | date: 'd MMM y' : 'UTC' }}
                }
              </dd>
            </dl>
            <details>
              <summary>Registered prediction and progression</summary>
              <pre class="pre">{{ pretty(h.prediction) }}</pre>
              <pre class="pre">{{ pretty(h.progression) }}</pre>
            </details>
            <button
              type="button"
              class="link-btn small"
              [attr.aria-expanded]="openAcc() === h.id"
              (click)="toggleAccountability(h)"
              [attr.data-testid]="'ri-deploy-acc-toggle-' + h.id"
            >
              {{ openAcc() === h.id ? 'Hide' : 'Show' }} accountability records
            </button>
            @if (openAcc() === h.id) {
              @if (accountability().status === 'pending') {
                <app-ri-pending
                  detail="accountability records are not served by this engine yet."
                  [waitsOn]="waits"
                />
              } @else {
                <app-rs-panel-state
                  [state]="$any(accountability())"
                  emptyText="No accountability record yet (too few trades, or not live)."
                  (retry)="toggleAccountability(h, true)"
                />
              }
              @if (accountability().data?.data; as acc) {
                @if (acc.length) {
                  <div class="tbl-wrap">
                    <table class="tbl" [attr.data-testid]="'ri-deploy-acc-' + h.id">
                      <caption class="sr-only">
                        Accountability records of handoff
                        {{
                          h.id
                        }}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">At</th>
                          <th scope="col">Trades (paper / live)</th>
                          <th scope="col">Observed net R / trade</th>
                          <th scope="col">Predicted interval</th>
                          <th scope="col">Drawdown (observed / predicted)</th>
                          <th scope="col">Verdict</th>
                          <th scope="col">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (a of acc; track a.id) {
                          <tr>
                            <th scope="row">{{ a.atUtc | date: 'd MMM y, HH:mm' : 'UTC' }}</th>
                            <td>
                              {{ a.paperTrades }} / {{ a.liveTrades }}
                              <span class="muted small">(min {{ a.minTrades }})</span>
                            </td>
                            <td>{{ a.observedNetRPerTrade ?? '—' }}</td>
                            <td>[{{ a.predictionLow }}, {{ a.predictionHigh }}]</td>
                            <td>
                              {{ a.observedMaxDrawdownR }} R /
                              {{ a.predictionMaxDrawdownR ?? '—' }} R
                            </td>
                            <td [class]="'tone-' + verdictTone(a.verdict)">
                              {{ a.verdict }}
                              @if (a.reason) {
                                <div class="small">{{ a.reason }}</div>
                              }
                            </td>
                            <td>{{ a.action }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              }
            }
          </article>
        }
      }
      @if (!canOverride()) {
        <p class="muted small">
          Halting or retiring a research strategy needs <code>intel.mandate</code> (optional — the
          pipeline never waits for it).
        </p>
      }
    </section>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="pending()?.kind === 'resumeAll' ? 'primary' : 'danger'"
      [min]="reasonMin"
      [max]="reasonMax"
      [problems]="dialogProblems()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (typedWord(); as w) {
        <app-ri-typed-confirm [word]="w" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiDeployWaveCComponent implements OnInit {
  private readonly api = inject(RiDeployApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly waits = WAITS;
  readonly reasonMin = DEPLOY_REASON_MIN;
  readonly reasonMax = DEPLOY_REASON_MAX;
  readonly confirmationStatuses = CONFIRMATION_STATUSES;
  readonly handoffStatuses = HANDOFF_STATUSES;
  readonly verdictTone = verdictTone;
  readonly handoffTone = handoffTone;
  readonly confirmationTone = confirmationTone;
  readonly canOverride = computed(() => this.auth.hasPermission('intel.mandate'));

  readonly accountId = signal<number | null>(null);
  readonly status = signal<Read<ResearchDeploymentStatus>>(IDLE);
  readonly statusData = computed(() => this.status().data);
  readonly confStatus = signal('');
  readonly confirmations = signal<Read<PagedData<ResearchConfirmation>>>(IDLE);
  readonly openConf = signal<number | null>(null);
  readonly confDetail = signal<PanelState<ResearchConfirmation>>(IDLE);
  readonly handStatus = signal('');
  readonly handoffs = signal<Read<PagedData<ResearchHandoff>>>(IDLE);
  readonly openAcc = signal<number | null>(null);
  readonly accountability =
    signal<Read<PagedData<ResearchHandoff['accountability'][number]>>>(IDLE);

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly typedWord = computed(() => {
    const p = this.pending();
    if (!p) return null;
    return p.kind === 'halt'
      ? 'HALT'
      : p.kind === 'retire'
        ? 'RETIRE'
        : p.kind === 'haltAll'
          ? 'HALT ALL'
          : null;
  });
  readonly dialogProblems = computed(() => {
    const w = this.typedWord();
    return w && !typedMatches(this.typed(), w) ? [`Type ${w} to confirm.`] : [];
  });
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    if (p.kind === 'haltAll') return 'Halt all research deployment';
    if (p.kind === 'resumeAll') return 'Resume research deployment';
    return `${p.kind === 'halt' ? 'Halt' : 'Retire'} research strategy #${p.handoff.strategyId} (handoff #${p.handoff.id})`;
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    switch (p.kind) {
      case 'halt':
        return 'Risk refuses its new orders at once; it is paused and retired once flat. Optional — the pipeline never waits for it.';
      case 'retire':
        return 'Retired through the same halt path: Draft + Stopped once flat. Its programme is not demoted by a human retire.';
      case 'haltAll':
        return 'Every research-origin strategy is refused new orders and no new handoff is made until resumed. Research itself continues.';
      case 'resumeAll':
        return 'Research handoffs and research-origin strategies resume under the caps in effect.';
    }
  });
  readonly dialogConfirm = computed(() => {
    const p = this.pending();
    return !p
      ? 'Apply'
      : p.kind === 'resumeAll'
        ? 'Resume'
        : p.kind === 'retire'
          ? 'Retire'
          : 'Halt';
  });

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('deployment').subscribe(() => {
        if (!this.pending()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  loadAll(quiet = false): void {
    this.loadStatus(quiet);
    this.loadConfirmations(quiet);
    this.loadHandoffs(quiet);
  }

  pretty(v: unknown): string {
    return prettyJson(v);
  }

  counts(m: Record<string, number> | null | undefined): string {
    const e = Object.entries(m ?? {});
    return e.length ? e.map(([k, v]) => `${v} ${k}`).join(', ') : 'none';
  }

  private read<T>(
    target: ReturnType<typeof signal<Read<T>>>,
    call: Observable<ResponseData<T>>,
    quiet: boolean,
    fallback: string,
    isEmpty?: (d: T) => boolean,
  ): void {
    if (!quiet || !target().data) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState(r, fallback, isEmpty);
        if (quiet && s.status !== 'ready' && target().data) return;
        target.set(s);
      },
      error: (e: unknown) => {
        if (isRouteMissing(e)) return target.set({ status: 'pending', data: null, message: null });
        if (quiet && target().data) return;
        target.set(failureState<T>(e, fallback));
      },
    });
  }

  loadStatus(quiet = false): void {
    const id = Number(this.accountId());
    this.read(
      this.status,
      this.api.status(Number.isInteger(id) && id > 0 ? id : null),
      quiet,
      'The deployment status could not be read.',
    );
  }

  loadConfirmations(quiet = false): void {
    this.read(
      this.confirmations,
      this.api.confirmations({ status: this.confStatus() || null }),
      quiet,
      'Confirmations could not be read.',
      (d) => !d.data?.length,
    );
  }

  loadHandoffs(quiet = false): void {
    this.read(
      this.handoffs,
      this.api.handoffs({ status: this.handStatus() || null }),
      quiet,
      'Handoffs could not be read.',
      (d) => !d.data?.length,
    );
  }

  toggleConf(c: ResearchConfirmation, force = false): void {
    if (this.openConf() === c.id && !force) return this.openConf.set(null);
    this.openConf.set(c.id);
    this.confDetail.set(LOADING);
    this.api.confirmation(c.id).subscribe({
      next: (r) => this.confDetail.set(envelopeState(r, 'The confirmation could not be read.')),
      error: (e: unknown) =>
        this.confDetail.set(failureState(e, 'The confirmation could not be read.')),
    });
  }

  toggleAccountability(h: ResearchHandoff, force = false): void {
    if (this.openAcc() === h.id && !force) return this.openAcc.set(null);
    this.openAcc.set(h.id);
    this.read(
      this.accountability,
      this.api.accountability({ handoffId: h.id }),
      false,
      'Accountability records could not be read.',
      (d) => !d.data?.length,
    );
  }

  ask(p: Pending): void {
    this.dialogError.set(null);
    this.typed.set('');
    this.pending.set(p);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.pending();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    const call: Observable<ResponseData<unknown>> =
      p.kind === 'halt'
        ? this.api.haltHandoff(p.handoff.id, reason)
        : p.kind === 'retire'
          ? this.api.retireHandoff(p.handoff.id, reason)
          : p.kind === 'haltAll'
            ? this.api.haltDeployment(reason)
            : this.api.resumeDeployment(reason);
    call.subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.pending.set(null);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          const msg = r.message ?? 'The override was refused.';
          if (isVersionConflict(r.responseCode, msg)) {
            this.pending.set(null);
            this.notice.set({
              tone: 'warn',
              text: `It changed since this page loaded (${msg}). Reloaded — check and try again.`,
            });
            this.loadAll();
            return;
          }
          this.dialogError.set(msg);
          return;
        }
        this.pending.set(null);
        this.notice.set({ tone: 'ok', text: r.message ?? 'Applied.' });
        this.loadAll(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e, 'The override was refused.').message);
      },
    });
  }
}
