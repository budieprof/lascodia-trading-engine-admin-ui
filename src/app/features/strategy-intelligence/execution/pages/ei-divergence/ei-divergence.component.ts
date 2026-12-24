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
  utcStamp,
  type RkChartTable,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import {
  EiDecompositionComponent,
  type DecompositionInput,
} from '../../components/ei-decomposition/ei-decomposition.component';
import { EiRouteCardComponent } from '../../components/ei-route-card/ei-route-card.component';
import { historyChart, type HistoryPoint } from '../../model/execution-charts';
import {
  CLASS_LABEL,
  EXECUTION_AREA,
  RI_QUESTION,
  barSourceText,
  divergenceDocument,
  evidenceOf,
  pctText,
  routeAbsence,
  stringsOf,
} from '../../model/execution-logic';
import {
  chainsLink,
  classState,
  decompositionLink,
  divergencePerFill,
  eiStatus,
  keepOnQuietFailure,
  msText,
  persistenceText,
  unitNumber,
  unitWord,
  venueOfPaper,
  venueState,
} from '../../model/execution-view';
import { MARKET_LINK_AREA, divergenceMarketLinks } from '../../../market/model/market-links';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import type { ExecutionDivergence, ExecutionDivergenceDetail } from '../../types/execution.types';

/**
 * One divergence analysis (`GET divergences/{id}`, smx.read): why it was classed as it was — the decomposition with the
 * verdict reconciled against the bars THAT analysis used (and the engine floor), the excess bridge, the exact
 * reconciliation and the hypothetical rates — the evidence (every comparable fill's order chain and the chain revisions
 * as the analysis read them), the history of the same strategy × symbol × venue (`divergences/list`, filtered to the
 * venue by the engine's `venue` filter), and where it went in research (the route card, or hidden / not routed from `routeState`).
 * Re-reads on `execution.*` tickles.
 */
@Component({
  selector: 'app-ei-divergence',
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
    EiDecompositionComponent,
    EiRouteCardComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  template: `
    @if (state().status === 'loading' && !state().data) {
      <rk-skeleton shape="kpis" [count]="8" label="Loading the divergence…" />
      <rk-skeleton shape="chart" />
    }
    <rk-state
      [status]="st()"
      [message]="state().message"
      emptyText="No such divergence."
      permission="smx.read"
      (retry)="load()"
    />
    @if (state().data; as d) {
      @let v = d.divergence;
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="eyebrow()"
        [title]="
          'Strategy #' +
          v.strategyId +
          ' · ' +
          v.symbol +
          ' · ' +
          (v.isPaperAccount ? 'Paper' : 'Live')
        "
        [lede]="v.reason"
        [facts]="facts()"
        [factColumns]="3"
        [kpis]="kpis()"
        kpiLabel="The analysis in figures"
        [asOf]="v.knownAtUtc"
        [source]="'analysis recorded (stored, not live) · analyser v' + v.analyzerVersion"
        [rail]="true"
        railLabel="Related records and provenance"
        testId="ei-dd-summary"
      >
        <ng-container rkStatus>
          <rk-chip [state]="cls()" />
          <rk-chip [state]="v.material ? materialYes : materialNo" />
          <rk-chip [state]="persistentChip()" />
          <rk-chip [state]="venue$(v.isPaperAccount)" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'strategy']"
            [queryParams]="decomposeParams()"
            data-testid="ei-dd-decompose"
            >Decompose now</a
          >
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'replay']"
            [queryParams]="replayParams()"
            data-testid="ei-dd-replay"
            >Replay costs</a
          >
        </ng-container>
        @if (stale()) {
          <p class="stale" rkNotice role="status">
            Could not refresh — showing the last answer. {{ stale() }}
          </p>
        }

        <app-ei-decomposition [data]="input()!" />

        <rk-mini-chart
          title="Excess over the assumption, analysis by analysis"
          unit="% excess (realised − assumed) / assumed"
          [note]="historyNote()"
          [options]="historyOptions()"
          [table]="historyTable()"
          [loading]="history().status === 'loading'"
          height="180px"
          [emptyMessage]="historyEmpty()"
          testId="ei-dd-history"
        />

        <rk-section
          title="Evidence"
          [hint]="evidenceHint()"
          [count]="evidence().chainOrderIds.length || evidence().chainIds.length"
          countNoun="chains"
          testId="ei-dd-chains"
        >
          <div class="pair">
            @if (evidence().chainOrderIds.length) {
              <div
                class="rk-table-wrap short"
                tabindex="0"
                role="region"
                aria-label="Comparable fills by order table"
              >
                <table class="rk-table rk-table--compact">
                  <caption>
                    Comparable fills, by order (the order's chain as known when the analysis ran)
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Order chain</th>
                      <th scope="col">Order</th>
                    </tr>
                  </thead>
                  <tbody data-testid="ei-dd-chain-orders">
                    @for (o of evidence().chainOrderIds; track o) {
                      <tr>
                        <td>
                          <a
                            class="link"
                            [routerLink]="[area, 'chains', o]"
                            [queryParams]="{ asOf: v.knownAtUtc }"
                            >order #{{ o }}</a
                          >
                        </td>
                        <td>
                          <a class="link" [routerLink]="['/orders', o]">Open order {{ o }}</a>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (evidence().chainIds.length) {
              <div
                class="rk-table-wrap short"
                tabindex="0"
                role="region"
                aria-label="Chain revisions table"
              >
                <table class="rk-table rk-table--compact">
                  <caption>
                    Chain revisions as the analysis read them
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Chain revision</th>
                    </tr>
                  </thead>
                  <tbody data-testid="ei-dd-chain-revisions">
                    @for (c of evidence().chainIds; track c) {
                      <tr>
                        <td>
                          <a
                            class="link"
                            [routerLink]="[area, 'chains', 'by-id', c]"
                            [queryParams]="{ asOf: v.knownAtUtc }"
                            >revision #{{ c }}</a
                          >
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
          @if (!evidence().chainOrderIds.length && !evidence().chainIds.length) {
            <p class="hint">The analysis did not record its chains.</p>
          }
        </rk-section>

        <rk-section title="Route to research" testId="ei-dd-route">
          @if (d.route; as r) {
            <app-ei-route-card [route]="r" />
          } @else if (absence(); as a) {
            <p class="chips" [attr.data-testid]="'ei-dd-route-' + a.kind">
              <rk-chip [state]="a.kind === 'hidden' ? hiddenChip : noneChip" />
              <span>{{ a.text }}</span>
            </p>
          }
        </rk-section>

        <ng-container rkRail>
          <rk-section title="Related records">
            <ul class="rail-list">
              <li>
                <span class="k">Strategy</span
                ><a class="link" [routerLink]="['/strategies', v.strategyId]"
                  >Strategy #{{ v.strategyId }}</a
                >
              </li>
              <li>
                <span class="k">Dossier</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/dossier/strategies', v.strategyId]"
                  >Strategy dossier (SX-4)</a
                >
              </li>
              <li>
                <span class="k">Investigations</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/investigations/strategies', v.strategyId]"
                  >Stitched timeline (SX-6)</a
                >
              </li>
              <li>
                <span class="k">Chains</span
                ><a class="link" [routerLink]="[area, 'chains']" [queryParams]="chainsParams()"
                  >{{ v.symbol }} {{ v.isPaperAccount ? 'paper' : 'live' }} chains</a
                >
              </li>
              <li>
                <span class="k">Other analyses</span
                ><a
                  class="link"
                  [routerLink]="[area, 'divergences']"
                  [queryParams]="{ strategyId: v.strategyId, symbol: v.symbol, latestOnly: false }"
                  >Every analysis of {{ v.symbol }}</a
                >
              </li>
              <li>
                <span class="k">Decompose</span
                ><a class="link" [routerLink]="[area, 'strategy']" [queryParams]="decomposeParams()"
                  >Now, same window</a
                >
              </li>
              <li>
                <span class="k">Replay</span
                ><a class="link" [routerLink]="[area, 'replay']" [queryParams]="replayParams()"
                  >Replay these costs</a
                >
              </li>
              @for (l of marketLinks(); track l.testId) {
                <li>
                  <span class="k">{{ l.kind }}</span><a
                    class="link"
                    [routerLink]="l.route"
                    [queryParams]="l.queryParams"
                    [attr.data-testid]="l.testId"
                    >{{ l.label }}</a
                  >
                  @if (l.note) {
                    <span class="approx" [attr.data-testid]="l.testId + '-note'">{{ l.note }}</span>
                  }
                </li>
              }
              @if (d.route?.researchQuestionId; as q) {
                <li>
                  <span class="k">RI question</span
                  ><a class="link" [routerLink]="[question, q]">Question #{{ q }}</a>
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance">
            <p class="chips">
              <rk-chip kind="fact" key="analysis" [label]="'#' + v.id" />
              <rk-chip kind="fact" key="analyser" [label]="'v' + v.analyzerVersion" />
              <rk-chip kind="fact" key="known" [label]="stamp(v.knownAtUtc)" />
              <rk-chip kind="fact" key="bars" [label]="barsSource()" />
            </p>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class EiDivergencePageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService);
  private readonly prefs = inject(ExecutionPrefsService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly question = RI_QUESTION;
  readonly venue$ = venueState;
  readonly materialYes: RkState = { tone: 'warn', label: 'material' };
  readonly materialNo: RkState = { tone: 'neutral', label: 'not material' };
  readonly persistentYes: RkState = { tone: 'info', label: 'persistent' };
  readonly persistentNo: RkState = { tone: 'neutral', label: 'not persistent' };
  /** The engine's flag, with which bar decided it (`persistence.decidedBy`) as the hint; "not recorded" on an older row. */
  readonly persistentChip = computed<RkState>(() => {
    const v = this.dv();
    if (!v) return this.persistentNo;
    const w = persistenceText(v.persistence);
    const base = v.persistent ? this.persistentYes : this.persistentNo;
    return {
      ...base,
      hint: w
        ? `${w.decided}: ${w.detail}`
        : 'Which bar decided it: not recorded with this analysis.',
    };
  });
  readonly hiddenChip: RkState = { tone: 'hidden', label: 'Hidden from you or does not exist' };
  readonly noneChip: RkState = { tone: 'neutral', label: 'Not routed' };
  readonly id = signal('');
  readonly state = signal<PanelState<ExecutionDivergenceDetail>>(IDLE);
  readonly history = signal<PanelState<ExecutionDivergence[]>>(IDLE);
  readonly stale = signal<string | null>(null);
  readonly loading = signal(false);
  readonly st = computed(() => {
    const s = this.state();
    return s.status === 'loading' && !s.data ? null : eiStatus(s);
  });
  private readonly dv = computed(() => this.state().data?.divergence ?? null);
  private readonly auth = inject(AuthService);
  /**
   * SX-2 for this divergence, as known when the analysis ran (`knownAtUtc`, like the chain links). Gaps round 2: the
   * divergence names its chains' trading account, trade signal and regime `classificationKey` when every chain shares one,
   * so the regime link is EXACT (the record by its key, filtered by account and signal) and comparisons take the account.
   * Only without a single key does it fall back to the strategy's labels over the analysed window — and the note says so
   * and why (several, none, or not sent). Only for a person who can open the market area.
   */
  readonly marketLinks = computed(() => {
    const v = this.dv();
    if (!v || !this.auth.canSeePath(MARKET_LINK_AREA)) return [];
    return divergenceMarketLinks(v, 'ei-dv-market');
  });
  private readonly dark = computed(() => this.theme.theme() === 'dark');
  readonly cls = computed(() => classState(this.dv()?.classification));
  readonly absence = computed(() => {
    const d = this.state().data;
    return d ? routeAbsence(d.divergence, d.route) : null;
  });
  readonly evidence = computed(() => {
    const d = this.dv();
    return d
      ? evidenceOf(d)
      : {
          chainIds: [],
          chainOrderIds: [],
          costModelKeys: [],
          fills: null,
          comparableFills: null,
          medianDecisionToSubmitMs: null,
          assumedLatencyMs: null,
          thresholds: null,
        };
  });
  readonly input = computed<DecompositionInput | null>(() => {
    const v = this.dv();
    if (!v) return null;
    const doc = divergenceDocument(v);
    return {
      classification: String(v.classification),
      dominant: v.dominantComponent ? String(v.dominantComponent) : null,
      material: v.material,
      persistent: v.persistent,
      excessRatio: v.excessRatio,
      // the stored row's `fills` ARE the comparable fills (the DTO says so); all fills come from its evidence
      comparableFills: v.fills,
      sessions: v.sessions,
      decisions: v.decisions,
      realisedCostPerFill: v.realisedCostPerFill,
      assumedCostPerFill: v.assumedCostPerFill,
      components: doc.components,
      rates: doc.rates,
      feedFlaggedExcessShare: doc.feedFlaggedExcessShare,
      exactlyReconciled: doc.exactlyReconciled,
      reason: v.reason,
      limitations: stringsOf(v.limitations),
      thresholds: this.evidence().thresholds,
      pipSize: v.pipSize ?? null,
      persistence: v.persistence ?? null,
    };
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const v = d.divergence;
    const out: RkCrumb[] = [
      { kind: 'Strategy', label: `#${v.strategyId}`, route: ['/strategies', v.strategyId] },
      {
        kind: 'Dossier',
        label: `#${v.strategyId}`,
        route: ['/strategy-intelligence/dossier/strategies', v.strategyId],
      },
      { kind: 'Divergence', label: `#${v.id}` },
    ];
    if (d.route?.researchQuestionId)
      out.push({
        kind: 'RI question',
        label: `#${d.route.researchQuestionId}`,
        route: [RI_QUESTION, d.route.researchQuestionId],
      });
    else if (this.absence()?.kind === 'hidden')
      out.push({ kind: 'Route', label: '', withheld: true });
    return out;
  });

  readonly eyebrow = computed(() => {
    const v = this.dv();
    return v
      ? `Divergence #${v.id} · analyser v${v.analyzerVersion} · window ${utcStamp(v.windowFromUtc, false)} – ${utcStamp(v.windowToUtc, false)}`
      : 'Divergence';
  });

  readonly barsSource = computed(() => {
    const b = this.evidence().thresholds;
    if (!b) return 'not recorded';
    const s = new Set([b.excess.source, b.fills.source, b.sessions.source].map(barSourceText));
    return [...s].join(' / ');
  });

  readonly facts = computed<RkFact[]>(() => {
    const v = this.dv();
    if (!v) return [];
    const e = this.evidence();
    return [
      {
        label: 'Window (UTC)',
        value: `${utcStamp(v.windowFromUtc, false)} – ${utcStamp(v.windowToUtc, false)}`,
      },
      {
        label: 'Cost models',
        value: e.costModelKeys.join(', ') || null,
        mono: true,
        empty: 'none recorded',
      },
      {
        label: 'Latency (decision → submission)',
        value: `median ${msText(e.medianDecisionToSubmitMs)}`,
        aside: `assumed ${e.assumedLatencyMs !== null ? msText(e.assumedLatencyMs) : 'unknown'}`,
      },
      { label: 'Known', value: utcStamp(v.knownAtUtc), aside: `analyser v${v.analyzerVersion}` },
      { label: 'Bars from', value: this.barsSource() },
      { label: 'Class', value: CLASS_LABEL[String(v.classification)] ?? String(v.classification) },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const v = this.dv();
    if (!v) return [];
    const u = this.prefs.units();
    const r = divergencePerFill(v, 'realised', u);
    const a = divergencePerFill(v, 'assumed', u);
    const e = this.evidence();
    return [
      { label: 'Excess over the assumption', value: pctText(v.excessRatio) },
      {
        label: 'Realised / fill',
        value: unitNumber(r.value, r.unit),
        unit: unitWord(r.unit),
        caption: r.fellBack ? `${unitWord(u)} not sent` : undefined,
      },
      {
        label: 'Assumed / fill',
        value: unitNumber(a.value, a.unit),
        unit: unitWord(a.unit),
        caption: a.fellBack ? `${unitWord(u)} not sent` : undefined,
      },
      { label: 'Decisions', value: num(v.decisions), caption: 'in the window' },
      {
        label: 'Fills',
        value: e.fills !== null ? num(e.fills) : null,
        caption: e.fills !== null ? 'all fills in the window' : 'not recorded',
      },
      {
        label: 'Comparable fills',
        value: num(v.fills),
        caption: 'every component known on both sides',
      },
      { label: 'Sessions', value: num(v.sessions), caption: 'FX trading days, New York 17:00' },
      {
        label: 'Rejections',
        value: num(v.rejections),
        caption: `${num(v.partialFills)} partial ${v.partialFills === 1 ? 'fill' : 'fills'} · hypothetical`,
      },
    ];
  });

  readonly evidenceHint = computed(() => {
    const e = this.evidence();
    return e.fills !== null && e.comparableFills !== null
      ? `${num(e.comparableFills)} comparable of ${num(e.fills)} fills; each order's chain and each chain revision as the analysis read it.`
      : "Each order's chain and each chain revision as the analysis read it.";
  });

  readonly decomposeParams = computed(() => {
    const v = this.dv();
    return v
      ? decompositionLink(v.strategyId, v.symbol, v.isPaperAccount, {
          from: v.windowFromUtc,
          to: v.windowToUtc,
        })
      : {};
  });
  readonly replayParams = computed(() => {
    const v = this.dv();
    return v
      ? { strategyId: v.strategyId, symbol: v.symbol, from: v.windowFromUtc, to: v.windowToUtc }
      : {};
  });
  readonly chainsParams = computed(() => {
    const v = this.dv();
    return v ? chainsLink(v.strategyId, v.symbol, venueOfPaper(v.isPaperAccount)) : {};
  });

  /** The same strategy × symbol, this venue only (the engine's `venue` filter), oldest first. */
  readonly historyPoints = computed<HistoryPoint[]>(() => {
    const v = this.dv();
    const rows = this.history().data ?? [];
    if (!v) return [];
    return rows
      .map((r) => ({
        id: r.id,
        at: r.knownAtUtc,
        pct: r.excessRatio === null ? null : Math.round(r.excessRatio * 1000) / 10,
        label: `${CLASS_LABEL[String(r.classification)] ?? r.classification} · ${pctText(r.excessRatio)}`,
        current: r.id === v.id,
      }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  });

  readonly historyOptions = computed(() => {
    const pts = this.historyPoints();
    if (pts.length < 2) return {};
    const bar = this.evidence().thresholds?.excess.value;
    return rkStyleChart(
      historyChart(pts, bar !== undefined ? Math.round(bar * 1000) / 10 : null, this.dark()),
      this.dark(),
    );
  });

  readonly historyTable = computed<RkChartTable>(() => ({
    columns: ['Analysis', 'Known (UTC)', 'Excess (%)'],
    rows: this.historyPoints().map((p) => [
      `#${p.id}${p.current ? ' (this one)' : ''}`,
      utcStamp(p.at),
      p.pct === null ? 'unknown' : `${num(p.pct, 1)} %`,
    ]),
  }));

  readonly historyEmpty = computed(() => {
    const h = this.history();
    if (h.status === 'error' || h.status === 'forbidden')
      return `Could not read the other analyses: ${h.message ?? ''}`;
    return 'Only one analysis for this strategy, symbol and venue.';
  });

  readonly historyNote = computed(() => {
    const v = this.dv();
    return v
      ? `Every stored analysis of strategy #${v.strategyId} on ${v.symbol}, ${v.isPaperAccount ? 'paper' : 'live'} only, up to 50. Dashed: this analysis's bar.`
      : null;
  });

  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'unknown';
  }

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('divergences')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such divergence id.' });
      return;
    }
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    this.api.divergence(id).subscribe({
      next: (r) => this.settle(prev, envelopeState(r, 'The divergence could not be read.'), quiet),
      error: (e) => this.settle(prev, failureState(e, 'The divergence could not be read.'), quiet),
    });
  }

  private settle(
    prev: PanelState<ExecutionDivergenceDetail>,
    next: PanelState<ExecutionDivergenceDetail>,
    quiet: boolean,
  ): void {
    this.loading.set(false);
    const k = keepOnQuietFailure(prev, next, quiet);
    this.state.set(k.state);
    this.stale.set(k.stale);
    if (next.status === 'ready' && next.data) this.loadHistory(next.data.divergence);
  }

  private loadHistory(v: ExecutionDivergence): void {
    if (this.history().status !== 'ready') this.history.set(LOADING);
    this.api
      .divergences({
        strategyId: v.strategyId,
        symbol: v.symbol,
        latestOnly: null,
        venue: v.isPaperAccount ? 'paper' : 'live',
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(
            r,
            'The engine refused the other analyses.',
            (d) => !d?.data?.length,
          );
          this.history.set({ status: s.status, data: s.data?.data ?? null, message: s.message });
        },
        error: (e) => this.history.set(failureState(e, 'Could not read the other analyses.')),
      });
  }
}
