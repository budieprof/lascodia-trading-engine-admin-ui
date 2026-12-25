import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  output,
  signal,
  type WritableSignal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  shortSha,
  utcStamp,
  type RkFact,
  type RkState,
  type RkTimelineItem,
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
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import { RiPagerComponent } from '../../components/ri-kit/ri-pager.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { INTEL } from '../../model/ri-links';
import {
  hiddenOrMissing,
  hiddenText,
  isVersionConflict,
  typedMatches,
  type Tone,
} from '../../model/ri-logic';
import { riLabel, riOptions, riState } from '../../model/ri-states';
import { capText, readInt, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDeployApiService } from '../../services/ri-deploy-api.service';
import {
  CONFIRMATION_STATUSES,
  DEPLOY_REASON_MAX,
  DEPLOY_REASON_MIN,
  HANDOFF_STATUSES,
  type ResearchAccountability,
  type ResearchConfirmation,
  type ResearchDeploymentStatus,
  type ResearchHandoff,
  type ResearchHandoffCapStatus,
  type ResearchRiskCaps,
} from '../../types/ri-deploy.types';

type Read<T> = PanelState<T>;

type Pending =
  | { kind: 'halt'; handoff: ResearchHandoff }
  | { kind: 'retire'; handoff: ResearchHandoff }
  | { kind: 'haltAll' }
  | { kind: 'resumeAll' };

const PAGE = 20;
const ACC_PAGE = 50;

/** Legacy RI tones (kept for callers and specs); the page shows `riState('accountability' | 'handoff' | 'confirmation')`. */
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

/** Known keys of the engine's deployment documents, labelled (the rest follow in the engine's order). */
const PREDICTION_FIELDS = [
  { key: 'netRPerTrade', label: 'Net R per trade (interval)', unit: 'R' },
  { key: 'maxDrawdownR', label: 'Max drawdown', unit: 'R' },
  { key: 'minTrades', label: 'Minimum trades', unit: 'trades' },
];
const RULE_FIELDS = [{ key: 'criteria', label: 'Criteria', wide: true }];

/**
 * Wave C (engine feat/ri-c, `ResearchIntelligenceDeploymentController`): the deployment status with the research-origin
 * risk caps in effect (policy, and an account's when an id is given), the research strategies handed to the autonomous
 * pipeline with their FR-23 accountability (paged; a row opens its provenance, timeline, prediction and progression),
 * the holdout-protocol confirmations (paged; a row opens its preconditions, decision rule and result), and the OPTIONAL
 * overrides (`intel.mandate`): halt / retire one research strategy, halt / resume all research deployment — each with a
 * reason of 10–1000 characters and, except resume, a typed word. The pipeline never waits for any of them.
 * `?handoff=` / `?confirmation=` (the RI reference links) highlight that row and open it.
 */
@Component({
  selector: 'app-ri-deploy-wave-c',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }
      .tools label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .tools .input[type='number'] {
        width: 9ch;
      }
      .problem {
        color: var(--rk-tone-bad);
        font-size: 12px;
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
        white-space: normal;
      }
      .na {
        color: var(--text-tertiary);
      }
      .refs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .acts {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      tr.focus > * {
        background: color-mix(in srgb, var(--accent) 9%, transparent);
      }
      .linkbtn {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .block {
        margin-top: 12px;
      }
      .block h4 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .note {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .notice__g {
        font-size: 10px;
      }
    `,
  ],
  template: `
    @if (notice(); as n) {
      <p
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-deploy-notice"
      >
        <span class="notice__g" aria-hidden="true">{{
          n.tone === 'ok' ? '●' : n.tone === 'bad' ? '■' : '▲'
        }}</span>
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
    <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="loadAll()" />

    <rk-section
      title="Research deployment and risk caps"
      hint="The research-origin caps the risk check applies to every research strategy; an account's caps when one is named."
    >
      <div rkToolbar class="tools">
        <label>
          Trading account id
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            [ngModel]="accountId()"
            (ngModelChange)="accountId.set($event)"
            aria-describedby="ri-deploy-account-hint"
            data-testid="ri-deploy-account"
          />
        </label>
        <button
          type="button"
          class="btn btn-sm"
          (click)="applyAccount()"
          data-testid="ri-deploy-account-apply"
        >
          Show its caps
        </button>
        @if (accountProblem()) {
          <span class="problem" role="alert" id="ri-deploy-account-hint">{{
            accountProblem()
          }}</span>
        }
        @if (canOverride() && statusData(); as s) {
          @if (s.deploymentHalted) {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-deploy-resume-all"
              (click)="ask({ kind: 'resumeAll' })"
            >
              Resume research deployment…
            </button>
          } @else {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-deploy-halt-all"
              (click)="ask({ kind: 'haltAll' })"
            >
              Halt all research deployment…
            </button>
          }
        }
      </div>
      @if (status().status === 'loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton shape="facts" [count]="6" label="Loading the deployment status…" />
        </div>
      } @else {
        <rk-state
          [panel]="status()"
          [compact]="true"
          [title]="status().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          (retry)="loadStatus()"
        />
      }
      @if (statusData(); as s) {
        <div data-testid="ri-deploy-status">
          <rk-fact-grid [facts]="statusFacts()" [columns]="3" />
        </div>
        <div class="rk-table-wrap block" tabindex="0" role="region" aria-label="Risk caps table">
          <table class="rk-table" data-testid="ri-deploy-caps">
            <caption> Research-origin risk caps in effect </caption>
            <thead>
              <tr>
                <th scope="col">Layer</th>
                <th scope="col" class="num">Share of account risk (%)</th>
                <th scope="col" class="num">Initial lot cap (lots)</th>
                <th scope="col" class="num">For the first live days (days)</th>
                <th scope="col">Drawdown auto-pause</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Policy</th>
                <td class="num">{{ n(s.policyCaps.riskSharePct) }} %</td>
                <td class="num">{{ n(s.policyCaps.initialLotCap) }} lot</td>
                <td class="num">{{ n(s.policyCaps.initialLotCapDays) }}</td>
                <td><rk-chip [state]="onOff(s.policyCaps.drawdownAutoPause)" size="sm" /></td>
                <td
                  ><rk-chip kind="fact" key="source" [label]="sourceLabel(s.policyCaps)" size="sm"
                /></td>
              </tr>
              @if (s.accountCaps; as a) {
                <tr data-testid="ri-deploy-account-caps">
                  <th scope="row">
                    <app-ri-ref kind="Trading account" [id]="s.tradingAccountId" />
                    @if (s.tradingAccountId) {
                      <a class="sub" [routerLink]="['/trading-accounts', s.tradingAccountId]"
                        >Open the account</a
                      >
                    }
                  </th>
                  <td class="num">{{ n(a.riskSharePct) }} %</td>
                  <td class="num">{{ n(a.initialLotCap) }} lot</td>
                  <td class="num">{{ n(a.initialLotCapDays) }}</td>
                  <td><rk-chip [state]="onOff(a.drawdownAutoPause)" size="sm" /></td>
                  <td><rk-chip kind="fact" key="source" [label]="sourceLabel(a)" size="sm" /></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (s.activeHandoffs.length) {
          <div
            class="rk-table-wrap block"
            tabindex="0"
            role="region"
            aria-label="Active research strategies table"
          >
            <table class="rk-table" data-testid="ri-deploy-active">
              <caption> Active research strategies and their initial lot cap </caption>
              <thead>
                <tr>
                  <th scope="col">Handoff</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Live trading days</th>
                  <th scope="col">Initial lot cap</th>
                </tr>
              </thead>
              <tbody>
                @for (a of s.activeHandoffs; track a.handoffId) {
                  <tr>
                    <th scope="row">
                      @if (handoffRow(a.handoffId); as h) {
                        <button
                          type="button"
                          class="linkbtn"
                          [attr.aria-label]="'#' + a.handoffId + ' — open handoff ' + a.handoffId"
                          (click)="toggleAccountability(h, true)"
                        >
                          #{{ a.handoffId }}
                        </button>
                      } @else {
                        #{{ a.handoffId }}
                      }
                    </th>
                    <td><app-ri-ref kind="strategy" [id]="a.strategyId" /></td>
                    <td><rk-chip [state]="handoffState(a.status)" size="sm" /></td>
                    <td class="num">{{ n(a.liveTradingDays) }}</td>
                    <td>{{ lotCapText(a) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="note" role="status">No active research-origin strategy.</p>
        }
        @if (!canOverride()) {
          <p class="note">
            Halting or resuming all research deployment needs <code>intel.mandate</code> — optional;
            the pipeline never waits for it.
          </p>
        }
      }
    </rk-section>

    <rk-split-view
      [open]="!!openHand()"
      [title]="
        openHand()
          ? 'Handoff #' + openHand()!.id + ' → strategy #' + openHand()!.strategyId
          : 'Handoff'
      "
      [eyebrow]="openHand() ? 'Research strategy · ' + handoffLabel(openHand()!.status) : null"
      testId="ri-deploy-handoff-detail"
      (closed)="closeHandoff()"
    >
      <rk-section
        title="Research strategies"
        [count]="handTotal()"
        countNoun="handoffs"
        hint="Confirmed candidates created as Draft strategies (generation source ResearchIntelligence); the autonomous gate stack decides. Live and paper results are compared with the registered prediction (FR-23): a divergence retires the strategy and demotes its programme on its own."
        [flush]="handRows().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Status
            <select
              class="input"
              [ngModel]="handStatus()"
              (ngModelChange)="handStatus.set($event); handPage.set(1); loadHandoffs()"
              data-testid="ri-deploy-hand-status"
            >
              <option value="">All</option>
              @for (o of handoffOptions; track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
          </label>
          <a routerLink="/strategies" data-testid="ri-deployment-strategies-link"
            >All strategies →</a
          >
        </div>
        @if (handoffs().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="3" label="Loading the handoffs…" />
          </div>
        } @else {
          <rk-state
            [panel]="handoffs()"
            [compact]="true"
            emptyText="No candidate has been handed off yet. The loop hands one off after a confirmation passes."
            (retry)="loadHandoffs()"
          />
        }
        @if (handRows().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Research strategies table"
          >
            <table class="rk-table" data-testid="ri-deploy-handoffs">
              <caption class="sr-only">
                Research-origin strategies; open one for its provenance, prediction and
                accountability
              </caption>
              <thead>
                <tr>
                  <th scope="col">Handoff</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Status</th>
                  <th scope="col">Pipeline stage / status</th>
                  <th scope="col">Model binding</th>
                  <th scope="col">Initial lot cap</th>
                  <th scope="col">First paper (UTC)</th>
                  <th scope="col">First live (UTC)</th>
                  <th scope="col">Updated (UTC)</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (h of handRows(); track h.id) {
                  <tr
                    [class.focus]="focusHand() === h.id"
                    [attr.aria-current]="focusHand() === h.id ? 'true' : null"
                    [attr.data-testid]="'ri-deploy-handoff-' + h.id"
                    [attr.aria-label]="'Handoff ' + h.id"
                  >
                    <th scope="row">#{{ h.id }}</th>
                    <td><app-ri-ref kind="strategy" [id]="h.strategyId" /></td>
                    <td>
                      <rk-chip [state]="handoffState(h.status)" size="sm" />
                      @if (h.statusReason) {
                        <span class="sub">{{ h.statusReason }}</span>
                      }
                    </td>
                    <td>
                      {{ h.strategyLifecycleStage ?? 'not sent' }} /
                      {{ h.strategyStatus ?? 'not sent' }}
                    </td>
                    <td>
                      @if (h.bindingId) {
                        <a
                          [routerLink]="['/research-studio/bindings']"
                          [queryParams]="{ binding: h.bindingId }"
                          >{{ h.bindingAlias || 'binding #' + h.bindingId }}</a
                        >
                      } @else {
                        {{ h.bindingAlias || 'none' }}
                      }
                    </td>
                    <td>{{ lotCapOf(h.id) }}</td>
                    <td class="nowrap">{{
                      h.firstPaperAtUtc ? stamp(h.firstPaperAtUtc) : 'not yet'
                    }}</td>
                    <td class="nowrap">{{
                      h.firstLiveAtUtc ? stamp(h.firstLiveAtUtc) : 'not yet'
                    }}</td>
                    <td class="nowrap">{{ stamp(h.updatedAtUtc) }}</td>
                    <td>
                      <span class="acts">
                        <button
                          type="button"
                          class="btn btn-sm"
                          [attr.aria-expanded]="openHand()?.id === h.id"
                          (click)="toggleAccountability(h)"
                          [attr.data-testid]="'ri-deploy-acc-toggle-' + h.id"
                        >
                          Details and accountability
                        </button>
                        @if (canOverride() && h.status !== 'Retired') {
                          @if (h.status !== 'Halted') {
                            <button
                              type="button"
                              class="btn btn-sm"
                              [attr.data-testid]="'ri-deploy-halt-' + h.id"
                              (click)="ask({ kind: 'halt', handoff: h })"
                            >
                              Halt…
                            </button>
                          }
                          <button
                            type="button"
                            class="btn btn-sm"
                            [attr.data-testid]="'ri-deploy-retire-' + h.id"
                            (click)="ask({ kind: 'retire', handoff: h })"
                          >
                            Retire…
                          </button>
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="handPage()"
            [size]="pageSize"
            [shown]="handRows().length"
            [total]="handTotal()"
            label="Handoff pages"
            testId="ri-deploy-handoffs-pager"
            (go)="handPage.set($event); loadHandoffs()"
          />
        }
        @if (!canOverride()) {
          <p class="note">
            Halting or retiring a research strategy needs <code>intel.mandate</code> (optional — the
            pipeline never waits for it).
          </p>
        }
      </rk-section>

      <div rkDetail>
        @if (openHand(); as h) {
          <p class="refs" data-testid="ri-deploy-handoff-refs">
            <app-ri-ref kind="confirmation" [id]="h.confirmationId" />
            <app-ri-ref kind="registration" [id]="h.registrationId" />
            @if (h.bindingId) {
              <a
                class="sub"
                [routerLink]="['/research-studio/bindings']"
                [queryParams]="{ binding: h.bindingId }"
                >Binding #{{ h.bindingId }} in Studio bindings</a
              >
            }
          </p>
          <rk-fact-grid [facts]="handoffFacts(h)" [columns]="2" />
          <div class="block">
            <h4>Timeline</h4>
            <rk-timeline [items]="handoffTimeline(h)" />
          </div>
          <div class="block">
            <h4>Registered prediction</h4>
            <app-ri-doc-facts
              [doc]="h.prediction"
              [fields]="predictionFields"
              [columns]="2"
              emptyText="No prediction recorded."
            />
          </div>
          <div class="block">
            <h4>Progression</h4>
            <app-ri-doc-facts
              [doc]="h.progression"
              [columns]="2"
              emptyText="No progression recorded yet."
            />
          </div>
          <div class="block">
            <h4>Prediction vs observed (FR-23)</h4>
            @if (accountability().status === 'loading') {
              <rk-skeleton shape="table" [count]="2" label="Loading the accountability records…" />
            } @else {
              <rk-state
                [panel]="accountability()"
                [compact]="true"
                emptyText="No accountability record yet (too few trades, or not live)."
                (retry)="toggleAccountability(h, true)"
              />
            }
            @if (accRows().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Accountability records table"
              >
                <table class="rk-table" [attr.data-testid]="'ri-deploy-acc-' + h.id">
                  <caption class="sr-only"> Accountability records of handoff {{ h.id }} </caption>
                  <thead>
                    <tr>
                      <th scope="col">At (UTC)</th>
                      <th scope="col" class="num">Paper trades</th>
                      <th scope="col" class="num">Live trades</th>
                      <th scope="col" class="num">Net R per trade</th>
                      <th scope="col">Predicted interval (R)</th>
                      <th scope="col" class="num">Max drawdown observed / predicted (R)</th>
                      <th scope="col">Verdict</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of accRows(); track a.id) {
                      <tr>
                        <th scope="row" class="nowrap">{{ stamp(a.atUtc) }}</th>
                        <td class="num">
                          {{ n(a.paperTrades) }}
                          <span class="sub">min {{ n(a.minTrades) }}</span>
                        </td>
                        <td class="num">{{ n(a.liveTrades) }}</td>
                        <td class="num">{{
                          a.observedNetRPerTrade === null
                            ? 'not enough trades'
                            : n(a.observedNetRPerTrade) + ' R'
                        }}</td>
                        <td class="nowrap"
                          >{{ n(a.predictionLow) }} to {{ n(a.predictionHigh) }} R</td
                        >
                        <td class="num">
                          {{ n(a.observedMaxDrawdownR) }} /
                          {{
                            a.predictionMaxDrawdownR === null
                              ? 'not predicted'
                              : n(a.predictionMaxDrawdownR)
                          }}
                        </td>
                        <td>
                          <rk-chip [state]="verdictState(a.verdict)" size="sm" />
                          @if (a.reason) {
                            <span class="sub">{{ a.reason }}</span>
                          }
                        </td>
                        <td><rk-chip [state]="actionState(a.action)" size="sm" /></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (accCap(); as c) {
                <p class="note">{{ c }}</p>
              }
            }
          </div>
        }
      </div>
    </rk-split-view>

    <rk-split-view
      [open]="openConf() !== null"
      [title]="'Confirmation #' + (openConf() ?? '')"
      eyebrow="Holdout protocol"
      testId="ri-deploy-conf-drawer"
      (closed)="openConf.set(null)"
    >
      <rk-section
        title="Holdout confirmations"
        [count]="confTotal()"
        countNoun="confirmations"
        hint="Pre-registered, frozen candidates evaluated exactly once on an Untouched window and disposed by the pre-registered rule. No retry, no threshold change."
        [flush]="confRows().length > 0"
      >
        <div rkToolbar class="tools">
          <label>
            Status
            <select
              class="input"
              [ngModel]="confStatus()"
              (ngModelChange)="confStatus.set($event); confPage.set(1); loadConfirmations()"
              data-testid="ri-deploy-conf-status"
            >
              <option value="">All</option>
              @for (o of confirmationOptions; track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
              }
            </select>
          </label>
        </div>
        @if (confirmations().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="3" label="Loading the confirmations…" />
          </div>
        } @else {
          <rk-state
            [panel]="confirmations()"
            [compact]="true"
            emptyText="No confirmation has run yet. The loop runs one when a candidate passes development."
            (retry)="loadConfirmations()"
          />
        }
        @if (confRows().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Holdout confirmations table"
          >
            <table class="rk-table" data-testid="ri-deploy-confirmations">
              <caption class="sr-only">
                Holdout-protocol confirmations; open one for its preconditions, rule and result
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Candidate</th>
                  <th scope="col">Market</th>
                  <th scope="col">Window (UTC)</th>
                  <th scope="col" class="num">Deflated significance</th>
                  <th scope="col">Status</th>
                  <th scope="col">Reserved (UTC)</th>
                  <th scope="col">Disposed (UTC)</th>
                  <th scope="col">Provenance</th>
                </tr>
              </thead>
              <tbody>
                @for (c of confRows(); track c.id) {
                  <tr
                    [class.focus]="focusConf() === c.id"
                    [attr.aria-current]="focusConf() === c.id ? 'true' : null"
                    [attr.data-testid]="'ri-deploy-conf-' + c.id"
                  >
                    <th scope="row">
                      <button
                        type="button"
                        class="linkbtn"
                        [attr.aria-expanded]="openConf() === c.id"
                        [attr.aria-label]="'#' + c.id + ' — open confirmation ' + c.id"
                        (click)="toggleConf(c.id)"
                      >
                        #{{ c.id }}
                      </button>
                    </th>
                    <td>
                      <code>{{ c.candidateKey }}</code>
                      <span class="sub">{{ c.familyKey }}</span>
                    </td>
                    <td class="nowrap">{{ c.symbol }} {{ c.timeframe }}</td>
                    <td class="nowrap">{{ day(c.windowFromUtc) }} – {{ day(c.windowToUtc) }}</td>
                    <td class="num">
                      {{ n(c.deflatedSignificance) }}
                      <span class="sub">{{ n(c.familyTrialCount) }} family trials</span>
                    </td>
                    <td>
                      <rk-chip [state]="confirmationState(c.status)" size="sm" />
                      @if (c.dispositionReason) {
                        <span class="sub">{{ c.dispositionReason }}</span>
                      }
                    </td>
                    <td class="nowrap">{{ stamp(c.reservedAtUtc) }}</td>
                    <td class="nowrap">{{
                      c.disposedAtUtc ? stamp(c.disposedAtUtc) : 'not disposed yet'
                    }}</td>
                    <td>
                      <span class="refs">
                        <app-ri-ref
                          kind="registration"
                          [id]="c.registrationId"
                          [title]="short(c.registrationDesignHash)"
                        />
                        <a
                          [routerLink]="['/research-studio', c.researchStudyId]"
                          [queryParams]="c.finalRunId ? { run: c.finalRunId } : null"
                          >study #{{ c.researchStudyId }}</a
                        >
                        <app-ri-ref kind="run" [id]="c.agentRunId" [title]="c.agentRole" />
                        <app-ri-ref kind="mandate" [id]="c.mandateId" />
                        @if (c.programmeId) {
                          <app-ri-ref kind="programme" [id]="c.programmeId" />
                        }
                        @if (c.questionId) {
                          <app-ri-ref kind="question" [id]="c.questionId" />
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="confPage()"
            [size]="pageSize"
            [shown]="confRows().length"
            [total]="confTotal()"
            label="Confirmation pages"
            testId="ri-deploy-confirmations-pager"
            (go)="confPage.set($event); loadConfirmations()"
          />
        }
      </rk-section>

      <div rkDetail data-testid="ri-deploy-conf-detail">
        @if (confDetail().status === 'loading') {
          <rk-skeleton shape="facts" [count]="6" label="Loading the confirmation…" />
        } @else {
          <rk-state
            [panel]="confDetail()"
            [compact]="true"
            [title]="
              confDetail().status === 'notFound' ? 'Hidden from you or does not exist' : null
            "
            (retry)="openConf() !== null && toggleConf(openConf()!, true)"
          />
        }
        @if (confDetail().data; as d) {
          <p class="refs">
            <app-ri-ref kind="registration" [id]="d.registrationId" />
            @if (d.finalRunId) {
              <a
                [routerLink]="['/research-studio', d.researchStudyId]"
                [queryParams]="{ run: d.finalRunId }"
                >Final run #{{ d.finalRunId }} in study #{{ d.researchStudyId }}</a
              >
            }
            @if (d.programmeId) {
              <app-ri-ref kind="programme" [id]="d.programmeId" />
            }
            @if (d.questionId) {
              <app-ri-ref kind="question" [id]="d.questionId" />
            }
          </p>
          <rk-fact-grid [facts]="confirmationFacts(d)" [columns]="2" />
          <div class="block">
            <h4>Preconditions (checked by code)</h4>
            <app-ri-doc-facts
              [doc]="d.preconditions"
              [columns]="2"
              emptyText="No preconditions recorded."
            />
          </div>
          <div class="block">
            <h4>Decision rule (pre-registered)</h4>
            <app-ri-doc-facts
              [doc]="d.decisionRule"
              [fields]="ruleFields"
              [columns]="1"
              emptyText="No decision rule recorded."
            />
          </div>
          <div class="block">
            <h4>Result</h4>
            <app-ri-doc-facts [doc]="d.result" [columns]="2" emptyText="Not disposed yet." />
          </div>
        }
      </div>
    </rk-split-view>

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="pending()?.kind === 'resumeAll' ? 'primary' : 'danger'"
      [min]="reasonMin"
      [max]="reasonMax"
      [problems]="dialogProblems()"
      [blocked]="typedBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (typedWord(); as w) {
        <app-typed-confirm [word]="w" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiDeployWaveCComponent implements OnInit {
  private readonly api = inject(RiDeployApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** The deployment status each time it is read (the page's header chip and KPI strip). */
  readonly statusRead = output<ResearchDeploymentStatus | null>();

  readonly reasonMin = DEPLOY_REASON_MIN;
  readonly reasonMax = DEPLOY_REASON_MAX;
  readonly pageSize = PAGE;
  readonly confirmationOptions = riOptions('confirmation', CONFIRMATION_STATUSES);
  readonly handoffOptions = riOptions('handoff', HANDOFF_STATUSES);
  readonly predictionFields = PREDICTION_FIELDS;
  readonly ruleFields = RULE_FIELDS;
  readonly canOverride = computed(() => this.auth.hasPermission('intel.mandate'));

  readonly accountId = signal<number | null>(null);
  readonly accountProblem = signal<string | null>(null);
  readonly status = signal<Read<ResearchDeploymentStatus>>(IDLE);
  readonly statusData = computed(() => this.status().data);

  readonly confStatus = signal('');
  readonly confPage = signal(1);
  readonly confirmations = signal<Read<PagedData<ResearchConfirmation>>>(IDLE);
  readonly confRows = computed(() => this.confirmations().data?.data ?? []);
  readonly confTotal = computed(() => this.confirmations().data?.pager?.totalItemCount ?? null);
  readonly openConf = signal<number | null>(null);
  readonly confDetail = signal<PanelState<ResearchConfirmation>>(IDLE);

  readonly handStatus = signal('');
  readonly handPage = signal(1);
  readonly handoffs = signal<Read<PagedData<ResearchHandoff>>>(IDLE);
  readonly handRows = computed(() => this.handoffs().data?.data ?? []);
  readonly handTotal = computed(() => this.handoffs().data?.pager?.totalItemCount ?? null);
  readonly openHand = signal<ResearchHandoff | null>(null);
  readonly accountability = signal<Read<PagedData<ResearchAccountability>>>(IDLE);
  readonly accRows = computed(() => this.accountability().data?.data ?? []);
  readonly accCap = computed(() => {
    const total = this.accountability().data?.pager?.totalItemCount ?? null;
    const shown = this.accRows().length;
    if (total !== null && total > shown)
      return `${shown} of ${total} records shown — the latest ${ACC_PAGE}.`;
    return capText(shown, ACC_PAGE, 'records');
  });

  /** `?handoff=` / `?confirmation=` from an RI reference link. */
  readonly focusHand = signal<number | null>(null);
  readonly focusConf = signal<number | null>(null);

  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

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
  /** The confirm stays disabled until the word is typed — without an error on opening. */
  readonly typedBlocked = computed(() => {
    const w = this.typedWord();
    return !!w && !typedMatches(this.typed(), w);
  });
  /** A problem only once something WRONG has been typed. */
  readonly dialogProblems = computed(() => {
    const w = this.typedWord();
    return w && this.typed().trim() !== '' && !typedMatches(this.typed(), w)
      ? [`Type ${w} to confirm.`]
      : [];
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
        return 'Risk refuses its new orders at once; it is paused and retired once flat. Its open trades are not closed by this. Optional — the pipeline never waits for it.';
      case 'retire':
        return 'Retired through the same halt path: Draft + Stopped once flat. Its programme is not demoted by a human retire. Cannot be undone from here.';
      case 'haltAll':
        return 'Every research-origin strategy is refused new orders and no new handoff is made until resumed. Research itself continues; nothing else changes. Resume undoes it.';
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

  readonly statusFacts = computed<RkFact[]>(() => {
    const s = this.statusData();
    if (!s) return [];
    return [
      {
        label: 'Research deployment',
        value: s.deploymentHalted ? 'Halted' : 'Running',
        state: s.deploymentHalted
          ? {
              tone: 'bad',
              label: `Halted by ${s.deploymentHaltedBy ?? 'unknown'}${s.deploymentHaltedAtUtc ? ` · ${utcStamp(s.deploymentHaltedAtUtc)}` : ''}`,
            }
          : { tone: 'ok', label: 'Running' },
        testId: 'ri-deploy-halted',
      },
      ...(s.deploymentHalted
        ? [
            {
              label: 'Halt reason',
              value: s.deploymentHaltedReason ? `“${s.deploymentHaltedReason}”` : null,
              empty: 'no reason recorded',
              wide: true,
            } as RkFact,
          ]
        : []),
      {
        label: 'Confirmation threshold',
        value: `deflated significance ≥ ${num(s.confirmationMinDeflatedSignificance)}`,
        hint: 'The pre-registered bar a candidate must clear on its Untouched window; deflated for every trial in its family.',
      },
      { label: 'Risk check step', value: s.riskStep, mono: true },
      { label: 'Confirmations', value: this.counts('confirmation', s.confirmations) },
      { label: 'Handoffs', value: this.counts('handoff', s.handoffs) },
      {
        label: 'Policy caps source',
        value: this.sourceLabel(s.policyCaps),
      },
      ...(s.tradingAccountId
        ? [
            {
              label: 'Account shown',
              value: `#${s.tradingAccountId}`,
              route: ['/trading-accounts', s.tradingAccountId],
            } as RkFact,
          ]
        : []),
    ];
  });

  ngOnInit(): void {
    const qp = this.route.queryParamMap.subscribe((m) => {
      const h = readInt({ v: m.get('handoff') ?? '' }, 'v');
      const c = readInt({ v: m.get('confirmation') ?? '' }, 'v');
      this.focusHand.set(h);
      this.focusConf.set(c);
      if (c !== null && this.openConf() !== c) this.toggleConf(c, true);
    });
    this.destroyRef.onDestroy(() => qp.unsubscribe());
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('deployment').subscribe(() => {
        if (!this.pending()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  loadAll(quiet = false): void {
    if (!quiet) this.refreshError.set(null);
    this.loadStatus(quiet);
    this.loadConfirmations(quiet);
    this.loadHandoffs(quiet);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  day(iso: string | null | undefined): string {
    return utcStamp(iso, false);
  }
  n(v: number | null | undefined, digits?: number): string {
    return num(v, digits);
  }
  short(sha: string | null | undefined): string {
    return shortSha(sha);
  }
  handoffState(s: string): RkState {
    return riState('handoff', s);
  }
  handoffLabel(s: string): string {
    return riLabel('handoff', s);
  }
  confirmationState(s: string): RkState {
    return riState('confirmation', s);
  }
  verdictState(v: string): RkState {
    return riState('accountability', v);
  }
  actionState(a: string): RkState {
    return riState('accountabilityAction', a);
  }
  onOff(on: boolean): RkState {
    return on ? { tone: 'ok', label: 'On' } : { tone: 'neutral', label: 'Off' };
  }
  sourceLabel(c: ResearchRiskCaps): string {
    return c.source === 'policy+config'
      ? 'Policy and configuration'
      : c.source === 'policy'
        ? 'Policy'
        : c.source;
  }
  lotCapText(a: ResearchHandoffCapStatus): string {
    return a.initialLotCapActive ? `${a.initialLotCapDaysLeft} day(s) left` : 'lifted';
  }
  /** The lot cap of a handoff from the status's active list (unknown when the strategy is not active). */
  lotCapOf(handoffId: number): string {
    const a = this.statusData()?.activeHandoffs.find((x) => x.handoffId === handoffId);
    return a ? this.lotCapText(a) : 'not active';
  }

  /** The listed handoff with this id (null when it is on another page or filtered out). */
  handoffRow(id: number): ResearchHandoff | null {
    return this.handRows().find((h) => h.id === id) ?? null;
  }

  /** "1 of 3 confirmed · 2 of 3 not confirmed" in readable words. */
  counts(kind: 'confirmation' | 'handoff', m: Record<string, number> | null | undefined): string {
    const e = Object.entries(m ?? {});
    const total = e.reduce((a, [, v]) => a + v, 0);
    return e.length
      ? e
          .map(([k, v]) => `${num(v)} of ${num(total)} ${riLabel(kind, k).toLowerCase()}`)
          .join(' · ')
      : 'none';
  }

  handoffFacts(h: ResearchHandoff): RkFact[] {
    return [
      {
        label: 'Strategy',
        value: `#${h.strategyId}`,
        route: ['/strategies', h.strategyId],
        aside: `${h.strategyLifecycleStage ?? '—'} / ${h.strategyStatus ?? '—'}`,
      },
      {
        label: 'Confirmation',
        value: `#${h.confirmationId}`,
        aside: `holdout evaluation #${h.holdoutEvaluationId}`,
      },
      {
        label: 'Registration',
        value: `#${h.registrationId}`,
        aside: shortSha(h.registrationDesignHash),
        hint: `Design hash ${h.registrationDesignHash}`,
      },
      {
        label: 'Question',
        value: h.questionId ? `#${h.questionId}` : null,
        route: h.questionId ? [INTEL, 'questions', h.questionId] : undefined,
        empty: 'none',
      },
      {
        label: 'Findings',
        value: h.findingIds.length ? h.findingIds.map((f) => `#${f}`).join(', ') : null,
        route: h.findingIds.length === 1 ? [INTEL, 'findings', h.findingIds[0]] : undefined,
        empty: 'none',
      },
      {
        label: 'Programme',
        value: h.programmeId ? `#${h.programmeId}` : null,
        route: h.programmeId ? [INTEL, 'programmes', h.programmeId] : undefined,
        empty: 'none',
      },
      {
        label: 'Created by',
        value: `${h.agentRole} run #${h.agentRunId}`,
        route: [INTEL, 'agents', h.agentRunId],
      },
      {
        label: 'Model',
        value: h.bindingId ? `binding #${h.bindingId}` : null,
        aside: [
          h.bindingAlias ? `(${h.bindingAlias})` : '',
          h.releaseId ? `release #${h.releaseId}` : '',
        ]
          .filter(Boolean)
          .join(' '),
        empty: 'none',
      },
      {
        label: 'Initial backtest',
        value: h.initialBacktestRunId ? `#${h.initialBacktestRunId}` : null,
        route: h.initialBacktestRunId ? ['/backtests', h.initialBacktestRunId] : undefined,
        empty: 'none',
      },
      { label: 'Script hash', value: shortSha(h.scriptHash), mono: true, hint: h.scriptHash },
    ];
  }

  handoffTimeline(h: ResearchHandoff): RkTimelineItem[] {
    const out: RkTimelineItem[] = [
      {
        id: 'created',
        at: h.createdAtUtc,
        kind: 'Created',
        title: 'Handed to the strategy pipeline as a Draft',
        tone: 'info',
      },
    ];
    if (h.firstPaperAtUtc)
      out.push({
        id: 'paper',
        at: h.firstPaperAtUtc,
        kind: 'Paper',
        title: 'First paper trade',
        tone: 'info',
      });
    if (h.firstLiveAtUtc)
      out.push({
        id: 'live',
        at: h.firstLiveAtUtc,
        kind: 'Live',
        title: 'First live trade',
        tone: 'ok',
      });
    if (h.haltRequestedAtUtc)
      out.push({
        id: 'halt',
        at: h.haltRequestedAtUtc,
        kind: 'Halt requested',
        title: h.haltReason ? `“${h.haltReason}”` : 'No reason recorded',
        tone: 'bad',
      });
    if (h.retiredAtUtc)
      out.push({
        id: 'retired',
        at: h.retiredAtUtc,
        kind: 'Retired',
        title: 'Retired',
        tone: 'neutral',
      });
    out.push({
      id: 'updated',
      at: h.updatedAtUtc,
      kind: 'Updated',
      title: 'Last change to this handoff',
      tone: 'neutral',
    });
    return out;
  }

  confirmationFacts(d: ResearchConfirmation): RkFact[] {
    return [
      { label: 'Status', value: d.status, state: riState('confirmation', d.status) },
      { label: 'Disposition', value: d.dispositionReason, empty: 'not disposed yet', wide: true },
      { label: 'Candidate', value: d.candidateKey, mono: true },
      { label: 'Market', value: `${d.symbol} ${d.timeframe}`, aside: d.familyKey },
      {
        label: 'Window (UTC)',
        value: `${utcStamp(d.windowFromUtc, false)} – ${utcStamp(d.windowToUtc, false)}`,
      },
      {
        label: 'Deflated significance',
        value: num(d.deflatedSignificance),
        aside: `${num(d.familyTrialCount)} family trials`,
      },
      {
        label: 'Significance computation',
        value: d.significanceComputationId ? `#${d.significanceComputationId}` : null,
        empty: 'not recorded',
      },
      {
        label: 'Study',
        value: `#${d.researchStudyId}`,
        route: ['/research-studio', d.researchStudyId],
        aside: `revision ${d.researchStudyRevisionId}`,
      },
      { label: 'Final run', value: d.finalRunId ? `#${d.finalRunId}` : null, empty: 'none' },
      { label: 'Holdout evaluation', value: `#${d.holdoutEvaluationId}` },
      {
        label: 'Registration',
        value: `#${d.registrationId}`,
        aside: shortSha(d.registrationDesignHash),
        hint: d.registrationDesignHash,
      },
      {
        label: 'Run by',
        value: `${d.agentRole} run #${d.agentRunId}`,
        route: [INTEL, 'agents', d.agentRunId],
      },
      { label: 'Mandate', value: `#${d.mandateId}`, route: [INTEL, 'mandates', d.mandateId] },
      { label: 'Reserved', value: utcStamp(d.reservedAtUtc) },
      {
        label: 'Disposed',
        value: d.disposedAtUtc ? utcStamp(d.disposedAtUtc) : null,
        empty: 'not yet',
      },
    ];
  }

  applyAccount(): void {
    const raw = this.accountId();
    const id = Number(raw);
    if (
      raw !== null &&
      raw !== undefined &&
      String(raw) !== '' &&
      !(Number.isInteger(id) && id > 0)
    ) {
      this.accountProblem.set('An account id is a whole number above 0.');
      return;
    }
    this.accountProblem.set(null);
    this.loadStatus();
  }

  private read<T>(
    target: WritableSignal<Read<T>>,
    call: Observable<ResponseData<T>>,
    quiet: boolean,
    fallback: string,
    isEmpty?: (d: T) => boolean,
    after?: (s: Read<T>) => void,
  ): void {
    if (!quiet || !target().data) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState(r, fallback, isEmpty);
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
          this.refreshError.set(s.message ?? fallback);
          return;
        }
        target.set(s);
        this.readAt.set(new Date().toISOString());
        after?.(s);
      },
      error: (e: unknown) => {
        const s = failureState<T>(e, fallback);
        if (quiet && target().data) {
          this.refreshError.set(s.message ?? fallback);
          return;
        }
        target.set(s);
        after?.(s);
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
      undefined,
      (s) => this.statusRead.emit(s.data),
    );
  }

  loadConfirmations(quiet = false): void {
    this.read(
      this.confirmations,
      this.api.confirmations({ status: this.confStatus() || null, currentPage: this.confPage() }),
      quiet,
      'Confirmations could not be read.',
      (d) => !d.data?.length,
    );
  }

  loadHandoffs(quiet = false): void {
    this.read(
      this.handoffs,
      this.api.handoffs({ status: this.handStatus() || null, currentPage: this.handPage() }),
      quiet,
      'Handoffs could not be read.',
      (d) => !d.data?.length,
      (s) => {
        const h = this.focusHand();
        if (h !== null && !this.openHand()) {
          const row = s.data?.data?.find((x) => x.id === h);
          if (row) this.toggleAccountability(row, true);
        }
      },
    );
  }

  toggleConf(id: number, force = false): void {
    if (this.openConf() === id && !force) {
      this.openConf.set(null);
      return;
    }
    this.openConf.set(id);
    this.confDetail.set(LOADING);
    this.api.confirmation(id).subscribe({
      next: (r) =>
        this.confDetail.set(
          hiddenOrMissing(envelopeState(r, 'The confirmation could not be read.'), 'confirmation'),
        ),
      error: (e: unknown) =>
        this.confDetail.set(
          hiddenOrMissing(failureState(e, 'The confirmation could not be read.'), 'confirmation'),
        ),
    });
  }

  toggleAccountability(h: ResearchHandoff, force = false): void {
    if (this.openHand()?.id === h.id && !force) {
      this.closeHandoff();
      return;
    }
    this.openHand.set(h);
    this.read(
      this.accountability,
      this.api.accountability({ handoffId: h.id }),
      false,
      'Accountability records could not be read.',
      (d) => !d.data?.length,
    );
  }

  closeHandoff(): void {
    this.openHand.set(null);
    if (this.focusHand() !== null) writeQuery(this.router, this.route, { handoff: null });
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
    if (!p || this.typedBlocked()) return;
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
        if (!r.status && r.responseCode === '-14') {
          // I3 F-4: the handoff is hidden from this person now (or gone) — the same answer; the lists are re-read.
          this.dialogError.set(hiddenText('handoff'));
          this.loadAll(true);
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
