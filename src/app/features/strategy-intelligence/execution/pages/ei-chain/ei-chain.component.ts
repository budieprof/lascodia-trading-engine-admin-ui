import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  rkStyleChart,
  shortSha,
  utcStamp,
  type RkChartTable,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { EiAsOfComponent } from '../../components/ei-controls/ei-controls.component';
import {
  stageTimelineChart,
  waterfallChart,
  type WaterfallStep,
} from '../../model/execution-charts';
import {
  COMPONENT_LABEL,
  EXECUTION_AREA,
  chainSumCheck,
  delayRows,
  hypotheticalOf,
  stageRows,
  stringsOf,
  type ComponentKey,
} from '../../model/execution-logic';
import {
  COMPONENT_SLOT,
  chainsLink,
  decompositionLink,
  eiStatus,
  flagState,
  inUnit,
  keepOnQuietFailure,
  msText,
  outcomeState,
  timelinePoints,
  unitNumber,
  unitText,
  unitWord,
  venueOfPaper,
  venueState,
  type EiUnit,
} from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import type {
  CostComponents,
  ExecutionChain,
  ExecutionChainDetail,
} from '../../types/execution.types';

/** The engine's physics order for one fill: delay (mid moves), spread (touch), slippage (fill vs touch), commission. */
const STEP_KEYS: readonly ComponentKey[] = ['delay', 'spread', 'slippage', 'commission'];

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * One order's execution chain (`GET chains/{orderId}?asOf`, or one revision `GET chains/by-id/{id}?asOf`, smx.read;
 * FR-X18): the six stages, each on the CLOCK it was read on, as a timeline in ms since the decision — an unknown stage is
 * listed off the axis, never placed at 0 and never interpolated; the cost of the fill built up delay → spread → slippage →
 * commission in the area's unit beside the research assumption, re-added exactly; the hypothetical part (no actual
 * fill, never a cost); feed / execution flags; every unknown in the engine's words; the append-only revisions; and links
 * to the order, strategy, account, signal, evidence backtest, dossier and investigations.
 */
@Component({
  selector: 'app-ei-chain',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    EiAsOfComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  template: `
    @if (state().status === 'loading' && !state().data) {
      <rk-skeleton shape="kpis" [count]="6" label="Loading the execution chain…" />
      <rk-skeleton shape="chart" />
    }
    <rk-state
      [status]="st()"
      [message]="state().message"
      [emptyText]="'No execution chain for this order.'"
      permission="smx.read"
      (retry)="load()"
    />
    @if (state().data; as d) {
      @let c = d.chain;
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="eyebrow()"
        [title]="title()"
        [lede]="
          'Six stages on up to four clocks; an unknown stage is unknown, never zero. Costs per unit, cost-positive, in ' +
          unitName() +
          '.'
        "
        [facts]="facts()"
        [factColumns]="3"
        [kpis]="kpis()"
        kpiLabel="The chain in figures"
        [asOf]="c.knownAtUtc"
        [source]="'engine record (known at) · builder v' + c.builderVersion"
        [rail]="true"
        railLabel="Related records and provenance"
        testId="ei-cd-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ei-cd-outcome"><rk-chip [state]="outcome$(c.outcome)" /></span>
          <rk-chip [state]="venue$(c.isPaperAccount)" />
          <rk-chip kind="fact" key="revision" [label]="c.revision" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a class="btn btn-sm" [routerLink]="['/orders', c.orderId]" data-testid="ei-cd-open-order"
            >Open order</a
          >
        </ng-container>
        <div rkNotice class="stack">
          <ei-as-of [asOf]="asOf" (back)="backToNow()" />
          @if (chainId() && newerRevision(); as n) {
            <p class="hint" data-testid="ei-cd-older">
              <rk-chip
                tone="warn"
                label="Revision as the analysis read it — a newer revision exists"
              />
              <a class="link" [routerLink]="[area, 'chains', c.orderId]"
                >Open revision {{ n }} (the newest)</a
              >
            </p>
          }
          @if (flags().length) {
            <p class="chips" data-testid="ei-cd-flags">
              @for (f of flags(); track f) {
                <rk-chip [state]="flag$(f)" />
                <code class="muted">{{ f }}</code>
              }
            </p>
          }
          @if (stale()) {
            <p class="stale" role="status"
              >Could not refresh — showing the last answer. {{ stale() }}</p
            >
          }
        </div>

        <rk-mini-chart
          title="Where the time went"
          unit="ms since the decision (UTC instants, each on its own clock)"
          [note]="clockNote()"
          [options]="timelineOptions()"
          [table]="timelineTable()"
          height="200px"
          emptyMessage="No stage time known."
          testId="ei-cd-timeline"
        />
        @if (unknownStages().length) {
          <p class="offaxis" data-testid="ei-cd-offaxis">
            Not on the time axis:
            @for (u of unknownStages(); track u) {
              <rk-chip tone="hidden" size="sm" [label]="u + ': unknown'" />
            }
            — never placed at 0, never interpolated; a connector across one is dashed.
          </p>
        }

        <rk-section title="Stages, clock by clock" [flush]="true">
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Stages table">
            <table class="rk-table" data-testid="ei-cd-stages">
              <caption class="sr-only"
                >The chain's stages, each with the clock its time was read on</caption
              >
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Time (UTC)</th>
                  <th scope="col">Clock</th>
                  <th scope="col" class="num">Price</th>
                  <th scope="col">Bid / ask</th>
                  <th scope="col">Quote source</th>
                </tr>
              </thead>
              <tbody>
                @for (s of stages(); track s.stage) {
                  <tr [attr.data-testid]="'ei-cd-stage-' + s.stage">
                    <th scope="row">
                      {{ s.label }}
                      @if (s.note) {
                        <span class="sub">{{ s.note }}</span>
                      }
                    </th>
                    <td>
                      @if (s.known) {
                        {{ stamp(s.atUtc) }}
                      } @else {
                        <rk-chip tone="hidden" size="sm" label="unknown" />
                      }
                    </td>
                    <td>{{ s.clock }}</td>
                    <td class="num">{{ s.price ?? '—' }}</td>
                    <td>{{ s.quote ?? '—' }}</td>
                    <td>{{ s.source }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <dl class="delays" data-testid="ei-cd-delays">
            @for (x of delays(); track x.label) {
              <div>
                <dt>{{ x.label }}</dt>
                <dd [class.unknown]="!x.known">{{ x.text }}</dd>
              </div>
            }
            @if (eaSignalAt()) {
              <div>
                <dt>Signal received at the EA</dt>
                <dd>{{ stamp(eaSignalAt()) }}</dd>
              </div>
            }
            @if (eaDwellMs() !== null) {
              <div>
                <dt>EA queue dwell</dt>
                <dd>{{ ms(eaDwellMs()) }}</dd>
              </div>
            }
          </dl>
        </rk-section>

        <rk-mini-chart
          [title]="'How the cost of the fill built up'"
          [unit]="chartUnitName() + ' per unit, cost-positive'"
          note="Physics order: delay (mid moved) → spread (touch) → slippage (fill vs touch) → commission. Dashed line: the research assumption."
          [options]="costOptions()"
          [table]="costTable()"
          height="200px"
          [emptyMessage]="
            c.realised
              ? 'No cost component known.'
              : 'No actual fill: no cost (the lots are hypothetical).'
          "
          testId="ei-cd-waterfall"
        />

        <rk-section [title]="'Cost per unit, by component (' + unitName() + ')'" [flush]="true">
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Cost per unit table">
            <table class="rk-table" data-testid="ei-cd-costs">
              <caption class="sr-only"
                >Realised against the research assumption, per unit, cost-positive</caption
              >
              <thead>
                <tr>
                  <th scope="col">Component</th>
                  <th scope="col" class="num">Realised ({{ chartUnitName() }})</th>
                  <th scope="col" class="num">Assumed ({{ chartUnitName() }})</th>
                  <th scope="col" class="num">Excess ({{ chartUnitName() }})</th>
                  <th scope="col" class="num">Realised (price units)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of costRows(); track r.key) {
                  <tr [attr.data-testid]="'ei-cd-cost-' + r.key">
                    <th scope="row">{{ r.label }}</th>
                    <td class="num">{{ r.realised }}</td>
                    <td class="num">{{ r.assumed }}</td>
                    <td class="num">{{ r.excess }}</td>
                    <td class="num">{{ r.price }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td class="num">{{ totals().realised }}</td>
                  <td class="num">{{ totals().assumed }}</td>
                  <td class="num">{{ totals().excess }}</td>
                  <td class="num">{{ realisedCheck().total }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p class="check pad" data-testid="ei-cd-sum">
            @if (realisedCheck().checkable) {
              @if (realisedCheck().exact) {
                <rk-chip tone="ok" size="sm" label="Σ components = total, exactly" />
                Realised spread + delay + slippage + commission = {{ realisedCheck().sum }}, the
                total, exactly (re-added in decimal, price units).
              } @else {
                <rk-chip tone="bad" size="sm" label="Does not add up" />
                Realised components sum to {{ realisedCheck().sum }}, not the total
                {{ realisedCheck().total }}.
              }
            } @else {
              The realised total is unknown until every component is known (never a partial sum).
            }
          </p>
          <p class="hint pad">
            Commission basis: {{ c.commissionBasis }}.
            @if (c.riskPerUnit !== null) {
              R = {{ c.riskPerUnit }} per unit.
            } @else {
              No stop loss: no R.
            }
            @if (c.pipSize !== null) {
              Pip = {{ c.pipSize }}.
            } @else {
              Pip size not sent.
            }
            The excess is realised − assumed; the assumed delay is 0 by design (the latency is
            reported beside it).
          </p>
        </rk-section>

        @if (hypothetical(); as h) {
          <rk-section
            title="Hypothetical part"
            hint="No actual fill — never a cost."
            testId="ei-cd-hypothetical"
          >
            <ng-container rkTitleAfter
              ><rk-chip tone="neutral" size="sm" label="no actual fill"
            /></ng-container>
            <dl class="delays">
              @if (h.unfilledLots !== null) {
                <div
                  ><dt>Unfilled lots</dt><dd>{{ num(h.unfilledLots) }} lots</dd></div
                >
              }
              @if (h.intendedLots !== null) {
                <div
                  ><dt>Intended lots</dt><dd>{{ num(h.intendedLots) }} lots</dd></div
                >
              }
              @if (h.intendedPrice !== null) {
                <div
                  ><dt>Intended price</dt><dd>{{ h.intendedPrice }}</dd></div
                >
              }
            </dl>
            @if (h.note) {
              <p class="hint">{{ h.note }}</p>
            }
          </rk-section>
        }

        <ng-container rkRail>
          <rk-section title="Related records">
            <ul class="rail-list">
              <li
                ><span class="k">Order</span
                ><a class="link" [routerLink]="['/orders', c.orderId]"
                  >Order #{{ c.orderId }}</a
                ></li
              >
              @if (c.strategyId) {
                <li
                  ><span class="k">Strategy</span
                  ><a class="link" [routerLink]="['/strategies', c.strategyId]"
                    >Strategy #{{ c.strategyId }}</a
                  ></li
                >
                <li>
                  <span class="k">Dossier</span
                  ><a
                    class="link"
                    [routerLink]="['/strategy-intelligence/dossier/strategies', c.strategyId]"
                    >Strategy dossier (SX-4)</a
                  >
                </li>
                <li>
                  <span class="k">Investigations</span
                  ><a
                    class="link"
                    [routerLink]="[
                      '/strategy-intelligence/investigations/strategies',
                      c.strategyId,
                    ]"
                    >Stitched timeline (SX-6)</a
                  >
                </li>
                <li>
                  <span class="k">Decomposition</span
                  ><a
                    class="link"
                    [routerLink]="[area, 'strategy']"
                    [queryParams]="decompositionParams()"
                    >Decompose {{ c.symbol }} {{ venueWord() }}</a
                  >
                </li>
                <li>
                  <span class="k">Chains</span
                  ><a class="link" [routerLink]="[area, 'chains']" [queryParams]="chainsParams()"
                    >This strategy's {{ c.symbol }} chains</a
                  >
                </li>
              }
              <li>
                <span class="k">Account</span
                ><a class="link" [routerLink]="['/trading-accounts', c.tradingAccountId]"
                  >Account #{{ c.tradingAccountId }}</a
                >
              </li>
              @if (c.tradeSignalId) {
                <li
                  ><span class="k">Signal</span
                  ><a class="link" [routerLink]="['/trade-signals', c.tradeSignalId]"
                    >Signal #{{ c.tradeSignalId }}</a
                  ></li
                >
              }
              @if (c.evidenceBacktestRunId) {
                <li>
                  <span class="k">Evidence</span
                  ><a class="link" [routerLink]="['/backtests', c.evidenceBacktestRunId]"
                    >Backtest #{{ c.evidenceBacktestRunId }}</a
                  >
                </li>
              }
              <li>
                <span class="k">TCA log</span
                ><a class="link" routerLink="/execution-quality">Execution quality (legacy)</a>
                <span class="needs"
                  >slippage there is in pips, positive = against you — the same convention</span
                >
              </li>
            </ul>
          </rk-section>
          @if (unknowns().length) {
            <rk-section
              title="What this means"
              [count]="unknowns().length"
              countNoun="unknowns"
              testId="ei-cd-unknowns"
            >
              <ul class="hints">
                @for (u of unknowns(); track $index) {
                  <li>{{ u }}</li>
                }
              </ul>
            </rk-section>
          }
          <rk-section title="Provenance">
            <p class="chips">
              <rk-chip
                kind="fact"
                key="digest"
                [mono]="true"
                [label]="sha(c.contentDigest)"
                [hint]="c.contentDigest"
              />
              <rk-chip kind="fact" key="builder" [label]="'v' + c.builderVersion" />
              <rk-chip kind="fact" key="known" [label]="stamp(c.knownAtUtc)" />
              <rk-chip kind="fact" key="chain" [label]="'#' + c.id" />
            </p>
          </rk-section>
          <rk-section title="Revisions" [count]="d.revisions.length" countNoun="revisions">
            <ol class="revs" data-testid="ei-cd-revisions">
              @for (r of d.revisions; track r.revision) {
                <li [class.current]="r.revision === c.revision">
                  <a
                    class="link"
                    [routerLink]="[area, 'chains', c.orderId]"
                    [queryParams]="{ asOf: r.knownAtUtc }"
                    >Chain revision {{ r.revision }}</a
                  >
                  @if (r.revision === c.revision) {
                    <rk-chip size="sm" tone="accent" label="shown" />
                  }
                  <span class="muted">known {{ stamp(r.knownAtUtc) }}</span>
                  <code class="muted" [attr.title]="r.contentDigest">{{
                    sha(r.contentDigest)
                  }}</code>
                </li>
              }
            </ol>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
  styles: [
    `
      .delays {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr));
        gap: 8px 16px;
        margin: 0;
        padding: 10px 14px;
      }
      .delays dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .delays dd {
        margin: 0;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class EiChainPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);
  private readonly prefs = inject(ExecutionPrefsService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = EXECUTION_AREA;
  readonly num = num;
  readonly ms = msText;
  readonly sha = (v: string) => shortSha(v);
  readonly outcome$ = outcomeState;
  readonly venue$ = venueState;
  readonly flag$ = flagState;
  readonly orderId = signal<string>('');
  /** Set on `chains/by-id/:chainId` (a divergence's evidence): one revision by row id. */
  readonly chainId = signal<string>('');
  asOf: string | null = null;
  readonly state = signal<PanelState<ExecutionChainDetail>>(IDLE);
  readonly stale = signal<string | null>(null);
  readonly loading = signal(false);
  readonly st = computed(() => {
    const s = this.state();
    return s.status === 'loading' && !s.data ? null : eiStatus(s);
  });
  private readonly chain = computed<ExecutionChain | null>(() => this.state().data?.chain ?? null);
  readonly unit = this.prefs.units;
  readonly unitName = computed(() => unitWord(this.unit()));
  private readonly dark = computed(() => this.theme.theme() === 'dark');

  /** The unit actually drawn: price units when this chain did not send pip size / R per unit. */
  readonly chartUnit = computed<EiUnit>(() => {
    const c = this.chain();
    return c ? inUnit(1, this.unit(), c.pipSize, c.riskPerUnit).unit : this.unit();
  });
  readonly chartUnitName = computed(() => {
    const fell = this.chartUnit() !== this.unit();
    return unitWord(this.chartUnit()) + (fell ? ` (${unitWord(this.unit())} not sent)` : '');
  });

  readonly stages = computed(() => (this.chain() ? stageRows(this.chain()!) : []));
  readonly delays = computed(() => (this.chain() ? delayRows(this.chain()!) : []));
  readonly realisedCheck = computed(() => chainSumCheck(this.chain()?.realised ?? null));
  readonly hypothetical = computed(() => (this.chain() ? hypotheticalOf(this.chain()!) : null));
  readonly flags = computed(() => stringsOf(this.chain()?.flags));
  readonly unknowns = computed(() => stringsOf(this.chain()?.unknowns));
  readonly points = computed(() => (this.chain() ? timelinePoints(this.chain()!) : []));
  readonly unknownStages = computed(() =>
    this.points()
      .filter((p) => p.ms === null)
      .map((p) => p.label),
  );
  readonly eaSignalAt = computed(() => {
    const k = this.chain()?.clocks;
    return isObj(k) && typeof k['eaSignalReceivedAtUtc'] === 'string'
      ? (k['eaSignalReceivedAtUtc'] as string)
      : null;
  });
  readonly eaDwellMs = computed(() => {
    const k = this.chain()?.clocks;
    return isObj(k) && typeof k['eaQueueDwellMs'] === 'number'
      ? (k['eaQueueDwellMs'] as number)
      : null;
  });

  readonly newerRevision = computed<number | null>(() => {
    const d = this.state().data;
    if (!d) return null;
    const newest = Math.max(...d.revisions.map((r) => r.revision), d.chain.revision);
    return newest > d.chain.revision ? newest : null;
  });

  readonly venueWord = computed(() => (this.chain()?.isPaperAccount ? 'paper' : 'live'));
  readonly decompositionParams = computed(() => {
    const c = this.chain();
    return c && c.strategyId ? decompositionLink(c.strategyId, c.symbol, c.isPaperAccount) : {};
  });
  readonly chainsParams = computed(() => {
    const c = this.chain();
    return c ? chainsLink(c.strategyId, c.symbol, venueOfPaper(c.isPaperAccount)) : {};
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const c = this.chain();
    if (!c) return [];
    return [
      ...(c.strategyId
        ? [{ kind: 'Strategy', label: `#${c.strategyId}`, route: ['/strategies', c.strategyId] }]
        : []),
      { kind: 'Order', label: `#${c.orderId}`, route: ['/orders', c.orderId] },
      { kind: 'Chain', label: `revision ${c.revision}` },
    ];
  });

  readonly eyebrow = computed(() => {
    const c = this.chain();
    return c ? `Execution chain · order #${c.orderId} · revision ${c.revision}` : 'Execution chain';
  });

  readonly title = computed(() => {
    const c = this.chain();
    if (!c) return 'Execution chain';
    const name = `${c.symbol} ${c.side} · ${c.executionType}`;
    return this.chainId() ? `Chain revision #${this.chainId()} · ${name}` : name;
  });

  readonly facts = computed<RkFact[]>(() => {
    const c = this.chain();
    if (!c) return [];
    return [
      c.strategyId
        ? {
            label: 'Strategy',
            value: `Strategy #${c.strategyId}`,
            route: ['/strategies', c.strategyId],
          }
        : { label: 'Strategy', value: null, empty: 'no strategy (manual / venue order)' },
      {
        label: 'Account',
        value: `Account #${c.tradingAccountId}`,
        route: ['/trading-accounts', c.tradingAccountId],
        aside: c.isPaperAccount ? 'paper' : 'live',
      },
      c.tradeSignalId
        ? {
            label: 'Signal',
            value: `Signal #${c.tradeSignalId}`,
            route: ['/trade-signals', c.tradeSignalId],
          }
        : { label: 'Signal', value: null, empty: 'none' },
      {
        label: 'Lots',
        value: `${num(c.filledLots)} filled of ${num(c.requestedLots)} requested`,
        aside: `${c.fillCount} ${c.fillCount === 1 ? 'deal' : 'deals'} · ${c.requoteCount} ${c.requoteCount === 1 ? 'requote' : 'requotes'}`,
      },
      {
        label: 'Broker',
        value: c.rejectionReason ?? (c.brokerRetcode !== null ? 'accepted' : null),
        aside: c.brokerRetcode !== null ? `retcode ${c.brokerRetcode}` : undefined,
        empty: 'no broker answer recorded',
      },
      {
        label: 'Opportunity',
        value: c.opportunityId,
        mono: true,
        aside: c.opportunityRecordId ? `record #${c.opportunityRecordId}` : undefined,
      },
      {
        label: 'Cost model (research assumption)',
        value: c.costModelKey,
        mono: true,
        empty: 'no cost model',
      },
      c.evidenceBacktestRunId
        ? {
            label: 'Evidence backtest',
            value: `Backtest #${c.evidenceBacktestRunId}`,
            route: ['/backtests', c.evidenceBacktestRunId],
          }
        : { label: 'Evidence backtest', value: null, empty: 'none' },
      {
        label: 'Assumed latency',
        value: c.assumedLatencyMs !== null ? msText(c.assumedLatencyMs) : null,
        empty: 'unknown',
      },
    ];
  });

  private conv(v: number | null | undefined) {
    const c = this.chain()!;
    return inUnit(v, this.unit(), c.pipSize, c.riskPerUnit);
  }

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.chain();
    if (!c) return [];
    const u = (cc: CostComponents | null, signed = false) => {
      if (!cc) return 'no fill';
      const x = this.conv(cc.total);
      return x.value === null ? 'unknown' : unitNumber(x.value, x.unit, { signed });
    };
    const known = this.points().filter((p) => p.ms !== null).length;
    const unitName = unitWord(this.chartUnit());
    return [
      { label: 'Decision → fill', value: msText(c.decisionToFillMs), caption: 'from the engine' },
      {
        label: 'Decision quote age',
        value: msText(c.decisionQuoteAgeMs),
        caption: 'quote before the decision',
      },
      {
        label: 'Realised cost',
        value: u(c.realised),
        unit: c.realised ? `${unitName} / unit` : undefined,
      },
      {
        label: 'Assumed cost',
        value: u(c.assumed),
        unit: c.assumed ? `${unitName} / unit` : undefined,
      },
      {
        label: 'Excess',
        value: u(c.excess, true),
        unit: c.excess ? unitName : undefined,
        caption: 'realised − assumed',
      },
      {
        label: 'Stages known',
        value: `${known} of ${this.points().length}`,
        tone: known < this.points().length ? 'hidden' : undefined,
        caption:
          known < this.points().length ? `${this.unknownStages().join(', ')} unknown` : 'all known',
      },
    ];
  });

  readonly clockNote = computed(() => {
    const lanes = [
      ...new Set(
        this.points()
          .filter((p) => p.ms !== null)
          .map((p) => p.lane),
      ),
    ];
    return lanes.length
      ? `Lanes = clocks: ${lanes.join(' · ')}. Cross-clock gaps can carry skew.`
      : null;
  });

  readonly timelineOptions = computed(() => {
    const pts = this.points();
    if (!pts.some((p) => p.ms !== null)) return {};
    return rkStyleChart(stageTimelineChart(pts, this.dark()), this.dark());
  });

  readonly timelineTable = computed<RkChartTable>(() => ({
    columns: ['Stage', 'Clock', 'Time (UTC)', 'Since decision'],
    rows: this.points().map((p) => [
      p.label,
      p.lane,
      p.atUtc ? utcStamp(p.atUtc) : 'unknown',
      msText(p.ms),
    ]),
  }));

  private componentOf(cc: CostComponents | null, key: ComponentKey): number | null | 'na' {
    if (!cc) return null;
    const v = cc[key];
    if (v !== null && v !== undefined) return v;
    return (cc.notApplicable ?? []).map((x) => x.toLowerCase()).includes(key) ? 'na' : null;
  }

  private cell(cc: CostComponents | null, key: ComponentKey, signed = false): string {
    if (!cc) return 'no fill';
    const v = this.componentOf(cc, key);
    if (v === 'na') return 'not applicable';
    const x = this.conv(v);
    return x.value === null ? 'unknown' : unitNumber(x.value, x.unit, { signed });
  }

  readonly costRows = computed(() => {
    const c = this.chain();
    if (!c) return [];
    this.unit(); // re-read on a unit change
    return STEP_KEYS.map((key) => {
      const p = this.componentOf(c.realised, key);
      return {
        key,
        label: COMPONENT_LABEL[key],
        realised: this.cell(c.realised, key),
        assumed: this.cell(c.assumed, key),
        excess: this.cell(c.excess, key, true),
        price: !c.realised
          ? 'no fill'
          : p === 'na'
            ? 'not applicable'
            : p === null
              ? 'unknown'
              : String(p),
      };
    });
  });

  readonly totals = computed(() => {
    const c = this.chain();
    this.unit();
    const t = (cc: CostComponents | null | undefined, signed = false) => {
      if (!cc) return 'no fill';
      const x = this.conv(cc.total);
      return x.value === null ? 'unknown' : unitNumber(x.value, x.unit, { signed });
    };
    return c
      ? { realised: t(c.realised), assumed: t(c.assumed), excess: t(c.excess, true) }
      : { realised: '—', assumed: '—', excess: '—' };
  });

  readonly costSteps = computed<WaterfallStep[]>(() => {
    const c = this.chain();
    if (!c || !c.realised) return [];
    const steps: WaterfallStep[] = STEP_KEYS.map((key) => {
      const v = this.componentOf(c.realised, key);
      const label = COMPONENT_LABEL[key];
      if (v === 'na')
        return { name: label, value: null, kind: 'step', notApplicable: true, text: 'n/a' };
      const x = this.conv(v);
      return {
        name: label,
        value: x.value,
        kind: 'step',
        slot: COMPONENT_SLOT[label],
        text: x.value === null ? 'unknown' : unitText(x, { signed: true }),
      };
    });
    const total = this.conv(c.realised.total);
    steps.push({
      name: total.value === null ? 'Total unknown' : 'Realised total',
      value: total.value,
      kind: 'end',
      text: total.value === null ? 'unknown' : unitText(total),
    });
    return steps;
  });

  readonly costOptions = computed(() => {
    const c = this.chain();
    const steps = this.costSteps();
    if (!c || !steps.some((s) => s.value !== null)) return {};
    const assumed = this.conv(c.assumed?.total);
    return rkStyleChart(
      waterfallChart(steps, this.dark(), {
        value: assumed.value,
        label: assumed.value === null ? '' : `assumed ${unitText(assumed)}`,
      }),
      this.dark(),
    );
  });

  readonly costTable = computed<RkChartTable>(() => {
    const u = unitWord(this.chartUnit());
    return {
      columns: ['Step', `Realised (${u})`, `Assumed (${u})`, `Excess (${u})`],
      rows: this.costRows().map((r) => [r.label, r.realised, r.assumed, r.excess]),
    };
  });

  ngOnInit(): void {
    const snap = this.route.snapshot;
    this.orderId.set(snap.paramMap.get('orderId') ?? '');
    this.chainId.set(snap.paramMap.get('chainId') ?? '');
    this.asOf = snap.queryParamMap.get('asOf');
    this.load();
    // A revision link changes only `?asOf=` on the same route: re-read the chain as of that instant.
    const qp = this.route.queryParamMap?.subscribe?.((m) => {
      const next = m.get('asOf');
      if (next !== this.asOf) {
        this.asOf = next;
        this.load();
      }
    });
    if (qp) this.destroyRef.onDestroy(() => qp.unsubscribe());
    if (this.activity) {
      const sub = this.activity
        .changes('chains')
        .subscribe(() => !this.loading() && !this.asOf && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'unknown';
  }

  backToNow(): void {
    const c = this.chain();
    if (this.chainId() && c) {
      void this.router.navigate([this.area, 'chains', c.orderId]);
      return;
    }
    void this.router
      .navigate([], { queryParams: { asOf: null }, replaceUrl: true })
      .catch(() => undefined);
  }

  load(quiet = false): void {
    const byId = !!this.chainId();
    const id = positiveId(byId ? this.chainId() : this.orderId());
    if (id === null) {
      this.state.set({
        status: 'notFound',
        data: null,
        message: byId ? 'No such chain id.' : 'No such order id.',
      });
      return;
    }
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    const settle = (next: PanelState<ExecutionChainDetail>) => {
      this.loading.set(false);
      const k = keepOnQuietFailure(prev, next, quiet);
      this.state.set(k.state);
      this.stale.set(k.stale);
    };
    (byId ? this.api.chainById(id, this.asOf) : this.api.chain(id, this.asOf)).subscribe({
      next: (r) => settle(envelopeState(r, 'The chain could not be read.')),
      error: (e) => settle(failureState(e, 'The chain could not be read.')),
    });
  }
}
