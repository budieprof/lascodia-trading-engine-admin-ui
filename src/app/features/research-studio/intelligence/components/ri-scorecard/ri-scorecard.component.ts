import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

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
import type {
  ForecastKindView,
  ScorecardDocument,
  ScorecardGroup,
} from '../../types/ri-method.types';

/**
 * The RI-11 method-learning scorecard (FR-32, roadmap L2): the three forecasts — decision change, resolution, durability — each
 * with its scored / missing / ineligible / pending counts, coverage = scored / (scored + missing), Brier against the prequential
 * base rate (skill > 0 = better than the base rate), ten calibration bands with 95 % Wilson intervals and the Missing reasons
 * (an operational end is Missing, never 0); then overall and by family, market and method: resolutions, durable resolutions,
 * research budget per durable resolution, false stops and the exploration share. Hidden investigations were removed BEFORE the
 * engine counted.
 */
@Component({
  selector: 'app-ri-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @let d = doc();
    <p class="small muted" data-testid="ri-sc-window">
      {{ d.fromUtc }} → {{ d.toUtc }} UTC · computed {{ d.computedAtUtc }} UTC · rule {{ d.rule }}
    </p>
    @if (kinds().length) {
      <p class="small" data-testid="ri-sc-kinds">
        Decisions:
        @for (k of kinds(); track k.kind) {
          <span class="pill">{{ words(k.kind) }} {{ k.count }}</span>
        }
      </p>
    }
    @for (f of d.forecasts; track f.kind) {
      <section
        class="panel"
        [attr.aria-label]="label(f.kind)"
        [attr.data-testid]="'ri-sc-forecast-' + f.kind"
      >
        <h4>{{ label(f.kind) }}</h4>
        <dl class="kv">
          <dt>Brier vs base rate</dt>
          <dd>
            {{ num(f.brier) }} against {{ num(f.baseRateBrier) }}
            <span
              class="pill"
              [class]="'pill tone-' + skillTone(f.skill)"
              [attr.data-testid]="'ri-sc-skill-' + f.kind"
            >
              skill {{ num(f.skill, 3) }}
            </span>
          </dd>
          <dt>Coverage</dt>
          <dd [attr.data-testid]="'ri-sc-coverage-' + f.kind">
            {{ pct(f.coverage) }} ({{ f.scored }} scored of {{ f.scored + f.missing }};
            {{ f.missing }} missing, {{ f.ineligible }} ineligible, {{ f.pending }} pending)
          </dd>
        </dl>
        @if (bands(f).length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            [attr.aria-label]="'Calibration of ' + label(f.kind)"
          >
            <table class="tbl" [attr.data-testid]="'ri-sc-bands-' + f.kind">
              <caption class="sr-only">
                Calibration bands with 95 % Wilson intervals
              </caption>
              <thead>
                <tr>
                  <th scope="col">Band</th>
                  <th scope="col">Forecasts</th>
                  <th scope="col">Mean forecast</th>
                  <th scope="col">Observed</th>
                  <th scope="col">95 % interval</th>
                </tr>
              </thead>
              <tbody>
                @for (b of bands(f); track b.band) {
                  <tr>
                    <th scope="row">{{ pct(b.from, 0) }}–{{ pct(b.to, 0) }}</th>
                    <td>{{ b.n }}</td>
                    <td>{{ pct(b.meanProbability) }}</td>
                    <td>{{ pct(b.observed) }}</td>
                    <td>{{ pct(b.wilsonLower) }} … {{ pct(b.wilsonUpper) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No scored forecast yet: no calibration to show.</p>
        }
        @if (reasons(f).length) {
          <p class="small" [attr.data-testid]="'ri-sc-missing-' + f.kind">
            Missing (never counted as 0):
            @for (r of reasons(f); track r.reason) {
              <span class="pill tone-warn">{{ r.reason }} · {{ r.count }}</span>
            }
          </p>
        }
      </section>
    }

    <div class="tbl-wrap" tabindex="0" role="region" aria-label="Scorecard overall and by group">
      <table class="tbl" data-testid="ri-sc-groups">
        <caption>
          Overall and by family, market and method
        </caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th scope="col">Funded · deferred · rejected</th>
            <th scope="col">Coverage</th>
            <th scope="col">Brier (decision change) vs base</th>
            <th scope="col">Durable resolutions</th>
            <th scope="col">Budget per durable</th>
            <th scope="col">False stops</th>
            <th scope="col">Exploration</th>
          </tr>
        </thead>
        <tbody>
          <ng-container
            *ngTemplateOutlet="row; context: { $implicit: d.overall, dim: 'Overall' }"
          />
          @for (b of breakdowns; track b.key) {
            @for (g of d[b.key]; track g.key) {
              <ng-container *ngTemplateOutlet="row; context: { $implicit: g, dim: b.label }" />
            }
          }
        </tbody>
      </table>
    </div>
    <ng-template #row let-g let-dim="dim">
      <tr [attr.data-testid]="'ri-sc-group-' + g.key">
        <th scope="row">
          {{ g.key }} <span class="small muted">{{ dim }}</span>
        </th>
        <td>
          {{ g.funded }} · {{ g.deferred }} · {{ g.rejected }}
          <span class="small muted">of {{ g.decisions }}</span>
        </td>
        <td>
          {{ pct(g.coverage) }}
          <span class="small muted"
            >({{ g.scored }}/{{ g.scored + g.missing }}, {{ g.pending }} pending)</span
          >
        </td>
        <td>{{ num(brier(g, 'DecisionChange')) }} vs {{ num(base(g, 'DecisionChange')) }}</td>
        <td>
          {{ g.durableResolutions }} of {{ g.resolved }} resolved
          <span class="small muted">({{ g.durablePending }} pending)</span>
        </td>
        <td>
          {{ num(g.budgetUnitsPerDurableResolution, 2) }}
          <span class="small muted">({{ num(g.budgetUnits, 1) }} units)</span>
        </td>
        <td>{{ g.falseStops }} of {{ g.stopsAsserted }} ({{ pct(g.falseStopRate) }})</td>
        <td>
          {{ pct(g.explorationShare) }} <span class="small muted">({{ g.explorationFunded }})</span>
        </td>
      </tr>
    </ng-template>
    @if (d.notes) {
      <p class="small muted">{{ d.notes }}</p>
    }
  `,
  imports: [NgTemplateOutlet],
})
export class RiScorecardComponent {
  readonly doc = input.required<ScorecardDocument>();
  readonly breakdowns = BREAKDOWNS;
  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly skillTone = skillTone;
  readonly kinds = computed(() => decisionsByKind(this.doc()));

  label(kind: string): string {
    return FORECAST_LABEL[kind] ?? words(kind);
  }
  bands(f: ForecastKindView) {
    return usedBands(f);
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
