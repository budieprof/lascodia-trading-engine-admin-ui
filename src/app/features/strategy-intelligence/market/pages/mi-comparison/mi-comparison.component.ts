import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RK_TONES,
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  money,
  num,
  progressState,
  shortSha,
  signed,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import { MiRegimeChipComponent } from '../../components/mi-regime-chip/mi-regime-chip.component';
import { delayLine, episodeBars, intervalForest } from '../../model/market-charts';
import {
  MARKET_AREA,
  RI_PROGRAMMES,
  allowedRows,
  awareModeText,
  comparisonSubject,
  isActive,
  isReclassification,
  labelSourceText,
  pct,
  strategyLabel,
  verdictText,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { VisiblePoll } from '../../services/market-poll';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import type { RegimeComparison, RegimeComparisonResult } from '../../types/market.types';

/**
 * One comparison (`GET regime-comparisons/{id}?asOf` — as it stood then: not finished → Queued / Running, no result;
 * gap G2): after switching costs, did knowing the regime help, by how
 * much and with what uncertainty, and does the answer survive delay, reversals and dropping one episode? Every figure is
 * the engine's `result` (the difference included); money is in `frozenTerms.currency`. Queued / Running polls every
 * 10 s while the tab is visible. No interval → "no interval: <reason>", never a zero-width bar.
 */
@Component({
  selector: 'app-mi-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiLimitsComponent,
    MiOffNoticeComponent,
    MiRegimeChipComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    @if (state().status === 'loading' || state().status === 'idle') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the comparison…" />
        <rk-skeleton shape="chart" />
      </div>
    } @else if (!state().data) {
      <div class="stack">
        <div class="toolbar">
          <h2 style="margin: 0; font-size: 16px">Regime comparison #{{ id() }}</h2>
          <app-refresh-button (refresh)="load()" />
        </div>
        @if (state().status === 'notFound') {
          <rk-state
            status="hidden"
            [message]="
              asOf()
                ? 'Hidden from you, does not exist, or requested after the as-of you chose.'
                : 'Hidden from you or does not exist.'
            "
            data-testid="mi-cmp-hidden"
          />
        } @else {
          <rk-state
            [panel]="state()"
            permission="smx.read"
            why="reading a comparison needs it"
            (retry)="load()"
          />
        }
      </div>
    } @else {
      @let c = state().data!;
      <rk-page-shell
        [eyebrow]="
          'Regime comparison #' +
          c.id +
          ' · ' +
          mode(policyMode()) +
          ' · ' +
          day(c.windowFromUtc) +
          ' – ' +
          day(c.windowToUtc)
        "
        [title]="title()"
        [lede]="res()?.verdictReason ?? null"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="Aware vs blind at a glance"
        [asOf]="c.asOfUtc ?? undefined"
        [source]="'engine ' + (c.result?.engine ?? 'result') + ' · known at ' + stamp(c.knownAtUtc)"
        [rail]="true"
        railLabel="Related records and provenance"
        testId="mi-comparison"
        titleTestId="mi-comparison-title"
      >
        <ng-container rkStatus>
          <span data-testid="mi-comparison-status"><rk-chip [state]="status(c.status)" /></span>
          @if (res(); as r) {
            <rk-chip [state]="reconciled()" />
            <rk-chip
              kind="fact"
              key="terms"
              [label]="sha(r.frozenTermsDigest)"
              [mono]="true"
              [hint]="r.frozenTermsDigest"
            />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div rkNotice class="stack">
          <mi-off-notice subject="comparisons" />
          <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
          @if (active()) {
            <p class="notice" role="status" data-testid="mi-comparison-polling">
              ◆ {{ c.status }} — refreshing every 10 s while the tab is visible. The comparison
              worker runs up to 2 per minute while the module is on.
            </p>
          }
          @if (c.status === 'Failed') {
            <rk-state
              status="error"
              title="The comparison failed"
              [message]="c.error ?? 'The engine sent no reason.'"
              data-testid="mi-comparison-failed"
            />
          }
        </div>

        @if (res(); as r) {
          <rk-section title="Difference with uncertainty" testId="mi-comparison-interval">
            @if (forest(); as fc) {
              <rk-mini-chart
                title="Difference (aware after switching − blind)"
                [unit]="cur()"
                [note]="intervalNote()"
                [options]="fc.options"
                [table]="fc.table"
                height="130px"
              />
            } @else {
              <p class="muted" data-testid="mi-comparison-no-interval"
                >No interval: {{ r.verdictReason }}</p
              >
            }
            <p class="clock">
              Leave one episode out: {{ m(r.leaveOneOut.min) }} to {{ m(r.leaveOneOut.max) }} · sign
              flips {{ num(r.leaveOneOut.signFlips) }}
              @if (r.leaveOneOut.flippingEpisode) {
                · flips when <span class="mono">{{ r.leaveOneOut.flippingEpisode }}</span> is left
                out
              }
            </p>
          </rk-section>

          <rk-section
            title="Episodes"
            [count]="r.episodes.length"
            countNoun="episodes"
            testId="mi-comparison-episodes"
          >
            <rk-mini-chart
              title="Difference per episode"
              [unit]="cur()"
              [note]="
                'time order · blue = aware better, red = blind better · outlined = largest or sign-flipping · top share ' +
                pct(r.topEpisodeShare)
              "
              [options]="episodes().options"
              [table]="episodes().table"
              emptyMessage="No regime episodes in the window."
            />
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Episodes table">
              <table class="rk-table" data-testid="mi-comparison-episode-table">
                <caption class="sr-only">Every episode with its difference</caption>
                <thead>
                  <tr>
                    <th scope="col">Episode</th>
                    <th scope="col">From – to (UTC)</th>
                    <th scope="col" class="num">Opportunities</th>
                    <th scope="col" class="num">P&amp;L difference ({{ cur() }})</th>
                    <th scope="col" class="num">Switching cost ({{ cur() }})</th>
                    <th scope="col" class="num">Difference ({{ cur() }})</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of r.episodes; track e.key) {
                    <tr>
                      <th scope="row">
                        <mi-regime-chip [regime]="e.regime" size="sm" /> {{ e.symbol }}
                        {{ e.timeframe }}
                        @if (e.key === r.leaveOneOut.flippingEpisode) {
                          <rk-chip tone="warn" size="sm" label="flips the sign" />
                        }
                      </th>
                      <td
                        >{{ stamp(e.fromUtc).replace(' UTC', '') }} –
                        {{ e.toUtc ? stamp(e.toUtc).replace(' UTC', '') : 'open' }}</td
                      >
                      <td class="num">{{ num(e.opportunities) }}</td>
                      <td class="num">{{ sgn(e.pnlDifference) }}</td>
                      <td class="num">{{ n2(e.switchingCost) }}</td>
                      <td class="num">{{ sgn(e.difference) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>

          <div class="pair">
            <rk-section
              title="Delayed recognition"
              hint="The same aware policy acting 0 to 3 bars late."
              testId="mi-comparison-delay"
            >
              <rk-mini-chart
                title="Difference by recognition delay"
                [unit]="cur()"
                note="bars of delay after each classification"
                [options]="delay().options"
                [table]="delay().table"
                emptyMessage="No delay sensitivity was run."
              />
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Delayed recognition table"
              >
                <table class="rk-table">
                  <thead>
                    <tr>
                      <th scope="col" class="num">Delay (bars)</th>
                      <th scope="col" class="num">Aware net</th>
                      <th scope="col" class="num">Switching</th>
                      <th scope="col" class="num">After switching</th>
                      <th scope="col" class="num">Difference</th>
                      <th scope="col" class="num">Switches</th>
                      <th scope="col" class="num">Taken</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of r.delaySensitivity; track d.delayBars) {
                      <tr>
                        <td class="num">{{ d.delayBars }}</td>
                        <td class="num">{{ n2(d.awareNet) }}</td>
                        <td class="num">{{ n2(d.switchingCost) }}</td>
                        <td class="num">{{ n2(d.awareNetAfterSwitching) }}</td>
                        <td class="num">{{ sgn(d.difference) }}</td>
                        <td class="num">{{ num(d.switches) }}</td>
                        <td class="num">{{ num(d.taken) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
            <rk-section
              title="Rapid reversals"
              hint="Labels that reverted within 3 bars."
              testId="mi-comparison-reversals"
            >
              <rk-fact-grid [facts]="reversalFacts()" [columns]="2" />
            </rk-section>
          </div>

          <rk-section title="What was compared" testId="mi-comparison-compared">
            <rk-fact-grid [facts]="comparedFacts()" [columns]="4" />
            <h4 class="f" style="margin: 10px 0 4px">Where the labels came from</h4>
            <ul class="links" data-testid="mi-comparison-sources">
              @for (s of sources(); track s.key) {
                <li>
                  <span
                    >{{ s.text }}: <strong>{{ num(s.n) }}</strong> ({{ s.share }})</span
                  >
                  @if (s.reclass) {
                    <rk-chip tone="warn" size="sm" label="not what the strategy saw" />
                  }
                </li>
              }
            </ul>
            <p class="clock">{{ r.fillRule ?? 'fill rule not sent' }}</p>
          </rk-section>

          <rk-section title="Frozen policy and terms" testId="mi-comparison-policy">
            @if (allowed().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Allowed regimes table"
              >
                <table class="rk-table">
                  <thead
                    ><tr><th scope="col">Member</th><th scope="col">May trade in</th></tr></thead
                  >
                  <tbody>
                    @for (a of allowed(); track a.member) {
                      <tr>
                        <th scope="row">
                          @if (a.strategyId) {
                            <a
                              [routerLink]="['/strategies', a.strategyId]"
                              [attr.data-testid]="'mi-comparison-member-' + a.member"
                              >{{ memberName(a.member, a.strategyId) }}</a
                            >
                          }
                          <span class="mono muted"> {{ a.member }}</span>
                        </th>
                        <td
                          ><span class="chips">
                            @for (g of a.regimes; track g) {
                              <mi-regime-chip [regime]="g" size="sm" />
                            } @empty {
                              <span class="muted">no regime (always gated)</span>
                            }
                          </span></td
                        >
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="small" data-testid="mi-comparison-archetype"
                >The engine’s archetype gate (no explicit regimes named).</p
              >
            }
            <rk-fact-grid [facts]="policyFacts()" [columns]="4" />
          </rk-section>

          <rk-section title="Disclosures" testId="mi-comparison-disclosures">
            <ul class="hints">
              @for (d of r.disclosures; track $index) {
                <li
                  ><span aria-hidden="true">◆</span><span>{{ d }}</span></li
                >
              } @empty {
                <li class="muted">The engine disclosed nothing further.</li>
              }
            </ul>
            @if (r.frozenTerms.problems?.length) {
              <p class="notice warn"
                >Frozen-terms problems: {{ r.frozenTerms.problems!.join('; ') }}</p
              >
            }
          </rk-section>
        } @else if (c.status === 'Completed') {
          <rk-state
            status="error"
            message="The engine marked this comparison Completed but sent no result."
          />
        }

        <mi-limits [text]="store?.status()?.dataLimits" />

        <ng-container rkRail>
          <rk-section title="Related records">
            <ul class="links" data-testid="mi-comparison-links">
              @if (subject().route; as rt) {
                <li
                  ><span class="k">{{
                    subject().kind === 'account' ? 'Account' : 'Portfolio backtest'
                  }}</span
                  ><a [routerLink]="rt">{{ subject().label }}</a></li
                >
              }
              @if (c.tradingAccountId) {
                <li>
                  <span class="k">PI account</span
                  ><a
                    [routerLink]="[
                      '/portfolio-intelligence/accounts',
                      c.tradingAccountId,
                      'opportunities',
                    ]"
                    >Opportunity stream</a
                  >
                  ·
                  <a [routerLink]="['/portfolio-intelligence/accounts', c.tradingAccountId]"
                    >timeline</a
                  >
                  <span class="hint">needs portfolio.read</span>
                </li>
              }
              @if (c.strategyId) {
                <li
                  ><span class="k">Strategy</span
                  ><a [routerLink]="['/strategies', c.strategyId]">{{ sname() }}</a></li
                >
                <li
                  ><span class="k">SX-4 dossier</span
                  ><a [routerLink]="['/strategy-intelligence/dossier/strategies', c.strategyId]"
                    >Strategy dossier</a
                  ></li
                >
                <li
                  ><span class="k">SX-6 timeline</span
                  ><a
                    [routerLink]="[
                      '/strategy-intelligence/investigations/strategies',
                      c.strategyId,
                    ]"
                    >Investigation timeline</a
                  ></li
                >
                <li>
                  <span class="k">Regime labels</span
                  ><a
                    [routerLink]="[area, 'records']"
                    [queryParams]="{
                      strategyId: c.strategyId,
                      from: c.windowFromUtc,
                      to: c.windowToUtc,
                    }"
                    >Labels in this window</a
                  >
                </li>
              }
              <li
                ><span class="k">Research Intelligence</span
                ><a [routerLink]="[ri]">Market Intelligence programme (RI)</a
                ><span class="hint">needs intel.read</span></li
              >
            </ul>
          </rk-section>
          <rk-section title="What this means" hint="Read from this comparison only.">
            <ul class="hints" data-testid="mi-comparison-hints">
              @for (h of hints(); track $index) {
                <li
                  ><span aria-hidden="true">{{ glyph(h.tone) }}</span
                  ><span>{{ h.text }}</span></li
                >
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance">
            <div class="prov">
              <rk-chip
                kind="fact"
                key="engine"
                [label]="c.result?.engine ?? 'not sent'"
                [mono]="true"
              />
              <rk-chip kind="fact" key="by" [label]="c.requestedBy" [mono]="true" />
              <rk-chip kind="fact" key="requested" [label]="stamp(c.requestedAtUtc)" />
              <rk-chip
                kind="fact"
                key="completed"
                [label]="c.completedAtUtc ? stamp(c.completedAtUtc) : 'not yet'"
              />
              <rk-chip
                kind="fact"
                key="policy"
                [label]="sha(c.policyHash)"
                [mono]="true"
                [hint]="c.policyHash"
              />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class MiComparisonPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly theme = inject(ThemeService, { optional: true });
  private readonly router = inject(Router, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });
  private readonly poll = new VisiblePoll(() => this.load(true), inject(DestroyRef));

  readonly area = MARKET_AREA;
  readonly ri = RI_PROGRAMMES;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly pct = pct;
  readonly sha = shortSha;
  readonly status = progressState;
  readonly mode = awareModeText;
  day = (iso: string) => utcStamp(iso, false);
  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }

  readonly id = signal(0);
  readonly asOf = signal<string | null>(null);
  readonly state = signal<PanelState<RegimeComparison>>(IDLE);
  readonly loading = signal(false);
  readonly sname = computed(() => {
    const c = this.state().data;
    return c ? (strategyLabel(c.strategyId, c.strategyName, c.strategyNameState) ?? '') : '';
  });

  /** A policy member as the engine named it (`members`, gap G6). */
  memberName(key: string, id: number): string {
    const m = (this.state().data?.members ?? []).find((x) => x.key === key);
    return strategyLabel(id, m?.name, m?.state ?? null) ?? key;
  }

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('comparisons')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.asOf()) this.load(true);
      });
  }

  readonly res = computed<RegimeComparisonResult | null>(
    () => this.state().data?.result?.result ?? null,
  );
  readonly reconciled = computed<RkState>(() =>
    this.res()?.reconciled
      ? { tone: 'ok', label: 'Reconciled' }
      : {
          tone: 'warn',
          label: 'Not reconciled',
          hint: 'The engine did not reconcile the two paths.',
        },
  );
  readonly cur = computed(
    () => this.state().data?.currency ?? this.res()?.frozenTerms?.currency ?? 'account currency',
  );
  readonly active = computed(() => !this.asOf() && isActive(this.state().data?.status));
  readonly subject = computed(() =>
    comparisonSubject(
      this.state().data ?? { tradingAccountId: null, portfolioBacktestRunId: null },
    ),
  );
  private readonly dark = computed(() => this.theme?.theme() === 'dark');
  readonly policyMode = computed(
    () => this.state().data?.result?.frozenPolicy?.mode ?? this.state().data?.policy?.mode ?? null,
  );

  m(v: number | null | undefined): string {
    return money(v, this.res()?.frozenTerms?.currency ?? null);
  }
  n2(v: number | null | undefined): string {
    return num(v ?? null, 2);
  }
  sgn(v: number | null | undefined): string {
    return signed(v, '', 2);
  }

  readonly title = computed(() => {
    const c = this.state().data;
    if (!c) return '';
    if (c.status === 'Queued') return 'Queued — waiting for the comparison worker';
    if (c.status === 'Running') return 'Running';
    if (c.status === 'Failed') return 'Failed';
    return verdictText(c.verdict ?? this.res()?.verdict).label;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const c = this.state().data;
    if (!c) return [];
    const s = this.subject();
    const out: RkCrumb[] = [{ label: 'Comparisons', route: [MARKET_AREA, 'comparisons'] }];
    if (s.route)
      out.push({
        kind: s.kind === 'account' ? 'Account' : 'Portfolio backtest',
        label: `#${s.id}`,
        route: s.route,
      });
    if (c.strategyId)
      out.push({ kind: 'Strategy', label: this.sname(), route: ['/strategies', c.strategyId] });
    out.push({ kind: 'Comparison', label: `#${c.id}` });
    return out;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.res();
    if (!r) return [];
    const cur = r.frozenTerms?.currency;
    return [
      { label: 'Blind net', value: money(r.blindNet, null), unit: cur },
      {
        label: 'Aware net',
        value: money(r.awareNet, null),
        unit: cur,
        caption: 'before switching',
      },
      {
        label: 'Switching cost',
        value: money(r.switchingCost, null),
        unit: cur,
        caption: `${num(r.switches)} switches`,
      },
      {
        label: 'Difference',
        value: signed(r.difference, '', 2),
        unit: cur,
        tone: 'accent',
        caption: 'aware after switching − blind',
        testId: 'mi-comparison-kpi-diff',
      },
      {
        label: 'Comparable',
        value: num(r.comparable),
        caption: `of ${num(r.opportunities)} opportunities`,
      },
      {
        label: 'Top episode share',
        value: pct(r.topEpisodeShare),
        caption: 'of the absolute difference',
      },
    ];
  });

  readonly forest = computed(() => {
    const r = this.res();
    return r ? intervalForest(r.episodeInterval, r.leaveOneOut, this.cur(), this.dark()) : null;
  });
  readonly intervalNote = computed(() => {
    const i = this.res()?.episodeInterval;
    if (!i) return '';
    return `${i.method ?? 'method not sent'} · ${i.level != null ? pct(i.level) : '—'} · n = ${num(i.n ?? null)} · covers only episodes where the policies differ${i.note ? ' · ' + i.note : ''}`;
  });
  readonly episodes = computed(() =>
    episodeBars(
      this.res()?.episodes ?? [],
      this.res()?.leaveOneOut?.flippingEpisode,
      this.cur(),
      this.dark(),
    ),
  );
  readonly delay = computed(() =>
    delayLine(this.res()?.delaySensitivity ?? [], this.cur(), this.dark()),
  );

  readonly reversalFacts = computed<RkFact[]>(() => {
    const v = this.res()?.reversals;
    if (!v) return [];
    return [
      { label: 'Switches', value: num(v.switches) },
      {
        label: 'Rapid reversals',
        value: num(v.rapidReversals),
        aside: `${pct(v.shareOfSwitches)} of switches`,
      },
      { label: 'Opportunities in reversal windows', value: num(v.opportunitiesInReversalWindows) },
      {
        label: 'Difference in reversal windows',
        value: signed(v.differenceInReversalWindows, '', 2),
        unit: this.cur(),
      },
    ];
  });

  readonly comparedFacts = computed<RkFact[]>(() => {
    const r = this.res();
    if (!r) return [];
    return [
      { label: 'Opportunities', value: num(r.opportunities) },
      { label: 'Comparable', value: num(r.comparable) },
      { label: 'Blind took', value: num(r.blindTaken) },
      { label: 'Aware took', value: num(r.awareTaken), aside: `${num(r.gatedOut)} gated out` },
      {
        label: 'Forced exits',
        value: num(r.forcedExits),
        aside: `${num(r.forcedExitsUnmodelled)} unmodelled`,
      },
      {
        label: 'Blind fills',
        value: `${num(r.blindFills.recorded)} recorded · ${num(r.blindFills.hypothetical)} hypothetical`,
      },
      {
        label: 'Aware fills',
        value: `${num(r.awareFills.recorded)} recorded · ${num(r.awareFills.hypothetical)} hypothetical`,
        testId: 'mi-comparison-aware-fills',
      },
      {
        label: 'Frozen start',
        value: utcStamp(r.frozenTerms.atUtc),
        aside: `${money(r.frozenTerms.balance, r.frozenTerms.currency)} balance`,
      },
    ];
  });

  readonly sources = computed(() => {
    const ls = this.res()?.labelSources ?? {};
    const total = Object.values(ls).reduce((n, v) => n + v, 0);
    return Object.entries(ls).map(([key, n]) => ({
      key,
      n,
      text: labelSourceText(key),
      share: total ? pct(n / total) : '—',
      reclass: isReclassification(key),
    }));
  });

  readonly allowed = computed(() =>
    allowedRows(
      this.state().data?.result?.frozenPolicy?.allowed ??
        this.state().data?.policy?.allowed ??
        null,
    ),
  );

  readonly policyFacts = computed<RkFact[]>(() => {
    const c = this.state().data;
    const fp = c?.result?.frozenPolicy;
    const p = c?.policy;
    const r = this.res();
    const delay = fp?.recognitionDelayBars ?? p?.recognitionDelayBars;
    const cost = fp?.switchCostPerSwitch ?? p?.switchCostPerSwitch;
    const unk = fp?.unknownAllows ?? p?.unknownAllows;
    const conf = fp?.minConfidence ?? p?.minConfidence;
    return [
      { label: 'Mode', value: awareModeText(this.policyMode()) },
      { label: 'Recognition delay', value: delay ?? null, unit: 'bars' },
      {
        label: 'Switch cost',
        value:
          cost == null ? 'each member’s round trip' : money(cost, r?.frozenTerms?.currency ?? null),
      },
      {
        label: 'Unknown label',
        value: unk === undefined ? null : unk ? 'allows entry' : 'refuses entry (fail closed)',
      },
      { label: 'Minimum confidence', value: conf == null ? 'none' : pct(conf) },
      {
        label: 'Blind policy',
        value: shortSha(r?.blindPolicyHash),
        mono: true,
        hint: r?.blindPolicyHash,
      },
      { label: 'Aware policy', value: shortSha(r?.awarePolicyHash ?? c?.policyHash), mono: true },
      { label: 'Inputs', value: shortSha(r?.inputsDigest ?? c?.inputsDigest), mono: true },
      {
        label: 'Frozen terms',
        value: shortSha(r?.frozenTermsDigest),
        mono: true,
        aside: r?.frozenTerms?.costModelKey,
      },
    ];
  });

  readonly hints = computed<{ tone: RkTone; text: string }[]>(() => {
    const r = this.res();
    const c = this.state().data;
    if (!c) return [];
    if (!r)
      return [
        {
          tone: 'info',
          text: c.status === 'Failed' ? 'No result: the run failed.' : 'No result yet.',
        },
      ];
    const out: { tone: RkTone; text: string }[] = [];
    out.push({ tone: verdictText(r.verdict).tone, text: r.verdictReason });
    if (r.leaveOneOut.signFlips > 0)
      out.push({
        tone: 'warn',
        text: `Leaving one episode out flips the sign ${num(r.leaveOneOut.signFlips)} time(s).`,
      });
    const reclass = this.sources()
      .filter((s) => s.reclass)
      .reduce((n, s) => n + s.n, 0);
    if (reclass)
      out.push({
        tone: 'warn',
        text: `${num(reclass)} opportunities were labelled by reclassification, not by what the strategy saw.`,
      });
    out.push({
      tone: 'neutral',
      text: 'SMX proposes and never applies: no strategy, gate or order changed.',
    });
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    this.store?.ensure();
    this.id.set(positiveId(this.route?.snapshot.paramMap.get('id')) ?? 0);
    this.asOf.set(asOfIso(this.route?.snapshot.queryParamMap.get('asOf')) ?? null);
    this.load();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    this.state.set(LOADING);
    void this.router?.navigate([], {
      relativeTo: this.route ?? undefined,
      replaceUrl: true,
      queryParams: { asOf: a },
    });
    this.load();
  }

  load(quiet = false): void {
    if (!this.id()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a comparison id.' });
      return;
    }
    if (!quiet && !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.comparison(this.id(), this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The engine refused the comparison.', () => false);
        if (!(quiet && !s.data && this.state().data)) this.state.set(s);
        // As of a past instant nothing moves: no polling.
        this.poll.set(!this.asOf() && isActive(s.data?.status));
      },
      error: (e) => {
        this.loading.set(false);
        if (!(quiet && this.state().data))
          this.state.set(failureState(e, 'Could not load the comparison.'));
      },
    });
  }
}
