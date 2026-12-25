import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { EChartsOption } from 'echarts';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RkStateComponent,
  num,
  rkStyleChart,
  spaced,
  utcStamp,
  type RkChartTable,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  OUTCOME_TEXT,
  OUTCOME_TONE,
  calibrationText,
  kitTone,
  measureFact,
  measureGroups,
  pct,
  populationSegments,
  ratioText,
  type MeasureFact,
} from '../../model/pi-observe';
import type {
  CalibrationReport,
  ScorecardGroup,
  ScorecardReport,
} from '../../types/pi-observe.types';

/**
 * The FR-P24 prospective scorecard: the decision POPULATION first (registered, pending, awaiting score, scored, unscorable
 * with its reasons, halted, non-prospective — unresolved outcomes are never dropped), then every measure WITH its
 * denominator — values next to their labels, grouped Value · Risk · Process scores · Detection —, the calibration
 * (bands when the engine sends them), objective × market environment, and the by-objective / by-environment tables.
 * Only prospective scores count. Money carries the engine's currency (contract §4: `report.currency` and each money
 * `Measured.currency`); when the organisation's accounts have mixed currencies it says "mixed currencies" and labels no
 * amount with one. The as-of is the engine's `computedAtUtc` (the page's read time only from an older engine), with the
 * newest score it includes beside it.
 */
@Component({
  selector: 'app-pi-scorecard-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkMiniChartComponent,
    RkSectionComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .stack {
        display: flex;
        height: 14px;
        border-radius: 4px;
        overflow: hidden;
        background: var(--rk-surface-sunken);
        gap: 1px;
      }
      .stack > span {
        display: block;
        height: 100%;
        min-width: 2px;
      }
      .seg-info {
        background: var(--rk-tone-info);
      }
      .seg-warn {
        background: var(--rk-tone-warn);
      }
      .seg-ok {
        background: var(--rk-tone-ok);
      }
      .seg-bad {
        background: var(--rk-tone-bad);
      }
      .seg-neutral {
        background: var(--rk-tone-neutral);
      }
      .legend {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
        font-size: 12.5px;
      }
      .legend li {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .sw {
        width: 10px;
        height: 10px;
        border-radius: 3px;
        display: inline-block;
      }
      .legend strong {
        font-variant-numeric: tabular-nums;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin-top: 8px;
        font-size: 12.5px;
      }
      .groups {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .cal-line {
        margin: 0 0 8px;
        font-size: 12.5px;
      }
      td.cell-pos {
        color: var(--profit);
      }
      td.cell-neg {
        color: var(--loss);
      }
    `,
  ],
  template: `
    @let r = report();
    <rk-kpi-strip
      [kpis]="kpis()"
      label="Scorecard at a glance"
      [asOf]="effectiveAsOf()"
      [source]="sourceText()"
      data-testid="pi-sc-kpis"
    />
    @if (mixed()) {
      <p class="small muted" role="note" data-testid="pi-sc-mixed">
        Mixed currencies{{
          (r.currencies ?? []).length ? ' (' + (r.currencies ?? []).join(', ') + ')' : ''
        }}: the engine labels no total with one currency — read each amount in its own account.
      </p>
    }

    <rk-section
      title="Population"
      [count]="r.population.registered"
      countNoun="decisions registered"
      hint="Every registered decision and where it is now — unresolved ones are never dropped from a denominator."
      testId="pi-sc-population"
    >
      @if (r.population.registered > 0) {
        <div class="stack" role="img" [attr.aria-label]="populationAlt()">
          @for (s of segments(); track s.key) {
            @if (s.count > 0) {
              <span
                [class]="'seg-' + s.tone"
                [style.flex-grow]="s.count"
                [attr.title]="s.label + ': ' + s.count"
              ></span>
            }
          }
        </div>
      }
      <ul class="legend">
        @for (s of segments(); track s.key) {
          <li [attr.data-testid]="s.key === 'scored' ? 'pi-sc-scored' : null">
            <span class="sw" [class]="'sw seg-' + s.tone" aria-hidden="true"></span>
            {{ s.label }} <strong>{{ s.count }}</strong>
            <span class="muted">{{ share(s.count) }}</span>
          </li>
        }
        <li>
          Not prospective (excluded from every measure)
          <strong>{{ r.population.nonProspective }}</strong>
        </li>
      </ul>
      @if (unscorable().length) {
        <div class="chips">
          <span class="muted">Unscorable because:</span>
          @for (u of unscorable(); track u.key) {
            <span class="pill tone-bad"
              ><code>{{ u.key }}</code> {{ u.value }}</span
            >
          }
        </div>
      }
    </rk-section>

    @if (r.population.registered === 0) {
      <rk-state
        status="empty"
        title="No decision registered yet"
        emptyText="Scores appear after the first decision reaches its horizon; the portfolio registers decisions on its own as comparisons complete."
      />
    } @else {
      <rk-section
        title="Overall"
        hint="Every measure with its unit and denominator (n). Only prospective scores count."
        testId="pi-sc-overall"
      >
        @if (outcomes(r.overall).length) {
          <div class="chips" data-testid="pi-sc-outcomes">
            <span class="muted">Outcomes:</span>
            @for (o of outcomes(r.overall); track o.key) {
              <rk-chip [state]="o.state" size="sm" />
              <strong>{{ o.count }}</strong>
            }
          </div>
        }
        <div class="groups">
          @for (g of overallGroups(); track g.key) {
            <rk-section [title]="g.title" [level]="4" [hint]="g.hint" [testId]="'pi-sc-g-' + g.key">
              <rk-fact-grid [facts]="factsOf(g.facts)" [columns]="2" />
            </rk-section>
          }
        </div>
      </rk-section>

      <rk-section
        title="Calibration"
        hint="Did the registered intervals and probabilities hold? Coverage against its nominal level, Brier against its reference."
        testId="pi-sc-calibration-section"
      >
        <p class="cal-line" data-testid="pi-sc-calibration">
          Calibration: {{ calibration(r.overall) }}
        </p>
        <rk-fact-grid [facts]="calibrationFacts(r.overall.calibration)" [columns]="4" />
        @if (r.overall.calibration.reasons.length) {
          <ul class="small">
            @for (x of r.overall.calibration.reasons; track $index) {
              <li>{{ x }}</li>
            }
          </ul>
        }
        @if (bands().length) {
          <rk-mini-chart
            title="Reliability: predicted vs observed"
            unit="% (probability of benefit)"
            note="Each band: mean predicted probability against the observed rate; the diagonal is perfect calibration."
            [options]="reliabilityOptions()"
            [table]="bandTable()"
            height="200px"
            testId="pi-sc-reliability"
          />
        } @else {
          <p class="small muted">The engine sent no probability bands for this population.</p>
        }
      </rk-section>

      @if (r.cells.length) {
        <rk-section
          title="Objective × market environment"
          [count]="r.cells.length"
          countNoun="cells"
          [hint]="
            'Incremental net mean per decision, ' +
            moneyUnit() +
            ', with n — read each cell only against its n.'
          "
          [flush]="true"
          testId="pi-sc-cells"
        >
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Objective by market environment table"
          >
            <table class="rk-table">
              <caption class="sr-only">
                Incremental net mean per decision by objective (rows) and market environment
                (columns)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Objective</th>
                  @for (e of cellEnvironments(); track e) {
                    <th scope="col" class="num">{{ e }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (o of cellObjectives(); track o) {
                  <tr>
                    <th scope="row">{{ o }}</th>
                    @for (e of cellEnvironments(); track e) {
                      @let c = cell(o, e);
                      <td
                        class="num"
                        [class.cell-pos]="(c?.incrementalNetMean?.value ?? 0) > 0"
                        [class.cell-neg]="(c?.incrementalNetMean?.value ?? 0) < 0"
                      >
                        @if (c) {
                          {{ measured(c.incrementalNetMean) }}
                        } @else {
                          <span class="muted">no decision</span>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </rk-section>
      }

      @for (g of groups(); track g.title) {
        <rk-section
          [title]="g.title"
          [count]="g.rows.length"
          countNoun="groups"
          [hint]="'Each with its denominators · money ' + moneyUnit() + '.'"
          [flush]="g.rows.length > 0"
          [testId]="'pi-sc-' + g.key"
        >
          @if (g.rows.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              [attr.aria-label]="g.title + ' table'"
            >
              <table class="rk-table">
                <caption class="sr-only"> {{ g.title }}, each with its denominators </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      {{ g.key === 'objective' ? 'Objective' : 'Market environment' }}
                    </th>
                    <th scope="col" class="num">Decisions (changes / no change)</th>
                    <th scope="col" class="num">Incremental net, mean ({{ moneyUnit() }})</th>
                    <th scope="col" class="num">Keeping was right, mean ({{ moneyUnit() }})</th>
                    <th scope="col" class="num">Doing nothing better</th>
                    <th scope="col" class="num">False admissions</th>
                    <th scope="col">Calibration</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of g.rows; track x.objective + x.environment) {
                    <tr>
                      <th scope="row">{{ g.key === 'objective' ? x.objective : x.environment }}</th>
                      <td class="num">{{ x.decisions }} ({{ x.changes }} / {{ x.noChange }})</td>
                      <td class="num">{{ measured(x.incrementalNetMean) }}</td>
                      <td class="num">{{ measured(x.noChangeValueMean) }}</td>
                      <td class="num">{{ ratio(x.doingNothingBetter) }}</td>
                      <td class="num">{{ ratio(x.falseAdmissions) }}</td>
                      <td class="small">{{ calibration(x) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              [title]="
                'No scored decision in any ' +
                (g.key === 'objective' ? 'objective' : 'market environment') +
                ' yet.'
              "
            />
          }
        </rk-section>
      }
    }
    @for (n of r.notes; track $index) {
      <p class="small muted">{{ n }}</p>
    }
  `,
})
export class PiScorecardViewComponent {
  readonly report = input.required<ScorecardReport>();
  /** The account currency when the page knows it (an account's scorecard); null = the engine's "account currency" words. */
  readonly currency = input<string | null>(null);
  /** When the page read the report — the as-of only for an older engine without `computedAtUtc`. */
  readonly asOf = input<string | null | undefined>(undefined);
  readonly source = input<string | null>(null);

  /** The engine's build time (contract §4), else the page's read time (an older engine). */
  readonly effectiveAsOf = computed(() => this.report().computedAtUtc ?? this.asOf());
  readonly sourceText = computed(() => {
    const r = this.report();
    const parts = ['engine scorecard ' + r.version];
    if (this.source()) parts.push(this.source()!);
    if (r.computedAtUtc !== undefined)
      parts.push(
        r.latestScoredAtUtc ? 'newest score ' + utcStamp(r.latestScoredAtUtc) : 'no score yet',
      );
    if (!r.computedAtUtc) parts.push('read time (the engine sent no build time)');
    return parts.join(' · ');
  });
  /** Mixed account currencies (organisation): no amount is labelled with one. */
  readonly mixed = computed(() => this.report().currencyMixed === true);
  /** The money currency: the report's (the account's / the one every account shares), else the page's; none when mixed. */
  readonly money = computed(() =>
    this.mixed() ? null : (this.report().currency ?? this.currency()),
  );

  private readonly theme = inject(ThemeService);
  readonly measured = (m: ScorecardGroup['incrementalNetMean']) => {
    const f = measureFact('', '', m, this.money(), 2, this.mixed());
    return f.value === 'not measured' || f.value === 'not sent'
      ? `${f.value} ${f.n}`.trim()
      : `${f.sign !== null && f.sign > 0 ? '+' : ''}${f.value} ${f.n}`;
  };
  readonly ratio = ratioText;

  readonly moneyUnit = computed(() =>
    this.mixed() ? 'mixed currencies' : (this.money() ?? 'account currency'),
  );
  readonly segments = computed(() => populationSegments(this.report().population));
  readonly unscorable = computed(() =>
    Object.entries(this.report().population.unscorableReasons ?? {}).map(([key, value]) => ({
      key,
      value,
    })),
  );
  readonly overallGroups = computed(() =>
    measureGroups(this.report().overall, this.money(), this.mixed()),
  );
  readonly groups = computed(() => [
    { key: 'objective', title: 'By objective', rows: this.report().byObjective ?? [] },
    { key: 'environment', title: 'By market environment', rows: this.report().byEnvironment ?? [] },
  ]);
  readonly bands = computed(() => this.report().overall.calibration?.bands ?? []);

  readonly populationAlt = computed(
    () =>
      this.segments()
        .map((s) => `${s.label} ${s.count}`)
        .join(', ') + ` of ${this.report().population.registered} registered`,
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.report();
    const p = r.population;
    const o = r.overall;
    const total = measureFact('netTotal', '', o.incrementalNetTotal, this.money(), 2, this.mixed());
    const c = o.calibration;
    return [
      {
        label: 'Scored',
        value: p.scored,
        unit: 'decisions',
        caption: `of ${num(p.registered)} registered`,
        testId: 'pi-sc-k-scored',
      },
      {
        label: 'Incremental net (total)',
        value:
          total.value === 'not measured' || total.value === 'not sent'
            ? null
            : `${total.sign !== null && total.sign > 0 ? '+' : ''}${total.value}`,
        unit: this.moneyUnit(),
        caption: `vs the incumbent · ${total.n || 'n not sent'}`,
        deltaTone:
          total.sign === null
            ? undefined
            : total.sign > 0
              ? 'good'
              : total.sign < 0
                ? 'bad'
                : 'neutral',
        testId: 'pi-sc-k-net',
      },
      {
        label: 'Doing nothing better',
        value:
          o.doingNothingBetter.denominator === 0
            ? null
            : `${o.doingNothingBetter.count} of ${o.doingNothingBetter.denominator}`,
        caption:
          o.doingNothingBetter.denominator === 0
            ? 'none of 0 judged'
            : `${pct(o.doingNothingBetter.count / o.doingNothingBetter.denominator, 0)} of the decisions judged`,
        tone: o.doingNothingBetter.count > 0 ? 'warn' : undefined,
      },
      {
        label: 'Interval coverage',
        value: c?.coverage == null ? null : pct(c.coverage, 0),
        caption: c
          ? `${c.intervalHits} of ${c.predictions} hit · nominal ${pct(c.nominalCoverage, 0)}`
          : 'not sent',
        tone: c && c.predictions > 0 ? (c.coverageWithinTolerance ? 'ok' : 'warn') : undefined,
        testId: 'pi-sc-k-coverage',
      },
      {
        label: 'Brier score',
        value: c?.brier == null ? null : c.brier.toFixed(3),
        caption: c ? `reference ≤ ${c.brierReference} · lower is better` : 'not sent',
        tone: c?.brier == null ? undefined : c.brier <= c.brierReference ? 'ok' : 'warn',
      },
      {
        label: 'Calibration',
        value: c
          ? c.predictions === 0
            ? 'no prediction yet'
            : c.withinTolerance
              ? 'within tolerance'
              : 'outside tolerance'
          : null,
        caption: c ? `${num(c.predictions)} scored predictions` : 'not sent',
        tone: c && c.predictions > 0 ? (c.withinTolerance ? 'ok' : 'warn') : undefined,
      },
    ];
  });

  share(n: number): string {
    const t = this.report().population.registered;
    return t ? `${Math.round((n / t) * 100)} %` : '';
  }

  calibration(g: ScorecardGroup): string {
    return calibrationText(g.calibration);
  }

  factsOf(list: readonly MeasureFact[]): RkFact[] {
    return list.map((f) => ({
      label: f.label,
      value:
        f.sign !== null && f.sign > 0 && /^(netTotal|netMean|noChange)$/.test(f.key)
          ? `+${f.value}`
          : f.value,
      unit: f.unit || undefined,
      aside: f.n || undefined,
      testId: 'pi-sc-m-' + f.key,
    }));
  }

  calibrationFacts(c: CalibrationReport | null | undefined): RkFact[] {
    if (!c) return [];
    return [
      { label: 'Scored predictions', value: c.predictions },
      {
        label: 'Intervals hit',
        value: c.predictions ? `${c.intervalHits} of ${c.predictions}` : 'none of 0',
        aside: c.coverage == null ? undefined : pct(c.coverage, 0),
      },
      {
        label: 'Coverage, 95 % range',
        value:
          c.coverageLow == null || c.coverageHigh == null
            ? null
            : `${pct(c.coverageLow, 0)} – ${pct(c.coverageHigh, 0)}`,
        aside: `nominal ${pct(c.nominalCoverage, 0)}`,
      },
      {
        label: 'Brier',
        value: c.brier == null ? null : c.brier.toFixed(3),
        aside: `reference ≤ ${c.brierReference}`,
      },
      {
        label: 'Mean predicted P(benefit)',
        value: c.meanPredicted == null ? null : pct(c.meanPredicted, 0),
      },
      { label: 'Observed rate', value: c.observedRate == null ? null : pct(c.observedRate, 0) },
      {
        label: 'In-the-large error',
        value: c.inTheLargeError == null ? null : c.inTheLargeError.toFixed(3),
      },
      { label: 'Mean |z|', value: c.meanAbsoluteZ == null ? null : c.meanAbsoluteZ.toFixed(2) },
      {
        label: 'Within tolerance',
        value: null,
        state: {
          tone: c.withinTolerance ? 'ok' : 'warn',
          label: c.withinTolerance ? 'Yes' : 'No',
        } as RkState,
      },
      { label: 'Version', value: c.version, mono: true },
    ];
  }

  outcomes(g: ScorecardGroup): { key: string; count: number; state: RkState }[] {
    return Object.entries(g.outcomes ?? {}).map(([key, count]) => ({
      key,
      count,
      state: { tone: kitTone(OUTCOME_TONE[key]), label: OUTCOME_TEXT[key] ?? spaced(key) },
    }));
  }

  readonly cellObjectives = computed(() => [
    ...new Set(this.report().cells.map((c) => c.objective)),
  ]);
  readonly cellEnvironments = computed(() => [
    ...new Set(this.report().cells.map((c) => c.environment)),
  ]);
  cell(objective: string, environment: string): ScorecardGroup | null {
    return (
      this.report().cells.find((c) => c.objective === objective && c.environment === environment) ??
      null
    );
  }

  readonly bandTable = computed<RkChartTable>(() => ({
    columns: ['Band (predicted)', 'Decisions (n)', 'Mean predicted', 'Observed rate'],
    rows: this.bands().map((b) => [
      `${pct(b.from, 0)} – ${pct(b.to, 0)}`,
      b.count,
      b.meanPredicted == null ? '—' : pct(b.meanPredicted, 0),
      b.observedRate == null ? '—' : pct(b.observedRate, 0),
    ]),
  }));

  readonly reliabilityOptions = computed(() => {
    const pts = this.bands()
      .filter((b) => b.meanPredicted != null && b.observedRate != null)
      .map((b) => [b.meanPredicted! * 100, b.observedRate! * 100, b.count]);
    const option: EChartsOption = {
      animation: false,
      tooltip: { trigger: 'item' },
      legend: { data: ['Observed', 'Perfect calibration'] },
      xAxis: { type: 'value', min: 0, max: 100, name: 'predicted %' },
      yAxis: { type: 'value', min: 0, max: 100, name: 'observed %' },
      series: [
        {
          name: 'Perfect calibration',
          type: 'line',
          data: [
            [0, 0],
            [100, 100],
          ],
          symbol: 'none',
          lineStyle: { type: 'dashed', width: 1 },
        },
        {
          name: 'Observed',
          type: 'line',
          data: pts,
          symbolSize: 8,
          label: { show: true, formatter: 'n={@[2]}', fontSize: 10 },
        },
      ],
    };
    return rkStyleChart(option, this.theme.theme() === 'dark');
  });
}
