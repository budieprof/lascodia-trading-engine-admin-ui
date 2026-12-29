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
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { ROUTE_ACCESS, satisfies } from '@core/auth/route-access';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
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
} from '@features/research-studio/model/panel-state';
import { RiExposureApiService } from '@features/research-studio/intelligence/services/ri-api.service';

import {
  CAMPAIGN_LABEL_WARNING,
  EXPLORATORY_NOTICE,
  HISTORY_MONTHS,
  REGIME_LABELS_LIVE_FLAG,
  STARTING_POINT_LABELS,
  SWITCHES,
  allowanceView,
  capabilityOn,
  commissionBody,
  confirmationOn,
  commissionProblems,
  historyBudget,
  outcomeState,
  switchOffReason,
  type CommissionForm,
  type HistoryBudget,
} from '../../model/sd-logic';
import { SdActivityService } from '../../services/sd-activity.service';
import { SdApiService } from '../../services/sd-api.service';
import { SdContextService } from '../../services/sd-context.service';
import type {
  CampaignCommissionResult,
  CampaignSummary,
  CommissionableStartingPoint,
  ComputeAllowance,
  DiscoveryStartingPoint,
  DiscoverySwitch,
  UpdateDiscoverySettings,
} from '../../types/sd.types';

interface StartingPointSpec {
  key: DiscoveryStartingPoint;
  supplies: string;
  returns: string;
  needs: string;
}

/** Vision §3 "Four starting points in Research Studio" — what the user or agent supplies and what returns. */
const STARTING_POINTS: StartingPointSpec[] = [
  {
    key: 'Discover',
    supplies:
      'A market, trading horizon, allowed data and risk constraints — or a mandate with room to explore.',
    returns: 'Competing hypotheses, each naming the observation that would disprove it.',
    needs: 'Question, design record, mandate',
  },
  {
    key: 'Template',
    supplies: 'An idea such as a failed breakout, with fixed and editable sections.',
    returns:
      'Distinct implementations, their assumptions and a plain-language explanation of the differences.',
    needs: 'Question, design record, mandate, a template in the space',
  },
  {
    key: 'Improve',
    supplies: 'A saved version, the behaviour to preserve and the failure to address.',
    returns:
      'A parent and child comparison: which rule changed the first trade, and whether the gain survives equal exposure.',
    needs: 'Question, design record, mandate, the strategy to improve',
  },
  {
    key: 'PortfolioNeed',
    supplies:
      'A shortfall measured by Portfolio Intelligence, a capital limit and the alternative uses of that capital.',
    returns:
      'Add, replace, reduce, keep or defer — with the evidence returned to the originating question.',
    needs: 'Commissioned by Portfolio Intelligence from a measured shortfall — not from here',
  },
];

const SELECT_EXAMPLE = JSON.stringify(
  {
    schema: 'sd-select/1',
    constraints: [
      { key: 'minTrades', op: '>=', value: 100 },
      { key: 'maxDrawdownPct', op: '<=', value: 15 },
      { key: 'costMarginPass', op: '==', value: true },
      { key: 'screeningGatesPass', op: '==', value: true },
      { key: 'walkForwardWindows', op: '>=', value: 3 },
    ],
    objectives: [
      'netReturnAfterCosts:max',
      'drawdown:min',
      'turnover:min',
      'stability:max',
      'simplicity:max',
      'portfolioContribution:max',
    ],
    shortlist: { method: 'pareto', maxEntries: 8 },
    finalist: {
      order: ['portfolioContribution', 'netReturnAfterCosts', 'simplicity'],
      tieBreak: 'attemptKey',
    },
  },
  null,
  2,
);

/**
 * An sd-space/1 skeleton with every member the engine's parser requires. The fixed values are the parser's only accepted
 * ones (`folds.scheme`, `seedSchedule`); every number is left null for the person to choose — the preflight names them.
 */
function spaceSkeleton(sp: CommissionableStartingPoint): string {
  return JSON.stringify(
    {
      schema: 'sd-space/1',
      symbol: '',
      chartTimeframe: 'H1',
      extraTimeframes: [],
      side: 'Both',
      ...(sp === 'Template' ? { template: '' } : {}),
      locks: [],
      allowed: {},
      methods: [
        'BaselineSimpleRule',
        'BaselineMatchedRandom',
        'RandomStructure',
        'Evolutionary',
        'Crossover',
      ],
      caps: {
        maxAttempts: null,
        maxPerFamily: null,
        maxFamilies: null,
        maxChallenges: null,
        maxFinalists: null,
        maxComputeSeconds: null,
        maxElapsedHours: null,
        controlShare: null,
        unrelatedShare: null,
      },
      folds: { scheme: 'time-ordered', count: null, embargoPct: null },
      seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
    },
    null,
    2,
  );
}

/**
 * Start (`/research-studio/discover`, plan §5.19): the module state first — OFF is the primary state, because every
 * switch ships off —, the four starting points with what each needs and returns, commissioning a campaign (sd.campaign;
 * an ambiguous request stops before it is sent, an unauthorised or refused one stops with the engine's reason), the
 * organisation's compute allowance, the history budget per instrument (unspent history and spend rate, from the RI
 * freshness ledger) and the switches (sd.admin edits them).
 */
@Component({
  selector: 'app-sd-start',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    <rk-page-shell
      eyebrow="Strategy discovery · your organisation"
      title="Start a discovery"
      [kpis]="kpis()"
      kpiLabel="Discovery at a glance"
      [asOf]="ctx.readAt()"
      source="strategy-discovery/settings · allowance"
      [rail]="true"
      railLabel="What this means"
      testId="sd-start"
    >
      <ng-container rkStatus>
        <span data-testid="sd-module-state"><rk-chip [state]="moduleChip()" /></span>
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="reload()" />
      </ng-container>
      <p rkLede class="lede">
        Choose where a campaign starts. Inside a mandate the runner moves through Commission →
        Develop → Challenge → Select → Confirm once → Return or hand off → Observe with
        <strong>no human click</strong>; you can always stop future work.
      </p>

      <!-- The primary state: off (everything ships off), or the switches could not be read. -->
      @if (ctx.settingsState().status === 'loading') {
        <rk-skeleton shape="facts" [count]="6" label="Reading the switches…" />
      } @else if (ctx.module().kind === 'off') {
        <rk-section title="Strategy discovery is switched off" tone="warn" testId="sd-module-off">
          <p class="m0">{{ offReason() }}</p>
          <p class="side">
            Turning it on is the organisation administrator's decision (<code>sd.admin</code>). Even
            then,
            <strong>confirmation stays refused while exposure capture is off</strong>, so no unspent
            history is spent unledgered.
          </p>
          <p class="side"><a href="#sd-switches">See every switch</a></p>
        </rk-section>
      } @else if (ctx.module().kind === 'unknown') {
        <rk-state [panel]="ctx.settingsState()" (retry)="ctx.load()" />
      }

      <rk-section
        title="Four starting points"
        hint="Each needs a research question, its frozen design record (ri-design/1) and a mandate; the engine re-checks everything."
        testId="sd-starts"
      >
        <div class="cards">
          @for (sp of startingPoints; track sp.key) {
            <div
              class="card"
              [class.sel]="form()?.startingPoint === sp.key"
              [attr.data-testid]="'sd-start-' + sp.key"
            >
              <h4>{{ label(sp.key) }}</h4>
              <p class="lbl">You supply</p>
              <p class="m0">{{ sp.supplies }}</p>
              <p class="lbl">It returns</p>
              <p class="m0">{{ sp.returns }}</p>
              <p class="cell-sub">Needs: {{ sp.needs }}</p>
              @if (sp.key === 'PortfolioNeed') {
                <p class="cell-sub" data-testid="sd-start-pi-note">
                  Portfolio Intelligence commissions this one when it measures a shortfall; the
                  engine refuses it from this form.
                  @if (!capOn('portfolioCommissioningEnabled')) {
                    Portfolio commissioning is switched off, so it cannot start one now.
                  }
                </p>
                <div class="toolbar">
                  <a
                    class="btn btn-sm"
                    routerLink="/portfolio-intelligence/observations"
                    data-testid="sd-start-open-PortfolioNeed"
                    >Portfolio Intelligence observations</a
                  >
                  <a class="btn btn-sm" routerLink="/portfolio-intelligence/commissions"
                    >Its commissions</a
                  >
                </div>
              } @else {
                <div class="toolbar">
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="!commissionAllowed()"
                    [attr.data-testid]="'sd-start-open-' + sp.key"
                    (click)="openForm(sp.key)"
                  >
                    Commission a campaign
                  </button>
                </div>
              }
            </div>
          }
        </div>
        @if (labelsWarning(); as w) {
          <div class="notice notice--warn" role="note" data-testid="sd-label-warning">
            <span
              ><strong>Before you start a campaign.</strong> {{ w.labels }} {{ w.question }}</span
            >
          </div>
        }
        @if (commissionBlock(); as why) {
          <p class="side" data-testid="sd-commission-blocked">{{ why }}</p>
        }
        @if (canSendPrepared) {
          <p class="side">
            Were you given a prepared file?
            <a
              routerLink="/research-studio/discover/prepared-request"
              data-testid="sd-prepared-link"
              >Open the page for prepared requests</a
            >.
          </p>
        }
      </rk-section>

      @if (form(); as f) {
        <rk-section [title]="'Commission: ' + label(f.startingPoint)" testId="sd-commission">
          <div class="form">
            <label
              >Research question id<input
                class="input"
                inputmode="numeric"
                [(ngModel)]="f.questionId"
                (ngModelChange)="touch()"
                data-testid="sd-c-question"
            /></label>
            <label
              >Design record id (ri-design/1)<input
                class="input"
                inputmode="numeric"
                [(ngModel)]="f.designRecordId"
                (ngModelChange)="touch()"
                data-testid="sd-c-design"
            /></label>
            <label
              >Mandate id<input
                class="input"
                inputmode="numeric"
                [(ngModel)]="f.mandateId"
                (ngModelChange)="touch()"
                data-testid="sd-c-mandate"
            /></label>
            @if (f.startingPoint === 'Improve') {
              <label
                >Strategy to improve (id)<input
                  class="input"
                  inputmode="numeric"
                  [(ngModel)]="f.parentStrategyId"
                  (ngModelChange)="touch()"
                  data-testid="sd-c-parent"
              /></label>
            }
            <label class="wide"
              >Allowed design space (sd-space/1 — frozen and hashed at commission; a space may
              tighten the catalogue ceilings, never loosen them; fill in every null)
              <textarea
                class="input"
                [(ngModel)]="f.designSpaceJson"
                (ngModelChange)="touch()"
                data-testid="sd-c-space"
              ></textarea>
            </label>
            <label class="wide"
              >Registered selection rule (sd-select/1 — prefilled with the plan's worked example;
              frozen before the first attempt, changing it later means a fork)
              <textarea
                class="input"
                [(ngModel)]="f.selectionRuleJson"
                (ngModelChange)="touch()"
                data-testid="sd-c-select"
              ></textarea>
            </label>
          </div>
          @if (touched() && problems().length) {
            <ul class="problems" data-testid="sd-c-problems" aria-live="polite">
              @for (p of problems(); track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
          <div class="toolbar" style="margin-top: 8px">
            <rk-confirm-action
              label="Commission"
              title="Commission this campaign?"
              summary="The engine validates the question, design record, mandate, space and selection rule, and either starts the campaign or stops it with its reason."
              [changes]="[
                'A campaign is recorded with its space and selection rule frozen and hashed.',
                'Inside the mandate the runner then moves through every stage with no further click; each attempt is a counted trial charged to the mandate.',
              ]"
              [unchanged]="[
                'No strategy, account or live score changes. Admission is the existing Phase 0 path.',
              ]"
              undo="It can be paused or cancelled at any time; attempts already made stay counted."
              variant="primary"
              [disabled]="problems().length > 0"
              [busy]="sending()"
              busyLabel="Commissioning…"
              testId="sd-c-submit"
              [confirmDisabled]="!!labelsWarning() && !labelsAccepted()"
              (confirmed)="commission()"
              (dismissed)="labelsAccepted.set(false)"
            >
              @if (confirmation() === false) {
                <div class="notice notice--warn" data-testid="sd-c-confirmation-off">
                  <span>{{ exploratory.before }}</span>
                </div>
              }
              @if (labelsWarning(); as w) {
                <div class="notice notice--warn" data-testid="sd-c-label-warning">
                  <span>{{ w.labels }} {{ w.question }}</span>
                </div>
                <label class="small" style="display: block; margin: 8px 0 12px">
                  <input
                    type="checkbox"
                    [ngModel]="labelsAccepted()"
                    (ngModelChange)="labelsAccepted.set($event)"
                    data-testid="sd-c-label-accept"
                  />
                  {{ w.accept }}
                </label>
              }
            </rk-confirm-action>
            <button type="button" class="btn btn-sm" (click)="form.set(null)">Close</button>
          </div>
          @if (result(); as r) {
            @if (r.created && r.campaignId) {
              <p class="notice notice--ok" role="status" data-testid="sd-c-created">
                <span
                  >Campaign #{{ r.campaignId }} commissioned.
                  <a [routerLink]="['/research-studio/campaigns', r.campaignId]">Open its brief</a
                  >.</span
                >
              </p>
              @if (r.confirmationWindow?.exploratory) {
                <p class="notice notice--warn" role="status" data-testid="sd-c-exploratory">
                  <span
                    >{{ confirmation() === false ? exploratory.afterOff : exploratory.after }} Why:
                    {{ r.confirmationWindow?.reason }}.</span
                  >
                </p>
              }
              @if (r.warning) {
                <p class="notice notice--warn" role="status" data-testid="sd-c-warning">
                  <span>{{ r.warning }}</span>
                </p>
              }
            } @else {
              <div class="notice notice--warn" role="alert" data-testid="sd-c-refused">
                <span
                  ><strong
                    >Stopped{{
                      r.immediateOutcome ? ': ' + outcomeLabel(r.immediateOutcome) : ''
                    }}.</strong
                  >
                  {{ r.refusal ?? 'The engine sent no reason.' }}
                  @if (r.campaignId) {
                    <a [routerLink]="['/research-studio/campaigns', r.campaignId]"
                      >The stopped campaign #{{ r.campaignId }}</a
                    >
                  }
                </span>
              </div>
            }
          }
          @if (sendError(); as e) {
            <p class="notice notice--bad" role="alert" data-testid="sd-c-error">
              <span>{{ e }}</span>
            </p>
          }
        </rk-section>
      }

      <div class="pair">
        <rk-section
          title="Compute allowance"
          hint="A ceiling per organisation over the research budget's reservations (plan default 4 h a day, 40 h a month). House is included."
          testId="sd-allowance"
        >
          @if (allowance().data; as a) {
            @let v = view(a);
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Compute allowance">
              <table class="rk-table">
                <caption class="sr-only"> Compute allowance </caption>
                <thead>
                  <tr>
                    <th scope="col">Window</th>
                    <th scope="col" class="num">Used</th>
                    <th scope="col" class="num">Limit</th>
                    <th scope="col" class="num">Left</th>
                    <th scope="col" class="num">Used (%)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr data-testid="sd-allowance-today">
                    <th scope="row">Today (UTC)</th>
                    <td class="num">{{ dur(a.usedTodaySeconds) }}</td>
                    <td class="num">{{ dur(a.dailyLimitSeconds) }}</td>
                    <td class="num">{{ dur(v.todayLeftSeconds) }}</td>
                    <td class="num">
                      {{ v.todayUsedPct === null ? '—' : n(v.todayUsedPct, 0) + ' %' }}
                    </td>
                  </tr>
                  <tr data-testid="sd-allowance-month">
                    <th scope="row">This month (UTC)</th>
                    <td class="num">{{ dur(a.usedMonthSeconds) }}</td>
                    <td class="num">{{ dur(a.monthlyLimitSeconds) }}</td>
                    <td class="num">{{ dur(v.monthLeftSeconds) }}</td>
                    <td class="num">
                      {{ v.monthUsedPct === null ? '—' : n(v.monthUsedPct, 0) + ' %' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="side">
              Active campaigns {{ a.activeCampaigns }} of {{ a.maxActiveCampaigns }} allowed ·
              {{ a.evidenceRefreshReservedSlots }} backtest slot(s) always kept for evidence refresh
              · as of {{ stamp(a.asOfUtc) }}
            </p>
          } @else {
            <rk-state
              [panel]="allowance()"
              emptyText="The engine sent no allowance."
              (retry)="loadAllowance()"
            />
          }
        </rk-section>

        <rk-section
          title="History budget per instrument"
          [hint]="
            'Unspent history and how fast it is spent, from the research exposure ledger — the last ' +
            historyMonths +
            ' calendar months (UTC). A month spent on a confirmation is never confirmed on again.'
          "
          [flush]="budgets().length > 0"
          testId="sd-history"
        >
          <div rkToolbar class="toolbar">
            <label class="sr-only" for="sd-h-symbol">Add an instrument</label>
            <input
              id="sd-h-symbol"
              class="input"
              style="width: 110px"
              placeholder="Symbol"
              [(ngModel)]="newSymbol"
              data-testid="sd-h-symbol"
            />
            <label class="sr-only" for="sd-h-tf">Timeframe</label>
            <input
              id="sd-h-tf"
              class="input"
              style="width: 64px"
              placeholder="TF"
              [(ngModel)]="newTimeframe"
            />
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="!newSymbol.trim()"
              (click)="addInstrument()"
            >
              Add
            </button>
          </div>
          @if (!ctx.canIntel()) {
            <rk-state
              status="noPermission"
              permission="intel.read"
              why="the history budget is read from the research exposure ledger"
            />
          } @else if (budgets().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="History budget table">
              <table class="rk-table" data-testid="sd-history-table">
                <caption class="sr-only"> History budget per instrument </caption>
                <thead>
                  <tr>
                    <th scope="col">Instrument</th>
                    <th scope="col" class="num">Unspent (months)</th>
                    <th scope="col" class="num">Untouched</th>
                    <th scope="col" class="num">Development used</th>
                    <th scope="col" class="num">Spent</th>
                    <th scope="col" class="num">Spend rate (months / 30 days)</th>
                    <th scope="col" class="num">Runway (days)</th>
                    <th scope="col">Confirmation</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of budgets(); track b.key) {
                    <tr [attr.data-testid]="'sd-history-' + b.key">
                      <th scope="row">{{ b.key }}</th>
                      @if (b.state.data; as h) {
                        <td class="num">{{ h.unspent }} of {{ h.months }}</td>
                        <td class="num">{{ h.untouched }}</td>
                        <td class="num">{{ h.developmentUsed }}</td>
                        <td class="num">{{ h.spent }}</td>
                        <td class="num">{{ n(h.ratePer30Days, 2) }}</td>
                        <td class="num">
                          {{ h.runwayDays === null ? 'not limited by recent spend' : h.runwayDays }}
                        </td>
                        <td>
                          @if (h.confirmationAllowed) {
                            <rk-chip tone="ok" label="Allowed" size="sm" />
                          } @else {
                            <rk-chip tone="warn" label="Refused" size="sm" [hint]="h.refusal" />
                            @if (h.refusal) {
                              <div class="cell-sub">{{ h.refusal }}</div>
                            }
                          }
                        </td>
                      } @else {
                        <td colspan="7">
                          <rk-state
                            [panel]="b.state"
                            [compact]="true"
                            (retry)="loadBudget(b.key)"
                          />
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              emptyText="No instrument yet: add one above (the campaign list carries no market to seed it)."
            />
          }
        </rk-section>
      </div>

      <section id="sd-switches">
        <rk-section
          title="Switches"
          [count]="onCount() + ' of ' + switches.length + ' on'"
          countNoun=""
          hint="Production ships every switch off (docker-compose x-engine-env). The organisation's overlay is changed here by sd.admin."
          [flush]="true"
          testId="sd-switch-list"
        >
          @if (ctx.settings(); as s) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Switches table">
              <table class="rk-table">
                <caption class="sr-only"> Strategy discovery switches </caption>
                <thead>
                  <tr>
                    <th scope="col">Switch</th>
                    <th scope="col">Organisation</th>
                    <th scope="col">Platform</th>
                    <th scope="col">Effective</th>
                    <th scope="col">What it gates</th>
                    <th scope="col">Configuration keys</th>
                  </tr>
                </thead>
                <tbody>
                  @for (w of switches; track w.key) {
                    <tr [attr.data-testid]="'sd-switch-' + w.key">
                      <th scope="row">{{ w.label }}</th>
                      <td>
                        @if (ctx.canAdmin()) {
                          <label class="chips">
                            <input
                              type="checkbox"
                              [checked]="draftOf(w.key)"
                              (change)="toggle(w.key, $any($event.target).checked)"
                            />
                            <span class="sr-only">{{ w.label }}</span>
                            <rk-chip
                              [tone]="draftOf(w.key) ? 'ok' : 'neutral'"
                              [label]="draftOf(w.key) ? 'On' : 'Off'"
                              size="sm"
                            />
                          </label>
                        } @else {
                          <rk-chip
                            [tone]="s[w.key] ? 'ok' : 'neutral'"
                            [label]="s[w.key] ? 'On' : 'Off'"
                            size="sm"
                          />
                        }
                      </td>
                      <td>
                        <rk-chip
                          [tone]="s.platform[w.key] ? 'ok' : 'neutral'"
                          [label]="s.platform[w.key] ? 'On' : 'Off'"
                          size="sm"
                        />
                      </td>
                      <td [attr.data-testid]="'sd-switch-effective-' + w.key">
                        <rk-chip
                          [tone]="s.effective[w.key] ? 'ok' : 'neutral'"
                          [label]="s.effective[w.key] ? 'On' : 'Off'"
                          size="sm"
                        />
                        @if (offWhy(w); as why) {
                          <div class="cell-sub">{{ why }}</div>
                        }
                      </td>
                      <td class="wrap">{{ w.gates }}</td>
                      <td>
                        <code>{{ w.config }}</code>
                        <div class="cell-sub">
                          <code>{{ w.platformConfig }}</code>
                        </div>
                      </td>
                    </tr>
                  }
                  <tr data-testid="sd-switch-paused">
                    <th scope="row">Organisation pause</th>
                    <td>
                      <rk-chip
                        [tone]="s.organisationPaused ? 'bad' : 'neutral'"
                        [label]="s.organisationPaused ? 'Paused' : 'Not paused'"
                        size="sm"
                      />
                    </td>
                    <td>—</td>
                    <td>—</td>
                    <td class="wrap">
                      Incident control: no campaign starts and no new evaluation begins while it is
                      on (read only here).
                    </td>
                    <td><code>StrategyDiscovery:Paused</code></td>
                  </tr>
                  <tr data-testid="sd-switch-worker">
                    <th scope="row">Campaign worker (platform)</th>
                    <td>—</td>
                    <td>
                      <rk-chip
                        [tone]="s.workerEnabled ? 'ok' : 'neutral'"
                        [label]="s.workerEnabled ? 'On' : 'Off'"
                        size="sm"
                      />
                    </td>
                    <td>—</td>
                    <td class="wrap">The stage runner that advances campaigns (read only).</td>
                    <td><code>StrategyDiscoveryWorkerOptions:Enabled</code></td>
                  </tr>
                  <tr data-testid="sd-switch-capture">
                    <th scope="row">Exposure capture (Research Intelligence)</th>
                    <td>—</td>
                    <td>
                      <rk-chip
                        [tone]="s.exposureCaptureEnabled ? 'ok' : 'warn'"
                        [label]="s.exposureCaptureEnabled ? 'On' : 'Off'"
                        size="sm"
                      />
                    </td>
                    <td>—</td>
                    <td class="wrap">
                      Confirm once fails closed while it is off — no history is spent unledgered
                      (read only here).
                    </td>
                    <td><code>ResearchIntelligenceExposureOptions:CaptureEnabled</code></td>
                  </tr>
                </tbody>
              </table>
            </div>
            @if (ctx.canAdmin()) {
              <div style="padding: 8px 14px 0">
                <label class="small" style="display: block"
                  >Reason for the change (recorded in the audit log; required)
                  <textarea
                    class="input"
                    rows="2"
                    maxlength="500"
                    [ngModel]="switchReason()"
                    (ngModelChange)="switchReason.set($event)"
                    [attr.aria-invalid]="reasonTouched() && !!reasonProblem()"
                    data-testid="sd-switch-reason"
                  ></textarea>
                </label>
                @if (reasonTouched() && reasonProblem(); as rp) {
                  <p class="side tone-bad" data-testid="sd-switch-reason-problem">{{ rp }}</p>
                }
              </div>
              <div class="toolbar" style="padding: 8px 14px 12px">
                <rk-confirm-action
                  label="Save switches"
                  title="Change the strategy discovery switches?"
                  summary="Only the organisation's switches named below change, with your reason in the audit log."
                  [changes]="switchChanges()"
                  [unchanged]="[
                    'The platform switches (deployment configuration) are not changed; an organisation switch never turns on what the platform has off.',
                    'Running evaluations finish; a switched-off capability starts nothing new.',
                    'Exposure capture and the organisation pause are not changed here.',
                  ]"
                  undo="Switch them back the same way."
                  word="CHANGE"
                  variant="primary"
                  [disabled]="!switchChanges().length || !!reasonProblem()"
                  [busy]="savingSwitches()"
                  busyLabel="Saving…"
                  testId="sd-switch-save"
                  (confirmed)="saveSwitches()"
                />
                @if (switchMessage(); as m) {
                  <span class="small" role="status" data-testid="sd-switch-message">{{ m }}</span>
                }
              </div>
            }
            <p class="side" style="padding: 0 14px 10px">
              Read {{ stamp(ctx.readAt()) }}. The engine sends no "last changed" here; changes are
              in the audit log.
            </p>
          } @else {
            <div style="padding: 10px 14px">
              <rk-state [panel]="ctx.settingsState()" (retry)="ctx.load()" />
            </div>
          }
        </rk-section>
      </section>

      <ng-container rkRail>
        <rk-section title="What this means" [level]="3">
          <ul class="hints" data-testid="sd-start-hints">
            @for (h of hints(); track h) {
              <li>{{ h }}</li>
            }
          </ul>
        </rk-section>
        <rk-section title="Related" [level]="3">
          <ul class="list">
            <li><a routerLink="/research-studio/campaigns">Every campaign</a></li>
            <li>
              <a routerLink="/research-studio/intelligence/freshness"
                >History freshness (Research Intelligence)</a
              >
            </li>
            <li>
              <a routerLink="/research-studio/intelligence/programmes">Programmes and mandates</a>
            </li>
            <li><a routerLink="/strategy-intelligence/discovery">Discovery queues (SX-1)</a></li>
          </ul>
        </rk-section>
      </ng-container>
    </rk-page-shell>
  `,
})
export class SdStartPageComponent implements OnInit {
  readonly ctx = inject(SdContextService);
  private readonly auth = inject(AuthService);
  private readonly api = inject(SdApiService);
  private readonly ri = inject(RiExposureApiService);
  private readonly activity = inject(SdActivityService);
  private readonly destroyRef = inject(DestroyRef);
  /** The link to the prepared-request page: only for a person the page would let in. */
  readonly canSendPrepared = satisfies(ROUTE_ACCESS['research-studio/discover/prepared-request'], {
    hasPermission: (k) => this.auth.hasPermission(k),
    bff: this.auth.mode === 'bff',
    platformStaff: this.auth.isPlatformStaff(),
  });

  readonly startingPoints = STARTING_POINTS;
  readonly switches = SWITCHES;
  readonly historyMonths = HISTORY_MONTHS;

  readonly allowance = signal<PanelState<ComputeAllowance>>(LOADING);
  readonly campaigns = signal<PanelState<CampaignSummary[]>>(IDLE);
  readonly instruments = signal<string[]>([]);
  readonly budgetStates = signal<Record<string, PanelState<HistoryBudget>>>({});
  newSymbol = '';
  newTimeframe = 'H1';

  readonly form = signal<CommissionForm | null>(null);
  readonly touched = signal(false);
  readonly formTick = signal(0);
  readonly sending = signal(false);
  readonly result = signal<CampaignCommissionResult | null>(null);
  readonly sendError = signal<string | null>(null);

  private readonly labelsLive = inject(FeatureFlagsService).watch(REGIME_LABELS_LIVE_FLAG);
  readonly exploratory = EXPLORATORY_NOTICE;
  readonly confirmation = computed(() => confirmationOn(this.ctx.settings()));
  /** The warning before a campaign starts; null once the labels are live. */
  readonly labelsWarning = computed(() => (this.labelsLive() ? null : CAMPAIGN_LABEL_WARNING));
  /** The tick in the dialog; asked again for every campaign. */
  readonly labelsAccepted = signal(false);

  readonly draft = signal<Partial<Record<DiscoverySwitch, boolean>>>({});
  readonly switchReason = signal('');
  readonly reasonTouched = computed(() => this.switchReason().length > 0);
  readonly reasonProblem = computed(() => {
    const r = this.switchReason().trim();
    if (!r) return 'A reason is required.';
    if (r.length > 500) return 'At most 500 characters.';
    return null;
  });
  readonly savingSwitches = signal(false);
  readonly switchMessage = signal<string | null>(null);

  readonly loading = computed(
    () => this.ctx.settingsState().status === 'loading' || this.allowance().status === 'loading',
  );

  readonly moduleChip = computed(() => {
    const m = this.ctx.module();
    return m.kind === 'on'
      ? { tone: 'ok' as const, label: 'On' }
      : m.kind === 'off'
        ? { tone: 'warn' as const, label: 'Switched off' }
        : m.kind === 'paused'
          ? { tone: 'bad' as const, label: 'Paused' }
          : { tone: 'neutral' as const, label: 'State unknown' };
  });
  readonly offReason = computed(() => {
    const m = this.ctx.module();
    return m.kind === 'off' ? m.reason : '';
  });
  readonly onCount = computed(() => {
    const s = this.ctx.settings();
    return s ? SWITCHES.filter((w) => s.effective[w.key]).length : 0;
  });

  readonly commissionBlock = computed<string | null>(() => {
    if (!this.ctx.canCampaign())
      return 'Commissioning needs the permission sd.campaign — ask an organisation administrator.';
    if (!capabilityOn(this.ctx.settings(), 'campaignsEnabled'))
      return 'Campaigns are not effective: the platform options and the organisation switches StrategyDiscovery:Enabled and :CampaignsEnabled must all be on, and the organisation not paused.';
    return null;
  });
  readonly commissionAllowed = computed(() => this.commissionBlock() === null);

  readonly problems = computed(() => {
    this.formTick();
    const f = this.form();
    return f ? commissionProblems(f) : [];
  });

  readonly budgets = computed(() =>
    this.instruments().map((key) => ({ key, state: this.budgetStates()[key] ?? LOADING })),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.allowance().data;
    const v = a ? allowanceView(a) : null;
    const list = this.campaigns().data;
    return [
      {
        label: 'Switches on',
        value: this.ctx.settings() ? this.onCount() : null,
        caption: `of ${SWITCHES.length} effective · everything ships off`,
        tone: this.ctx.module().kind === 'off' ? 'warn' : undefined,
        testId: 'sd-kpi-switches',
      },
      {
        label: 'Active campaigns',
        value: a ? a.activeCampaigns : null,
        caption: a ? `of ${a.maxActiveCampaigns} allowed` : 'allowance not read',
      },
      {
        label: 'Compute left today',
        value: v ? num(v.todayLeftSeconds / 3600, 1) : null,
        unit: 'h',
        caption: a ? `of ${num(a.dailyLimitSeconds / 3600, 1)} h` : 'allowance not read',
        tone: v?.tone,
      },
      {
        label: 'Compute left this month',
        value: v ? num(v.monthLeftSeconds / 3600, 1) : null,
        unit: 'h',
        caption: a ? `of ${num(a.monthlyLimitSeconds / 3600, 1)} h` : 'allowance not read',
      },
      {
        label: 'Campaigns read',
        value: list ? list.length : null,
        caption: 'first page, newest first',
      },
    ];
  });

  readonly hints = computed(() => {
    const h: string[] = [];
    const m = this.ctx.module();
    if (m.kind === 'off')
      h.push(
        'Off is the normal state today: every switch ships off, so nothing here runs until it is turned on.',
      );
    const s = this.ctx.settings();
    if (s && !s.exposureCaptureEnabled)
      h.push(
        'Exposure capture is off, so any campaign that reaches Confirm once will be refused there — history is never spent unledgered.',
      );
    const a = this.allowance().data;
    if (a && allowanceView(a).tone !== 'ok')
      h.push(
        'The compute allowance is nearly used: new evaluations will wait for the next day or month.',
      );
    if (h.length < 3)
      h.push(
        'Every attempt — rejected, refused or failed to compile — is a counted trial, so the statistics see the whole search.',
      );
    return h.slice(0, 3);
  });

  readonly switchChanges = computed(() => {
    const s = this.ctx.settings();
    if (!s) return [];
    return SWITCHES.filter((w) => w.key in this.draft() && this.draft()[w.key] !== s[w.key]).map(
      (w) => `${w.label}: ${s[w.key] ? 'on' : 'off'} → ${this.draft()[w.key] ? 'on' : 'off'}`,
    );
  });

  ngOnInit(): void {
    this.loadAllowance();
    this.loadCampaigns();
    const sub = this.activity.changes('campaigns').subscribe(() => {
      this.loadAllowance();
      this.loadCampaigns();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  reload(): void {
    this.ctx.load();
    this.loadAllowance();
    this.loadCampaigns();
  }

  label(k: string): string {
    return STARTING_POINT_LABELS[k] ?? k;
  }
  outcomeLabel(o: string): string {
    return outcomeState(o).label;
  }
  capOn(k: DiscoverySwitch): boolean {
    return capabilityOn(this.ctx.settings(), k);
  }
  view(a: ComputeAllowance) {
    return allowanceView(a);
  }
  dur(s: number): string {
    return duration(s);
  }
  n(v: number, d: number): string {
    return num(v, d);
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  offWhy(w: (typeof SWITCHES)[number]): string | null {
    const s = this.ctx.settings();
    return s ? switchOffReason(s, w) : null;
  }

  loadAllowance(): void {
    this.allowance.set(LOADING);
    this.api.allowance().subscribe({
      next: (r) =>
        this.allowance.set(
          envelopeState(r, 'The engine refused to read the allowance.', () => false),
        ),
      error: (e) => this.allowance.set(failureState(e, 'The allowance could not be read.')),
    });
  }

  private loadCampaigns(): void {
    this.api.campaigns({ itemCountPerPage: 25 }).subscribe({
      next: (r) => {
        const s = envelopeState(r);
        // The list rows carry no market (flat summaries); instruments are added by hand.
        const rows = s.data?.data ?? [];
        this.campaigns.set({ status: s.status, data: rows, message: s.message });
      },
      error: (e) => this.campaigns.set(failureState(e)),
    });
  }

  addInstrument(): void {
    const sym = this.newSymbol.trim().toUpperCase();
    if (!sym) return;
    this.mergeInstruments([`${sym}·${this.newTimeframe.trim().toUpperCase() || 'H1'}`]);
    this.newSymbol = '';
  }

  private mergeInstruments(keys: string[]): void {
    const cur = this.instruments();
    const add = [...new Set(keys)].filter((k) => k && !cur.includes(k) && !k.startsWith('·'));
    if (!add.length) return;
    this.instruments.set([...cur, ...add]);
    if (this.ctx.canIntel()) for (const k of add) this.loadBudget(k);
  }

  loadBudget(key: string): void {
    const [symbol, timeframe] = key.split('·');
    const now = new Date();
    const from = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (HISTORY_MONTHS - 1), 1),
    );
    this.budgetStates.update((m) => ({ ...m, [key]: LOADING }));
    this.ri
      .freshness({ symbol, timeframe, from: from.toISOString(), to: now.toISOString() })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The engine refused the freshness read.', () => false);
          this.budgetStates.update((m) => ({
            ...m,
            [key]: s.data
              ? { status: 'ready', data: historyBudget(s.data, Date.now()), message: null }
              : { status: s.status, data: null, message: s.message },
          }));
        },
        error: (e) => this.budgetStates.update((m) => ({ ...m, [key]: failureState(e) })),
      });
  }

  openForm(sp: DiscoveryStartingPoint): void {
    if (sp === 'PortfolioNeed') return; // commissioned by Portfolio Intelligence, refused on this route
    this.result.set(null);
    this.sendError.set(null);
    this.touched.set(false);
    this.form.set({
      startingPoint: sp,
      questionId: '',
      designRecordId: '',
      mandateId: '',
      parentStrategyId: '',
      designSpaceJson: spaceSkeleton(sp),
      selectionRuleJson: SELECT_EXAMPLE,
    });
  }

  touch(): void {
    this.touched.set(true);
    this.formTick.update((n) => n + 1);
  }

  commission(): void {
    const f = this.form();
    if (!f || this.sending()) return;
    this.touched.set(true);
    if (commissionProblems(f).length) return;
    if (this.labelsWarning() && !this.labelsAccepted()) return;
    this.labelsAccepted.set(false);
    this.sending.set(true);
    this.result.set(null);
    this.sendError.set(null);
    this.api.commission(commissionBody(f)).subscribe({
      next: (r) => {
        this.sending.set(false);
        if (r.status && r.data) {
          this.result.set(r.data);
          this.loadCampaigns();
        } else if (r.data) this.result.set(r.data);
        else
          this.result.set({
            campaignId: null,
            created: false,
            refusal: r.message || 'The engine refused the campaign.',
            immediateOutcome: null,
          });
      },
      error: (e) => {
        this.sending.set(false);
        const s = failureState(e, 'The campaign could not be commissioned.');
        this.sendError.set(
          s.status === 'forbidden'
            ? `Not authorised: ${s.message} (sd.campaign, and the mandate's own authority).`
            : s.status === 'disabled'
              ? `Switched off: ${s.message}`
              : (s.message ?? 'The campaign could not be commissioned.'),
        );
      },
    });
  }

  draftOf(k: DiscoverySwitch): boolean {
    const d = this.draft();
    return k in d ? !!d[k] : !!this.ctx.settings()?.[k];
  }

  toggle(k: DiscoverySwitch, on: boolean): void {
    this.switchMessage.set(null);
    this.draft.update((d) => ({ ...d, [k]: on }));
  }

  saveSwitches(): void {
    const s = this.ctx.settings();
    if (!s || this.savingSwitches()) return;
    if (this.reasonProblem()) return;
    // Only what changed (a missing switch is left as it is), with the audit reason.
    const body: UpdateDiscoverySettings = { reason: this.switchReason().trim() };
    for (const w of SWITCHES)
      if (this.draftOf(w.key) !== s[w.key]) body[w.key] = this.draftOf(w.key);
    this.savingSwitches.set(true);
    this.api.saveSettings(body).subscribe({
      next: (r) => {
        this.savingSwitches.set(false);
        if (r.status && r.data) {
          this.ctx.adopt(r.data);
          this.draft.set({});
          this.switchReason.set('');
          this.switchMessage.set('Saved.');
        } else if (r.responseCode === '-202-approval') this.switchMessage.set('Sent for approval.');
        else {
          // A partly applied change answers with the settings as they now are and names what was applied.
          if (r.data) this.ctx.adopt(r.data);
          this.switchMessage.set(r.message || 'The engine refused the change.');
        }
      },
      error: (e) => {
        this.savingSwitches.set(false);
        this.switchMessage.set(failureState(e, 'The switches could not be saved.').message);
      },
    });
  }
}
