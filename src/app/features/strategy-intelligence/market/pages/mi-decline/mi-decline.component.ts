import {
  ChangeDetectionStrategy,
  Component,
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
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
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
import { pairedBars } from '../../model/market-charts';
import {
  MARKET_AREA,
  RI_PROGRAMMES,
  declineState,
  deltaTone,
  pct,
  ppDelta,
  rText,
  shortVersion,
  strategyLabel,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import type {
  DeclineAttribution,
  DeclineThresholds,
  RegimeDeclineFlag,
} from '../../types/market.types';

/** The engine's rate with its denominator ("18 % of 58 scorable"); nothing scorable = "— (none scorable)". */
function rateOf(rate: number | null | undefined, scorable: number | null | undefined): string {
  if (scorable === 0) return '— (none scorable)';
  return `${pct(rate)} of ${num(scorable ?? null)} scorable`;
}

/**
 * One decline flag (`GET decline-flags/{id}`, no as-of): did the strategy decline because the labels it acted on got
 * worse, or because it failed on correctly-labelled trades — and every count that rests on. Means are in R (the
 * engine's own `rUnit` sentence); rates are the engine's with their scorable counts. Never red: a flag is evidence.
 */
@Component({
  selector: 'app-mi-decline',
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
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    @if (state().status === 'loading' || state().status === 'idle') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="5" label="Loading the decline flag…" />
        <rk-skeleton shape="chart" />
      </div>
    } @else if (!state().data) {
      <div class="stack">
        <div class="toolbar">
          <h2 style="margin: 0; font-size: 16px">Decline flag #{{ id() }}</h2>
          <app-refresh-button (refresh)="load()" />
        </div>
        @if (state().status === 'notFound') {
          <rk-state
            status="hidden"
            [message]="
              asOf()
                ? 'Hidden from you, does not exist, or written after the as-of you chose.'
                : 'Hidden from you or does not exist.'
            "
            data-testid="mi-dec-hidden"
          />
        } @else {
          <rk-state
            [panel]="state()"
            permission="smx.read"
            why="reading a decline flag needs it"
            (retry)="load()"
          />
        }
      </div>
    } @else {
      @let d = state().data!;
      <rk-page-shell
        [eyebrow]="'Decline flag #' + d.id + ' · ' + sname()"
        [title]="diag().label"
        [lede]="a()?.reason ?? null"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="Detector vs strategy at a glance"
        [asOf]="d.asOfUtc ?? undefined"
        [source]="'engine record · known at ' + stamp(d.knownAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="mi-decline"
        titleTestId="mi-decline-title"
      >
        <ng-container rkStatus>
          <span data-testid="mi-decline-diag"><rk-chip [state]="diag()" /></span>
          @if (d.coincidesWithVersionChange) {
            <rk-chip tone="warn" label="Coincides with a version change" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div rkNotice class="stack">
          <mi-off-notice subject="decline flags" />
          <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
        </div>

        <rk-section
          title="Detector vs strategy"
          hint="Two charts, one measure each: did the detector get worse, and did correctly-labelled trades hold up?"
          testId="mi-decline-charts"
        >
          <div class="charts">
            <rk-mini-chart
              title="Detector error rate"
              unit="% of scorable labels"
              [note]="'material rise: +' + pctNum(th().materialErrorRateRise) + ' pp'"
              [options]="errChart().options"
              [table]="errChart().table"
              emptyMessage="No scorable labels on either side."
              testId="mi-decline-err-chart"
            />
            <rk-mini-chart
              title="Correctly-labelled mean R"
              unit="R"
              [note]="'material decline: −' + n2(th().materialDeclineR) + ' R'"
              [options]="rChart().options"
              [table]="rChart().table"
              emptyMessage="No correctly-labelled trades on either side."
              testId="mi-decline-r-chart"
            />
          </div>
        </rk-section>

        <rk-section
          title="Every count"
          hint="What the diagnosis rests on, side by side."
          [flush]="true"
          testId="mi-decline-counts"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Every count table">
            <table class="rk-table" data-testid="mi-decline-count-table">
              <caption class="sr-only">Baseline and decline windows</caption>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" class="num">Baseline</th>
                  <th scope="col" class="num">Decline</th>
                </tr>
              </thead>
              <tbody>
                @for (c of counts(); track c.label) {
                  <tr [attr.data-testid]="'mi-decline-count-' + c.key">
                    <th scope="row" [attr.title]="c.hint ?? null">{{ c.label }}</th>
                    <td class="num">{{ c.baseline }}</td>
                    <td class="num">{{ c.decline }}</td>
                  </tr>
                }
                <tr>
                  <th scope="row">Unlabelled trades (no record)</th>
                  <td class="num" colspan="2"
                    >{{ n0(d.evidence?.unlabelledTrades) }} across both windows</td
                  >
                </tr>
                <tr>
                  <th scope="row">Unscorable trades (no judgement)</th>
                  <td class="num" colspan="2"
                    >{{ n0(d.evidence?.unscorableTrades) }} across both windows</td
                  >
                </tr>
              </tbody>
            </table>
          </div>
          <p class="clock" style="padding: 6px 14px"
            >R: {{ d.evidence?.rUnit ?? 'unit not sent' }}.</p
          >
        </rk-section>

        <div class="pair">
          <rk-section
            title="Thresholds"
            hint="As stored with this flag (plan defaults unless configured)."
            testId="mi-decline-thresholds"
          >
            <rk-fact-grid [facts]="thresholdFacts()" [columns]="2" />
          </rk-section>
          @if (d.coincidesWithVersionChange) {
            <rk-section title="Classifier version change" testId="mi-decline-version">
              <ul class="links">
                <li>
                  <span class="k">Before</span>
                  @if (d.versionBefore) {
                    <a
                      class="mono"
                      [routerLink]="[area, 'classifiers', 'errors']"
                      [queryParams]="{ version: d.versionBefore }"
                      >{{ d.versionBefore }}</a
                    >
                  } @else {
                    <span class="muted">none recorded</span>
                  }
                </li>
                <li>
                  <span class="k">After</span>
                  @if (d.versionAfter) {
                    <a
                      class="mono"
                      [routerLink]="[area, 'classifiers', 'errors']"
                      [queryParams]="{ version: d.versionAfter }"
                      >{{ d.versionAfter }}</a
                    >
                  } @else {
                    <span class="muted">none recorded</span>
                  }
                </li>
                <li><span class="k">Changed at</span>{{ stamp(d.versionChangedAtUtc) }}</li>
              </ul>
              <p class="small muted"
                >Flagged because the version was first seen within 7 days of the decline window (or
                inside it).</p
              >
            </rk-section>
          }
        </div>

        <mi-limits [text]="d.evidence?.dataLimits ?? store?.status()?.dataLimits" />

        <ng-container rkRail>
          <rk-section title="Related records">
            <ul class="links" data-testid="mi-decline-links">
              <li
                ><span class="k">Strategy</span
                ><a [routerLink]="['/strategies', d.strategyId]">{{ sname() }}</a>
                @if (d.strategySymbol) {
                  <span class="muted small"> {{ d.strategySymbol }}</span>
                }
              </li>
              <li>
                <span class="k">SX-4 dossier</span
                ><a
                  [routerLink]="['/strategy-intelligence/dossier/strategies', d.strategyId]"
                  data-testid="mi-decline-dossier"
                  >Strategy dossier</a
                >
                <span class="hint"
                  >The retirement review that read this flag lives there (its id is not in this
                  record).</span
                >
              </li>
              <li
                ><span class="k">SX-6 timeline</span
                ><a
                  [routerLink]="['/strategy-intelligence/investigations/strategies', d.strategyId]"
                  >Investigation timeline</a
                ></li
              >
              <li>
                <span class="k">Regime labels</span
                ><a
                  [routerLink]="[area, 'records']"
                  [queryParams]="{
                    strategyId: d.strategyId,
                    from: d.baselineFromUtc,
                    to: d.declineToUtc,
                  }"
                  data-testid="mi-decline-records"
                  >Labels the strategy acted on in the window</a
                >
              </li>
              <li
                ><span class="k">Research Intelligence</span
                ><a [routerLink]="[ri]">Market Intelligence programme (RI)</a
                ><span class="hint">needs intel.read</span></li
              >
            </ul>
          </rk-section>
          <rk-section
            title="What this means"
            hint="Read from this flag only."
            testId="mi-decline-hints"
          >
            <ul class="hints">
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
              <rk-chip kind="fact" key="flag" [label]="'#' + d.id" [mono]="true" />
              <rk-chip kind="fact" key="known" [label]="stamp(d.knownAtUtc)" />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class MiDeclinePageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly theme = inject(ThemeService, { optional: true });
  private readonly router = inject(Router, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly ri = RI_PROGRAMMES;
  readonly stamp = utcStamp;
  n0 = (v: number | null | undefined) => num(v ?? null);
  n2 = (v: number | null | undefined) => num(v ?? null, 2);
  pctNum = (v: number | null | undefined) => (v == null ? '—' : num(v * 100, 0));
  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }

  readonly id = signal(0);
  readonly asOf = signal<string | null>(null);
  readonly state = signal<PanelState<RegimeDeclineFlag>>(IDLE);
  readonly loading = signal(false);
  readonly sname = computed(() => {
    const d = this.state().data;
    return d
      ? (strategyLabel(d.strategyId, d.strategyName, d.strategyNameState) ?? 'no strategy')
      : '';
  });

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('declines')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load());
  }

  readonly a = computed<DeclineAttribution | null>(
    () => this.state().data?.evidence?.attribution ?? null,
  );
  readonly th = computed<DeclineThresholds>(() => this.state().data?.evidence?.thresholds ?? {});
  readonly diag = computed(() => declineState(this.state().data?.diagnosis));
  private readonly dark = computed(() => this.theme?.theme() === 'dark');

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    return [
      { label: 'Decline attribution', route: [MARKET_AREA, 'declines'] },
      { kind: 'Strategy', label: this.sname(), route: ['/strategies', d.strategyId] },
      { kind: 'Flag', label: `#${d.id}` },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data;
    const a = this.a();
    if (!d) return [];
    return [
      {
        label: 'Mean R',
        value: `${rText(d.baselineMeanR)} → ${rText(d.declineMeanR)}`,
        deltaTone: deltaTone(d.baselineMeanR, d.declineMeanR),
        caption: 'baseline → decline',
        testId: 'mi-decline-kpi-r',
      },
      {
        label: 'Correctly-labelled mean R',
        value: `${rText(a?.baselineCorrectMeanR)} → ${rText(a?.declineCorrectMeanR)}`,
        caption: `${num(a?.baselineCorrect ?? null)} → ${num(a?.declineCorrect ?? null)} correct trades`,
      },
      {
        label: 'Wrongly-labelled mean R',
        value: rText(a?.declineWrongMeanR),
        caption: 'decline window',
      },
      {
        label: 'Detector error rate',
        value: `${pct(d.baselineErrorRate)} → ${pct(d.declineErrorRate)}`,
        delta: ppDelta(d.baselineErrorRate, d.declineErrorRate),
        deltaTone: 'neutral',
        caption: `of ${num(a?.baselineScorable ?? null)} → ${num(a?.declineScorable ?? null)} scorable`,
        testId: 'mi-decline-kpi-err',
      },
      {
        label: 'Trades',
        value: `${num(a?.baselineTrades ?? null)} / ${num(a?.declineTrades ?? null)}`,
        caption: 'baseline / decline',
      },
    ];
  });

  readonly errChart = computed(() => {
    const d = this.state().data;
    const a = this.a();
    const toPct = (v: number | null | undefined) => (v == null ? null : v * 100);
    const rise = this.th().materialErrorRateRise;
    return pairedBars(
      ['Baseline', 'Decline'],
      [toPct(d?.baselineErrorRate), toPct(d?.declineErrorRate)],
      [
        `of ${num(a?.baselineScorable ?? null)} scorable`,
        `of ${num(a?.declineScorable ?? null)} scorable`,
      ],
      '%',
      rise != null && d?.baselineErrorRate != null
        ? {
            value: (d.baselineErrorRate + rise) * 100,
            label: `+${num(rise * 100, 0)} pp = material`,
          }
        : null,
      this.dark(),
    );
  });

  readonly rChart = computed(() => {
    const a = this.a();
    const drop = this.th().materialDeclineR;
    return pairedBars(
      ['Baseline', 'Decline'],
      [a?.baselineCorrectMeanR ?? null, a?.declineCorrectMeanR ?? null],
      [
        `${num(a?.baselineCorrect ?? null)} correct trades`,
        `${num(a?.declineCorrect ?? null)} correct trades`,
      ],
      'R',
      drop != null && a?.baselineCorrectMeanR != null
        ? { value: a.baselineCorrectMeanR - drop, label: `−${num(drop, 2)} R = material` }
        : null,
      this.dark(),
    );
  });

  readonly counts = computed(() => {
    const a = this.a();
    const d = this.state().data;
    const n = (v: number | null | undefined) => num(v ?? null);
    return [
      {
        key: 'trades',
        label: 'Trades',
        baseline: n(a?.baselineTrades),
        decline: n(a?.declineTrades),
      },
      {
        key: 'scorable',
        label: 'Scorable (judged labels)',
        baseline: n(a?.baselineScorable),
        decline: n(a?.declineScorable),
      },
      {
        key: 'correct',
        label: 'Correctly labelled',
        baseline: n(a?.baselineCorrect),
        decline: n(a?.declineCorrect),
      },
      {
        key: 'rate',
        label: 'Detector error rate',
        baseline: rateOf(d?.baselineErrorRate, a?.baselineScorable),
        decline: rateOf(d?.declineErrorRate, a?.declineScorable),
      },
      {
        key: 'mean',
        label: 'Mean R',
        baseline: rText(d?.baselineMeanR),
        decline: rText(d?.declineMeanR),
        hint: d?.evidence?.rUnit,
      },
      {
        key: 'correct-mean',
        label: 'Correctly-labelled mean R',
        baseline: rText(a?.baselineCorrectMeanR),
        decline: rText(a?.declineCorrectMeanR),
      },
      {
        key: 'wrong-mean',
        label: 'Wrongly-labelled mean R',
        baseline: '—',
        decline: rText(a?.declineWrongMeanR),
      },
    ];
  });

  readonly thresholdFacts = computed<RkFact[]>(() => {
    const t = this.th();
    const d = this.state().data;
    const w = d?.evidence?.windows;
    return [
      {
        label: 'Material decline',
        value: t.materialDeclineR == null ? null : `−${num(t.materialDeclineR, 2)}`,
        unit: 'R',
      },
      {
        label: 'Material error-rate rise',
        value: t.materialErrorRateRise == null ? null : `+${num(t.materialErrorRateRise * 100, 0)}`,
        unit: 'pp',
      },
      { label: 'Minimum trades per side', value: t.minTradesPerSide ?? null, unit: 'trades' },
      { label: 'Baseline from', value: utcStamp(w?.baselineFrom ?? d?.baselineFromUtc) },
      { label: 'Decline from', value: utcStamp(w?.declineFrom ?? d?.declineFromUtc) },
      { label: 'Decline to', value: utcStamp(w?.declineTo ?? d?.declineToUtc) },
    ];
  });

  readonly hints = computed<{ tone: RkTone; text: string }[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const out: { tone: RkTone; text: string }[] = [];
    if (d.diagnosis === 'DetectorError')
      out.push({
        tone: 'info',
        text: 'SX-4 treats this as normal variation against a wrong input: continue monitoring the strategy and treat the detector. This flag states no review outcome.',
      });
    else if (d.diagnosis === 'StrategyFailure')
      out.push({
        tone: 'warn',
        text: 'The labels held up; the strategy fell on correctly-labelled trades.',
      });
    else if (d.diagnosis === 'Both')
      out.push({
        tone: 'warn',
        text: 'The detector got worse AND correctly-labelled trades fell: neither alone explains it.',
      });
    else if (d.diagnosis === 'Indeterminate')
      out.push({
        tone: 'warn',
        text: `Too little evidence on a side (fewer than ${num(this.th().minTradesPerSide ?? null)} trades, or nothing scorable): counted, not guessed.`,
      });
    if (d.coincidesWithVersionChange)
      out.push({
        tone: 'warn',
        text: `A classifier version change (${shortVersion(d.versionBefore)} → ${shortVersion(d.versionAfter)}) falls next to the decline.`,
      });
    const unl = d.evidence?.unlabelledTrades ?? 0;
    if (unl)
      out.push({
        tone: 'neutral',
        text: `${num(unl)} trades carried no regime record and are outside the label comparison.`,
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

  load(): void {
    if (!this.id()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a flag id.' });
      return;
    }
    if (!this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.decline(this.id(), this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The engine refused the decline flag.', () => false);
        this.state.set(s);
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the decline flag.'));
      },
    });
  }
}
