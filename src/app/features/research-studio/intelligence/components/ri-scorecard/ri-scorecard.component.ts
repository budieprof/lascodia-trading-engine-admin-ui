import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { EChartsOption } from 'echarts';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkMiniChartComponent,
  signed,
  utcStamp,
  type RkChartTable,
} from '@shared/components/research-kit';

import { reliabilityAlt, reliabilityOptions, reliabilityTable } from '../../model/ri-calibration';
import { INTEL } from '../../model/ri-links';
import {
  BREAKDOWNS,
  FORECAST_LABEL,
  decisionsByKind,
  missingReasons,
  num,
  pct,
  skillTone,
  usedBands,
  words,
} from '../../model/ri-method';
import { rkToneOf } from '../../model/ri-states';
import type {
  ForecastKindView,
  ScorecardDocument,
  ScorecardGroup,
} from '../../types/ri-method.types';

type Dim = 'all' | 'overall' | 'byFamily' | 'byMarket' | 'byMethod';

interface GroupRow {
  g: ScorecardGroup;
  dim: string;
  /** The family key a `method/decisions?familyKey=` link filters on (families only). */
  family: string | null;
}

const FORECASTS = ['DecisionChange', 'Resolution', 'Durability'] as const;

/**
 * The RI-11 method-learning scorecard (FR-32, roadmap L2), restyled for the research kit: "Forecast quality" — the three
 * forecasts (decision change, resolution, durability) side by side, each with Brier against the prequential base rate and
 * its skill (signed; > 0 = better than the base rate), coverage = scored / (scored + missing) with every count, the ten
 * calibration bands with 95 % Wilson intervals and the Missing reasons (an operational end is Missing, never 0) — then
 * "By group": overall and by family, market and method, one value per column (Brier for all three forecasts, durable of
 * resolved, research budget units, compute / tokens / exposure buckets per durable resolution, false stops, exploration).
 * Hidden investigations were removed BEFORE the engine counted. Inline host styles only where the area sheet lacks them.
 */
@Component({
  selector: 'app-ri-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkMiniChartComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        font-size: 13px;
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        align-items: center;
        margin: 0 0 8px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 12px;
        margin-bottom: 12px;
      }
      .card {
        min-width: 0;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline);
        border-radius: var(--rk-radius, 10px);
        background: var(--rk-surface);
      }
      .card h4 {
        margin: 0 0 6px;
        font-size: 13px;
        font-weight: 650;
      }
      .figs {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 110px), 1fr));
        gap: 6px 12px;
        margin: 0 0 8px;
      }
      .figs dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .figs dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
        font-size: 15px;
        font-weight: 600;
      }
      .figs dd small {
        display: block;
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .cover {
        margin: 0 0 8px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .miss {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
        margin: 8px 0 0;
        font-size: 12px;
      }
      .none {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .dims {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 0 0 8px;
      }
      .dims button[aria-pressed='true'] {
        border-color: var(--accent);
        color: var(--accent);
        font-weight: 600;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .notes {
        margin: 8px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .h {
        margin: 12px 0 6px;
        font-size: 13.5px;
        font-weight: 650;
      }
    `,
  ],
  template: `
    @let d = doc();
    <p class="meta" data-testid="ri-sc-window">
      <span>Window {{ stamp(d.fromUtc) }} → {{ stamp(d.toUtc) }}</span>
      <span>computed {{ stamp(d.computedAtUtc) }}</span>
      <rk-chip kind="fact" key="rule" [label]="d.rule" [mono]="true" size="sm" />
    </p>
    @if (kinds().length) {
      <p class="meta" data-testid="ri-sc-kinds">
        Decisions:
        <span class="chips">
          @for (k of kinds(); track k.kind) {
            <rk-chip kind="count" [label]="words(k.kind) + ' ' + k.count" size="sm" />
          }
        </span>
      </p>
    }

    <h4 class="h">Forecast quality</h4>
    <div class="cards">
      @for (f of d.forecasts; track f.kind) {
        <section
          class="card"
          [attr.aria-label]="label(f.kind)"
          [attr.data-testid]="'ri-sc-forecast-' + f.kind"
        >
          <h4>{{ label(f.kind) }}</h4>
          <dl class="figs">
            <div>
              <dt>Brier</dt>
              <dd>{{ num(f.brier) }}<small>lower is better</small></dd>
            </div>
            <div>
              <dt>Base rate Brier</dt>
              <dd>{{ num(f.baseRateBrier) }}<small>prequential base rate</small></dd>
            </div>
            <div>
              <dt>Skill</dt>
              <dd>
                <span
                  [class]="'tone-' + skillTone(f.skill)"
                  [attr.data-testid]="'ri-sc-skill-' + f.kind"
                  ><rk-chip
                    [tone]="tone(skillTone(f.skill))"
                    [label]="'skill ' + skillText(f.skill)"
                    size="sm"
                /></span>
                <small>&gt; 0 beats the base rate</small>
              </dd>
            </div>
          </dl>
          <p class="cover" [attr.data-testid]="'ri-sc-coverage-' + f.kind">
            Coverage <strong>{{ pct(f.coverage) }}</strong> ({{ f.scored }} scored of
            {{ f.scored + f.missing }}; {{ f.missing }} missing, {{ f.ineligible }} ineligible,
            {{ f.pending }} pending)
          </p>
          @if (bands(f).length) {
            <!-- Reliability chart; the band table (same test id) sits behind its Table toggle. -->
            <rk-mini-chart
              [title]="'Calibration of ' + label(f.kind)"
              unit="% observed vs % forecast"
              [note]="
                'Bands with forecasts only; 95 % Wilson whiskers; dashed = perfect calibration · computed ' +
                stamp(d.computedAtUtc)
              "
              [options]="chart(f)"
              [table]="table(f)"
              [alt]="alt(f)"
              height="190px"
              [testId]="'ri-sc-reliability-' + f.kind"
              [tableTestId]="'ri-sc-bands-' + f.kind"
              [rowTestIdPrefix]="'ri-sc-band-' + f.kind"
            />
          } @else {
            <p class="none">No scored forecast yet: no calibration to show.</p>
          }
          @if (reasons(f).length) {
            <p class="miss" [attr.data-testid]="'ri-sc-missing-' + f.kind">
              Missing (never counted as 0):
              @for (r of reasons(f); track r.reason) {
                <rk-chip tone="warn" [label]="r.reason + ' · ' + r.count" size="sm" />
              }
            </p>
          }
        </section>
      }
    </div>

    <h4 class="h">By group</h4>
    <div class="dims" role="group" aria-label="Show groups">
      @for (o of dims; track o.key) {
        <button
          type="button"
          class="btn btn-sm"
          [attr.aria-pressed]="dim() === o.key"
          [attr.data-testid]="'ri-sc-dim-' + o.key"
          (click)="dim.set(o.key)"
        >
          {{ o.label }}
        </button>
      }
    </div>
    <div
      class="rk-table-wrap"
      tabindex="0"
      role="region"
      aria-label="Scorecard overall and by group table"
    >
      <table class="rk-table" data-testid="ri-sc-groups">
        <caption class="sr-only">
          Overall and by family, market and method; Brier against the base rate per forecast
        </caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th scope="col" class="num">Decisions</th>
            <th scope="col" class="num">Funded</th>
            <th scope="col" class="num">Deferred</th>
            <th scope="col" class="num">Rejected</th>
            <th scope="col" class="num">Coverage</th>
            @for (k of forecastKinds; track k) {
              <th scope="col" class="num">Brier {{ shortLabel(k) }} (vs base)</th>
            }
            <th scope="col" class="num">Durable of resolved</th>
            <th scope="col" class="num">Budget units per durable</th>
            <th scope="col" class="num">Compute s · tokens · buckets per durable</th>
            <th scope="col" class="num">False stops</th>
            <th scope="col" class="num">Exploration</th>
          </tr>
        </thead>
        <tbody>
          @for (r of groupRows(); track r.dim + r.g.key) {
            <tr [attr.data-testid]="'ri-sc-group-' + r.g.key">
              <th scope="row">
                @if (r.family) {
                  <a
                    [routerLink]="[intel, 'method', 'decisions']"
                    [queryParams]="{ familyKey: r.family }"
                    >{{ r.g.key }}</a
                  >
                } @else {
                  {{ r.g.key }}
                }
                <span class="sub">{{ r.dim }}</span>
              </th>
              <td class="num">{{ r.g.decisions }}</td>
              <td class="num">{{ r.g.funded }}</td>
              <td class="num">{{ r.g.deferred }}</td>
              <td class="num">{{ r.g.rejected }}</td>
              <td class="num">
                {{ pct(r.g.coverage) }}
                <span class="sub"
                  >{{ r.g.scored }} of {{ r.g.scored + r.g.missing }},
                  {{ r.g.pending }} pending</span
                >
              </td>
              @for (k of forecastKinds; track k) {
                <td class="num">
                  {{ num(brier(r.g, k)) }}
                  <span class="sub">vs {{ num(base(r.g, k)) }}</span>
                </td>
              }
              <td class="num">
                {{ r.g.durableResolutions }} of {{ r.g.resolved }}
                <span class="sub">{{ r.g.durablePending }} pending</span>
              </td>
              <td class="num">
                {{ num(r.g.budgetUnitsPerDurableResolution, 2) }}
                <span class="sub">{{ num(r.g.budgetUnits, 1) }} units spent</span>
              </td>
              <td class="num">
                {{ num(r.g.computeSecondsPerDurableResolution, 0) }} s ·
                {{ num(r.g.llmTokensPerDurableResolution, 0) }} ·
                {{ num(r.g.exposureBucketsPerDurableResolution, 1) }}
              </td>
              <td class="num">
                {{ pct(r.g.falseStopRate) }}
                <span class="sub">{{ r.g.falseStops }} of {{ r.g.stopsAsserted }}</span>
              </td>
              <td class="num">
                {{ pct(r.g.explorationShare) }}
                <span class="sub">{{ r.g.explorationFunded }} funded</span>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <p class="notes">
      Research budget units: the engine's combined measure of compute, model tokens and exposure
      buckets a decision spent. Groups count only investigations visible to you.
      @if (d.notes) {
        {{ d.notes }}
      }
    </p>
  `,
})
export class RiScorecardComponent {
  readonly doc = input.required<ScorecardDocument>();
  readonly intel = INTEL;
  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly skillTone = skillTone;
  readonly tone = rkToneOf;
  readonly forecastKinds = FORECASTS;
  readonly dims: { key: Dim; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'overall', label: 'Overall' },
    { key: 'byFamily', label: 'Family' },
    { key: 'byMarket', label: 'Market' },
    { key: 'byMethod', label: 'Method' },
  ];
  readonly dim = signal<Dim>('all');
  readonly kinds = computed(() => decisionsByKind(this.doc()));

  readonly groupRows = computed<GroupRow[]>(() => {
    const d = this.doc();
    const dim = this.dim();
    const out: GroupRow[] = [];
    if (dim === 'all' || dim === 'overall')
      out.push({ g: d.overall, dim: 'Overall', family: null });
    for (const b of BREAKDOWNS) {
      if (dim !== 'all' && dim !== b.key) continue;
      for (const g of d[b.key] ?? [])
        out.push({ g, dim: b.label, family: b.key === 'byFamily' ? g.key : null });
    }
    return out;
  });

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  skillText(v: number | null | undefined): string {
    return v === null || v === undefined ? 'not scored' : signed(v, '', 3);
  }
  label(kind: string): string {
    return FORECAST_LABEL[kind] ?? words(kind);
  }
  shortLabel(kind: string): string {
    return kind === 'DecisionChange' ? 'change' : kind === 'Resolution' ? 'resolve' : 'durable';
  }
  bands(f: ForecastKindView) {
    return usedBands(f);
  }
  private readonly theme = inject(ThemeService, { optional: true });
  /** One reliability chart + table per forecast kind, rebuilt only when the document or the theme changes. */
  private readonly reliability = computed(() => {
    const dark = this.theme?.theme() === 'dark';
    return new Map(
      this.doc().forecasts.map((f) => [
        f.kind,
        {
          options: reliabilityOptions(f, dark),
          table: reliabilityTable(f),
          alt: reliabilityAlt(f, this.label(f.kind)),
        },
      ]),
    );
  });
  chart(f: ForecastKindView): EChartsOption {
    return this.reliability().get(f.kind)?.options ?? {};
  }
  table(f: ForecastKindView): RkChartTable | null {
    return this.reliability().get(f.kind)?.table ?? null;
  }
  alt(f: ForecastKindView): string {
    return this.reliability().get(f.kind)?.alt ?? this.label(f.kind);
  }
  reasons(f: ForecastKindView) {
    return missingReasons(f);
  }
  brier(g: ScorecardGroup, kind: string): number | null {
    return g.brier?.[kind] ?? null;
  }
  base(g: ScorecardGroup, kind: string): number | null {
    return g.baseRateBrier?.[kind] ?? null;
  }
}
