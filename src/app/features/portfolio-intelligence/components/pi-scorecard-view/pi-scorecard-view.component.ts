import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { calibrationText, measuredText, ratioText } from '../../model/pi-observe';
import type { ScorecardGroup, ScorecardReport } from '../../types/pi-observe.types';

/**
 * The FR-P24 prospective scorecard: the decision POPULATION first (registered, pending, awaiting score, scored, unscorable
 * with its reasons, halted, non-prospective — unresolved outcomes are never dropped), then every measure WITH its
 * denominator, overall, by objective and by market environment, and the calibration. Only prospective scores count.
 */
@Component({
  selector: 'app-pi-scorecard-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    @let r = report();
    <section class="panel" aria-labelledby="pi-sc-pop-h" data-testid="pi-sc-population">
      <h3 id="pi-sc-pop-h">Population</h3>
      <dl class="kv">
        <dt>Registered</dt>
        <dd>{{ r.population.registered }}</dd>
        <dt>Pending (shadowing)</dt>
        <dd>{{ r.population.pending }}</dd>
        <dt>Awaiting score</dt>
        <dd>{{ r.population.awaitingScore }}</dd>
        <dt>Scored</dt>
        <dd data-testid="pi-sc-scored">{{ r.population.scored }}</dd>
        <dt>Unscorable</dt>
        <dd>
          {{ r.population.unscorable }}
          @for (u of unscorable(); track u.key) {
            <span class="small muted"> · {{ u.key }} {{ u.value }}</span>
          }
        </dd>
        <dt>Halted</dt>
        <dd>{{ r.population.halted }}</dd>
        <dt>Not prospective (excluded from every measure)</dt>
        <dd>{{ r.population.nonProspective }}</dd>
      </dl>
    </section>

    <section class="panel" aria-labelledby="pi-sc-over-h" data-testid="pi-sc-overall">
      <h3 id="pi-sc-over-h">Overall</h3>
      <p class="small" data-testid="pi-sc-calibration">Calibration: {{ calibration(r.overall) }}</p>
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Overall measures">
        <table class="tbl">
          <caption class="sr-only">
            Every measure with its denominator
          </caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Value (denominator)</th>
            </tr>
          </thead>
          <tbody>
            @for (m of rows(r.overall); track m.label) {
              <tr>
                <th scope="row">{{ m.label }}</th>
                <td [attr.data-testid]="'pi-sc-m-' + m.key">{{ m.value }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>

    @for (g of groups(); track g.title) {
      <section class="panel" [attr.aria-label]="g.title" [attr.data-testid]="'pi-sc-' + g.key">
        <h3>{{ g.title }}</h3>
        @if (g.rows.length) {
          <div class="tbl-wrap" tabindex="0" role="region" [attr.aria-label]="g.title">
            <table class="tbl">
              <caption class="sr-only">
                {{
                  g.title
                }}, each with its denominators
              </caption>
              <thead>
                <tr>
                  <th scope="col">
                    {{ g.key === 'objective' ? 'Objective' : 'Market environment' }}
                  </th>
                  <th scope="col">Decisions (changes / no change)</th>
                  <th scope="col">Incremental net (mean)</th>
                  <th scope="col">Keeping was right (mean)</th>
                  <th scope="col">Doing nothing better</th>
                  <th scope="col">False admissions</th>
                  <th scope="col">Calibration</th>
                </tr>
              </thead>
              <tbody>
                @for (x of g.rows; track x.objective + x.environment) {
                  <tr>
                    <th scope="row">{{ g.key === 'objective' ? x.objective : x.environment }}</th>
                    <td>{{ x.decisions }} ({{ x.changes }} / {{ x.noChange }})</td>
                    <td>{{ measured(x.incrementalNetMean) }}</td>
                    <td>{{ measured(x.noChangeValueMean) }}</td>
                    <td>{{ ratio(x.doingNothingBetter) }}</td>
                    <td>{{ ratio(x.falseAdmissions) }}</td>
                    <td class="small">{{ calibration(x) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">
            No scored decision in any
            {{ g.key === 'objective' ? 'objective' : 'market environment' }} yet.
          </p>
        }
      </section>
    }
    @for (n of r.notes; track $index) {
      <p class="small muted">{{ n }}</p>
    }
  `,
})
export class PiScorecardViewComponent {
  readonly report = input.required<ScorecardReport>();
  readonly measured = measuredText;
  readonly ratio = ratioText;

  readonly unscorable = computed(() =>
    Object.entries(this.report().population.unscorableReasons ?? {}).map(([key, value]) => ({
      key,
      value,
    })),
  );
  readonly groups = computed(() => [
    { key: 'objective', title: 'By objective', rows: this.report().byObjective ?? [] },
    { key: 'environment', title: 'By market environment', rows: this.report().byEnvironment ?? [] },
  ]);

  calibration(g: ScorecardGroup): string {
    return calibrationText(g.calibration);
  }

  rows(g: ScorecardGroup): { key: string; label: string; value: string }[] {
    return [
      {
        key: 'decisions',
        label: 'Decisions (changes / no change)',
        value: `${g.decisions} (${g.changes} / ${g.noChange})`,
      },
      {
        key: 'netTotal',
        label: 'Incremental net vs the incumbent (total)',
        value: measuredText(g.incrementalNetTotal),
      },
      {
        key: 'netMean',
        label: 'Incremental net (mean per decision)',
        value: measuredText(g.incrementalNetMean),
      },
      {
        key: 'noChange',
        label: 'No-change value vs the best sampled alternative',
        value: measuredText(g.noChangeValueMean),
      },
      {
        key: 'ddDepth',
        label: 'Drawdown depth change',
        value: measuredText(g.drawdownDepthChangePct),
      },
      {
        key: 'ddDuration',
        label: 'Drawdown duration change (days)',
        value: measuredText(g.drawdownDurationChangeDays),
      },
      {
        key: 'jointLoss',
        label: 'Joint-loss days change',
        value: measuredText(g.jointLossDaysChange),
      },
      { key: 'turnover', label: 'Turnover', value: measuredText(g.turnover) },
      { key: 'costs', label: 'Actual costs', value: measuredText(g.actualCosts) },
      { key: 'unused', label: 'Unused capacity share', value: measuredText(g.unusedCapacityShare) },
      { key: 'falseAdmissions', label: 'False admissions', value: ratioText(g.falseAdmissions) },
      { key: 'missed', label: 'Missed opportunities', value: ratioText(g.missedOpportunities) },
      {
        key: 'detection',
        label: 'Detection delay (hours)',
        value: measuredText(g.detectionDelayHours),
      },
      { key: 'retrieval', label: 'Retrieval score', value: measuredText(g.retrievalScore) },
      { key: 'numbers', label: 'Numbers score', value: measuredText(g.numbersScore) },
      {
        key: 'interpretation',
        label: 'Interpretation score',
        value: measuredText(g.interpretationScore),
      },
      { key: 'action', label: 'Action score', value: measuredText(g.actionScore) },
      {
        key: 'nothing',
        label: 'Doing nothing would have been better',
        value: ratioText(g.doingNothingBetter),
      },
    ];
  }
}
