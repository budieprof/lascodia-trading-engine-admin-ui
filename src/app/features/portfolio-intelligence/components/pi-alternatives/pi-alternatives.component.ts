import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  rkAssignSlots,
  rkSeriesColor,
  rkStyleChart,
  type RkChartTable,
} from '@shared/components/research-kit';

import { deltaChart, overlayChart } from '../../model/pi-charts';
import {
  FILL_RULE,
  alternativeKey,
  alternativeRows,
  alternativeSubLabel,
  deltaVsKeepSeries,
  fillCountsText,
  keepFirst,
  memberMatrix,
  overlaySeries,
  statisticVerdicts,
  uncertaintyFor,
  uncertaintyOf,
  type AlternativeRow,
} from '../../model/pi-compare';
import { money, pct, signedMoney, utc } from '../../model/pi-logic';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

/**
 * Alternatives side by side (FR-P06): Keep (the incumbent, pinned first), Reduce-and-leave-unused (the control), Add /
 * Substitute, Change policy and Defer, all replayed from ONE frozen starting state on the account's cost model. One
 * compact table (amounts in the account currency in every cell; secondary measures behind "More columns") with inline
 * bars for Δ vs Keep and costs; the cumulative difference from Keep, underwater and margin as kit mini charts (one colour
 * per alternative on every chart, each with its Table view); then whether each difference is comparable, the
 * uncertainty against Keep, rule compliance and the members of each path.
 */
@Component({
  selector: 'app-pi-alternatives',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkMiniChartComponent, RkSectionComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .keep > * {
        background: color-mix(in srgb, var(--accent) 6%, transparent);
      }
      .keep th[scope='row'] {
        box-shadow: inset 3px 0 0 var(--accent);
      }
      .sub {
        display: block;
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .swatch {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 3px;
        margin-right: 6px;
        vertical-align: baseline;
      }
      .cellbar {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 3px;
      }
      .cellbar .pi-bar {
        width: 72px;
      }
      .charts {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
        gap: 10px;
      }
      .foot {
        margin: 8px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      details > summary {
        cursor: pointer;
        font-size: 12.5px;
        font-weight: 600;
        padding: 4px 0;
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Alternatives side by side"
      [count]="rows().length"
      countNoun="alternatives"
      [hint]="
        'Every alternative starts from the same frozen state; amounts in ' +
        (currency() || 'the account currency') +
        ', net of simulated costs. Δ = difference from Keep (the incumbent, pinned first).'
      "
      [flush]="rows().length > 0"
      testId="pi-alt-section"
    >
      <button
        rkToolbar
        type="button"
        class="btn btn-sm"
        [attr.aria-pressed]="more()"
        (click)="more.set(!more())"
        data-testid="pi-alt-more"
      >
        {{ more() ? 'Fewer columns' : 'More columns' }}
      </button>
      @if (rows().length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Alternatives table">
          <table class="rk-table" data-testid="pi-alt-table">
            <caption class="sr-only">
              Alternatives from one frozen start; amounts in
              {{ currency() || 'the account currency' }}; Δ = difference from Keep.
            </caption>
            <thead>
              <tr>
                <th scope="col">Alternative</th>
                <th scope="col" class="num">Account net ({{ ccy() }})</th>
                <th scope="col" class="num">Δ net vs Keep ({{ ccy() }})</th>
                <th scope="col" class="num">Max drawdown (%)</th>
                <th scope="col" class="num">Δ drawdown (pp)</th>
                <th scope="col" class="num">Costs ({{ ccy() }})</th>
                @if (more()) {
                  <th scope="col" class="num">Incumbents / candidate ({{ ccy() }})</th>
                  <th scope="col" class="num">Peak margin (%)</th>
                  <th scope="col" class="num">Peak concentration (%)</th>
                  <th scope="col" class="num">Missed signals</th>
                  <th scope="col" class="num">Unused budget (%)</th>
                }
                <th scope="col">Fills (recorded · hypothetical)</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.dto.id) {
                <tr [class.keep]="r.isKeep" [attr.data-testid]="'pi-alt-row-' + r.kind">
                  <th scope="row">
                    <span class="swatch" [style.background]="colorOf(r)" aria-hidden="true"></span
                    >{{ r.label }}
                    @if (r.isKeep) {
                      <rk-chip tone="accent" label="Keep · baseline" size="sm" />
                    }
                    @if (subLabel(r); as sl) {
                      <span class="sub">{{ sl }}</span>
                    }
                  </th>
                  <td class="num">{{ money(r.net, currency()) }}</td>
                  <td class="num" [attr.data-testid]="'pi-alt-delta-' + r.kind">
                    @if (r.isKeep) {
                      —
                    } @else {
                      <span class="cellbar">
                        <span
                          [class.pos]="(r.vsKeep?.net ?? 0) > 0"
                          [class.neg]="(r.vsKeep?.net ?? 0) < 0"
                          >{{ signedMoney(r.vsKeep?.net, currency()) }}</span
                        >
                        @if (r.vsKeep?.net !== null && r.vsKeep?.net !== undefined) {
                          <span
                            class="pi-bar"
                            [class.pi-bar--bad]="r.vsKeep!.net! < 0"
                            [class.pi-bar--ok]="r.vsKeep!.net! > 0"
                            aria-hidden="true"
                            ><span [style.width.%]="deltaShare(r)"></span
                          ></span>
                        }
                      </span>
                    }
                  </td>
                  <td class="num">{{ pct(r.maxDrawdownPct) }}</td>
                  <td class="num">{{ r.isKeep ? '—' : signed(r.vsKeep?.drawdownPp) }}</td>
                  <td class="num">
                    <span class="cellbar">
                      <span>{{ money(r.costs, currency()) }}</span>
                      @if (r.costs !== null) {
                        <span class="pi-bar" aria-hidden="true"
                          ><span [style.width.%]="costShare(r)"></span
                        ></span>
                      }
                    </span>
                  </td>
                  @if (more()) {
                    <td class="num">
                      {{ money(r.incumbentNet) }} /
                      {{
                        r.candidateNet === null || r.candidateNet === 0
                          ? '—'
                          : money(r.candidateNet)
                      }}
                    </td>
                    <td class="num">{{ pct(r.peakMarginUsePct) }}</td>
                    <td class="num">{{ share(r.peakConcentration) }}</td>
                    <td class="num">
                      {{ r.missed ?? '—'
                      }}{{ r.collisions !== null ? ' (' + r.collisions + ' collisions)' : '' }}
                    </td>
                    <td class="num">{{ share(r.unusedBudgetShare) }}</td>
                  }
                  <td class="small" [attr.data-testid]="'pi-alt-fills-' + r.kind">
                    {{ fills(r) ?? 'not labelled' }}
                  </td>
                  <td class="small">
                    @if (r.ruledOut) {
                      <rk-chip tone="bad" label="Ruled out" size="sm" /> {{ r.ruledOut }}
                    } @else if (r.evidenceRejected) {
                      <rk-chip tone="bad" label="Evidence rejected" size="sm" /> information used
                      before it was available
                    } @else if (r.compliance?.status === 'Breached') {
                      <rk-chip tone="bad" label="Rule breached" size="sm" />
                    } @else if (r.compliance?.status === 'Incomplete') {
                      <rk-chip tone="warn" label="Compliance incomplete" size="sm" />
                    } @else {
                      <rk-chip tone="ok" label="Ran" size="sm" />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="foot" style="padding: 0 14px 10px" data-testid="pi-alt-fill-rule">
          Fills: {{ fillRule }}. Bars compare each row with the largest value in its column.
        </p>
      } @else {
        <p class="muted small" role="status">No alternative has been replayed yet.</p>
      }
    </rk-section>

    @if (rows().length) {
      <div class="charts">
        @if (delta().length) {
          <rk-mini-chart
            title="Cumulative difference from Keep"
            [unit]="ccy()"
            note="Keep = 0 · equity minus Keep's at the same stored instant · UTC time axis"
            [options]="deltaOptions()"
            [table]="deltaTable()"
            height="220px"
            testId="pi-alt-chart-delta"
          />
        } @else {
          <rk-mini-chart
            title="Account paths (equity)"
            [unit]="ccy()"
            note="Overlaid · UTC time axis (Keep's stored path does not share instants: no difference drawn)"
            [options]="equityOptions()"
            [table]="pathTable('equity')"
            height="220px"
            [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
            testId="pi-alt-chart-equity"
          />
        }
        <rk-mini-chart
          title="Underwater"
          unit="% below each path's peak"
          note="Overlaid · UTC time axis"
          [options]="underwaterOptions()"
          [table]="pathTable('underwater')"
          height="220px"
          [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
          testId="pi-alt-chart-underwater"
        />
        <rk-mini-chart
          title="Margin used"
          [unit]="ccy()"
          note="Overlaid · UTC time axis"
          [options]="marginOptions()"
          [table]="pathTable('margin')"
          height="220px"
          [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
          testId="pi-alt-chart-margin"
        />
      </div>

      <rk-section
        title="Uncertainty against Keep"
        hint="Paired daily differences over common blocks, independent episodes and cost sensitivity. An interval that includes zero is not a difference."
        [flush]="true"
      >
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Uncertainty table">
          <table class="rk-table" data-testid="pi-alt-uncertainty">
            <thead>
              <tr>
                <th scope="col">Alternative</th>
                <th scope="col" class="num">Mean daily difference ({{ ccy() }})</th>
                <th scope="col">Interval ({{ ccy() }})</th>
                <th scope="col" class="num">Blocks</th>
                <th scope="col" class="num">Largest block's share</th>
                <th scope="col" class="num">Independent episodes</th>
                <th scope="col">Cost sensitivity ({{ ccy() }})</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.dto.id) {
                @if (!r.isKeep) {
                  @if (unc(r.dto.ordinal); as u) {
                    <tr>
                      <th scope="row">{{ r.label }}</th>
                      <td class="num">
                        {{ signedMoney(u.paired?.paired?.result?.meanDifference, currency()) }}
                      </td>
                      <td>
                        {{ interval(u.paired?.paired?.result) }}
                        @if (u.paired?.paired?.result?.intervalIncludesZero) {
                          <rk-chip tone="warn" label="includes zero" size="sm" />
                        }
                      </td>
                      <td class="num">
                        {{ u.paired?.blocks ?? '—' }} × {{ u.paired?.blockLength ?? '—' }} days on
                        {{ u.paired?.clock ?? '—' }}
                      </td>
                      <td class="num">
                        {{ share(u.paired?.largestBlockShare) }}
                        @if (u.paired?.oneBlockExplains) {
                          <rk-chip tone="warn" label="one day explains it" size="sm" />
                        }
                      </td>
                      <td class="num">
                        {{ u.episodes?.count ?? '—' }}
                        @if (u.episodes?.provisional) {
                          <rk-chip tone="warn" label="provisional" size="sm" />
                        }
                        @if (u.episodes?.note) {
                          <span class="sub">{{ u.episodes?.note }}</span>
                        }
                      </td>
                      <td class="small">
                        @for (c of u.costSensitivity ?? []; track c.multiplier) {
                          <div>
                            costs ×{{ c.multiplier }}: {{ signedMoney(c.difference, currency())
                            }}{{ c.sameSignAsBase ? '' : ' (sign flips)' }}
                          </div>
                        } @empty {
                          <span class="muted">not recorded</span>
                        }
                      </td>
                    </tr>
                  } @else {
                    <tr>
                      <th scope="row">{{ r.label }}</th>
                      <td colspan="6" class="muted">
                        No uncertainty recorded for this alternative.
                      </td>
                    </tr>
                  }
                }
              }
            </tbody>
          </table>
        </div>
      </rk-section>

      <rk-section
        title="Is each difference comparable?"
        hint="A statistic is compared with Keep's only when their declarations match; a refusal names what differs."
      >
        @if (verdicts().length) {
          <ul class="list" data-testid="pi-alt-verdicts">
            @for (v of verdicts(); track $index) {
              <li>
                <strong>{{ v.alternative }}</strong>:
                @if (v.comparable === false) {
                  <span class="bad" data-testid="pi-alt-refused">{{
                    v.refusalReason || 'Refused.'
                  }}</span>
                } @else {
                  comparable with Keep ({{ v.declaration?.units ?? 'units not sent' }},
                  {{ v.declaration?.clock ?? 'clock not sent' }}, denominator
                  {{ v.declaration?.denominator ?? 'not sent' }})
                }
              </li>
            }
          </ul>
        } @else {
          <p class="muted small">The engine recorded no statistic verdicts for this comparison.</p>
        }
      </rk-section>

      @if (compliance().length || matrix().members.length) {
        <rk-section
          title="Rules and members"
          hint="Account rules (FR-P11) and each member's net in every path."
        >
          @if (compliance().length) {
            <details open>
              <summary>Account rules ({{ compliance().length }} alternatives assessed)</summary>
              <ul class="list" data-testid="pi-alt-compliance">
                @for (r of compliance(); track r.dto.id) {
                  <li>
                    <strong>{{ r.label }}</strong>: {{ r.compliance!.status }}
                    @if (r.compliance!.clockZoneId) {
                      · clock {{ r.compliance!.clockZoneId }}
                      {{ r.compliance!.dailyResetTime ?? '' }}
                    }
                    @for (b of r.compliance!.breaches ?? []; track $index) {
                      <br />Breach {{ utc(b.atUtc) }}: {{ b.rule }} {{ b.value }} vs limit
                      {{ b.limit }} — {{ b.detail }}
                    }
                    @if (r.compliance!.missing?.length) {
                      <br /><span class="warn"
                        >Missing: {{ r.compliance!.missing!.join('; ') }}</span
                      >
                    }
                  </li>
                }
              </ul>
            </details>
          }
          @if (matrix().members.length) {
            <details>
              <summary
                >Members in each path ({{ matrix().members.length }} members, net in
                {{ ccy() }})</summary
              >
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Members table">
                <table class="rk-table" data-testid="pi-alt-members">
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      @for (r of rows(); track r.dto.id) {
                        <th scope="col" class="num">{{ r.label }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of matrix().members; track m) {
                      <tr>
                        <th scope="row">{{ m }}</th>
                        @for (r of rows(); track r.dto.id) {
                          <td class="num">{{ cell(r.label, m) }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          }
        </rk-section>
      }
    }
    @if (comparison().tradingAccountId; as a) {
      <p class="foot">
        <a [routerLink]="['/portfolio-intelligence/accounts', a, 'timeline']"
          >The account's recorded timeline</a
        >
      </p>
    }
  `,
})
export class PiAlternativesComponent {
  readonly comparison = input.required<PortfolioComparisonDto>();
  readonly currency = input<string | null>(null);
  private readonly theme = inject(ThemeService);

  readonly money = money;
  readonly signedMoney = signedMoney;
  readonly pct = pct;
  readonly utc = utc;
  readonly subLabel = alternativeSubLabel;
  readonly more = signal(false);

  readonly ccy = computed(() => this.currency() || 'account currency');
  readonly rows = computed(() => keepFirst(alternativeRows(this.comparison())));
  readonly overlay = computed(() => overlaySeries(this.rows()));
  readonly delta = computed(() => deltaVsKeepSeries(this.rows()));
  readonly uncertainty = computed(() => uncertaintyOf(this.comparison()));
  /** Roadmap P2: hypothetical fills are labelled distinctly from recorded ones (counts from the DTO, else the stored result). */
  readonly fillRule = FILL_RULE;

  /** One colour per alternative, the same on every chart and swatch (kit: colour follows the entity). */
  private readonly slots = computed(() => rkAssignSlots(this.rows().map(alternativeKey)));
  private readonly dark = computed(() => this.theme.theme() === 'dark');
  colorOf(r: AlternativeRow): string {
    return rkSeriesColor(this.slots().get(alternativeKey(r)) ?? 0, this.dark());
  }
  private colorsFor(labels: readonly string[]): string[] {
    return labels.map((l) => {
      const r = this.rows().find((x) => x.label === l);
      return r ? this.colorOf(r) : rkSeriesColor(7, this.dark());
    });
  }

  fills(r: AlternativeRow): string | null {
    return fillCountsText(
      r.dto.recordedFills ?? r.result?.fills?.recorded ?? null,
      r.dto.hypotheticalFills ?? r.result?.fills?.hypothetical ?? null,
    );
  }

  readonly verdicts = computed(() => statisticVerdicts(this.uncertainty()));
  readonly matrix = computed(() => memberMatrix(this.rows()));
  readonly compliance = computed(() => this.rows().filter((r) => !!r.compliance));

  private readonly maxDelta = computed(() =>
    Math.max(0, ...this.rows().map((r) => Math.abs(r.vsKeep?.net ?? 0))),
  );
  private readonly maxCost = computed(() => Math.max(0, ...this.rows().map((r) => r.costs ?? 0)));
  deltaShare(r: AlternativeRow): number {
    const m = this.maxDelta();
    return m > 0 ? (Math.abs(r.vsKeep?.net ?? 0) / m) * 100 : 0;
  }
  costShare(r: AlternativeRow): number {
    const m = this.maxCost();
    return m > 0 ? ((r.costs ?? 0) / m) * 100 : 0;
  }

  private styled<T extends object>(o: T): T {
    return rkStyleChart(o, this.dark());
  }
  readonly deltaOptions = computed(() =>
    this.styled(
      deltaChart(this.delta(), this.currency(), this.colorsFor(this.delta().map((d) => d.label))),
    ),
  );
  readonly equityOptions = computed(() =>
    this.styled(
      overlayChart(
        this.overlay(),
        'equity',
        'equity',
        this.colorsFor(this.overlay().map((o) => o.label)),
      ),
    ),
  );
  readonly underwaterOptions = computed(() =>
    this.styled(
      overlayChart(
        this.overlay(),
        'underwater',
        '%',
        this.colorsFor(this.overlay().map((o) => o.label)),
      ),
    ),
  );
  readonly marginOptions = computed(() =>
    this.styled(
      overlayChart(
        this.overlay(),
        'margin',
        'margin',
        this.colorsFor(this.overlay().map((o) => o.label)),
      ),
    ),
  );

  readonly deltaTable = computed<RkChartTable>(() => {
    const series = this.delta();
    const times = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort();
    return {
      columns: ['Time (UTC)', ...series.map((s) => s.label)],
      rows: times.map((t) => [
        utc(t),
        ...series.map((s) => {
          const p = s.points.find((x) => x[0] === t);
          return p ? signedMoney(p[1]) : '—';
        }),
      ]),
    };
  });

  pathTable(pick: 'equity' | 'underwater' | 'margin'): RkChartTable {
    const series = this.overlay();
    const times = [...new Set(series.flatMap((s) => s[pick].map((p) => p[0])))].sort();
    return {
      columns: ['Time (UTC)', ...series.map((s) => s.label)],
      rows: times.map((t) => [
        utc(t),
        ...series.map((s) => {
          const p = (s[pick] as [string, number | null][]).find((x) => x[0] === t);
          if (!p || p[1] === null) return '—';
          return pick === 'underwater' ? pct(p[1]) : money(p[1]);
        }),
      ]),
    };
  }

  unc(ordinal: number) {
    return uncertaintyFor(this.uncertainty(), ordinal);
  }

  /** "[−12.00, +1.50] USD (moving-block bootstrap)" — the interval with the account currency. */
  interval(r: { low?: number; high?: number; method?: string } | null | undefined): string {
    if (!r || r.low === undefined || r.high === undefined) return '—';
    const ccy = this.currency();
    return `[${signedMoney(r.low)}, ${signedMoney(r.high)}]${ccy ? ' ' + ccy : ''}${r.method ? ` (${r.method})` : ''}`;
  }

  cell(label: string, member: string): string {
    const v = this.matrix().cells[label]?.[member];
    return v === undefined ? 'not in this path' : money(v, this.currency());
  }

  share(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`;
  }

  signed(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
  }
}
