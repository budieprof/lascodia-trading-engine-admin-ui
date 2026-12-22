import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';

import { barsChart, overlayChart } from '../../model/pi-charts';
import {
  FILL_RULE,
  alternativeRows,
  fillCountsText,
  intervalText,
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
 * Alternatives side by side (FR-P06): Keep (the incumbent), Reduce-and-leave-unused (the control), Add / Substitute,
 * Change policy and Defer, all replayed from ONE frozen starting state on the account's cost model. Overlaid account
 * paths, underwater and margin; costs, concentration and missed signals per alternative; every alternative's difference
 * from the incumbent; the statistic verdicts (a refused comparison shows its reason, and no difference is claimed); the
 * uncertainty (paired differences over common blocks, independent episodes, cost sensitivity) and rule compliance.
 */
@Component({
  selector: 'app-pi-alternatives',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ChartCardComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-alt-title">
      <h3 id="pi-alt-title">Alternatives side by side</h3>
      @if (rows().length) {
        <div
          class="tbl-wrap"
          tabindex="0"
          role="region"
          aria-label="Table — scrolls sideways when narrow"
        >
          <table class="tbl" data-testid="pi-alt-table">
            <caption class="small muted">
              Every alternative starts from the same frozen state; amounts in
              {{
                currency() || 'account currency'
              }}, net of simulated costs. Δ = difference from Keep (the incumbent).
            </caption>
            <thead>
              <tr>
                <th scope="col">Alternative</th>
                <th scope="col">Account net</th>
                <th scope="col">Δ net vs Keep</th>
                <th scope="col">Incumbents / candidate</th>
                <th scope="col">Max drawdown</th>
                <th scope="col">Δ drawdown (pp)</th>
                <th scope="col">Costs</th>
                <th scope="col">Peak margin</th>
                <th scope="col">Peak concentration</th>
                <th scope="col">Missed signals</th>
                <th scope="col">Unused budget</th>
                <th scope="col">Fills (recorded · hypothetical)</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.dto.id) {
                <tr [attr.data-testid]="'pi-alt-row-' + r.kind">
                  <th scope="row">
                    {{ r.label }}<br />
                    <span class="muted small">{{ r.kindLabel }} · {{ r.role }}</span>
                  </th>
                  <td>{{ money(r.net) }}</td>
                  <td
                    [class.ok]="(r.vsKeep?.net ?? 0) > 0"
                    [class.bad]="(r.vsKeep?.net ?? 0) < 0"
                    [attr.data-testid]="'pi-alt-delta-' + r.kind"
                  >
                    {{ r.isKeep ? '—' : signedMoney(r.vsKeep?.net) }}
                  </td>
                  <td>
                    {{ money(r.incumbentNet) }} /
                    {{
                      r.candidateNet === null || r.candidateNet === 0 ? '—' : money(r.candidateNet)
                    }}
                  </td>
                  <td>{{ pct(r.maxDrawdownPct) }}</td>
                  <td>{{ r.isKeep ? '—' : signed(r.vsKeep?.drawdownPp) }}</td>
                  <td>{{ money(r.costs) }}</td>
                  <td>{{ pct(r.peakMarginUsePct) }}</td>
                  <td>{{ share(r.peakConcentration) }}</td>
                  <td>
                    {{ r.missed ?? '—'
                    }}{{ r.collisions !== null ? ' (' + r.collisions + ' collisions)' : '' }}
                  </td>
                  <td>{{ share(r.unusedBudgetShare) }}</td>
                  <td class="small" [attr.data-testid]="'pi-alt-fills-' + r.kind">
                    {{ fills(r) ?? 'not labelled' }}
                  </td>
                  <td class="small">
                    @if (r.ruledOut) {
                      <span class="pill tone-bad">Ruled out</span> {{ r.ruledOut }}
                    } @else if (r.evidenceRejected) {
                      <span class="pill tone-bad">Evidence rejected</span> information used before
                      it was available
                    } @else if (r.compliance?.status === 'Breached') {
                      <span class="pill tone-bad">Rule breached</span>
                    } @else if (r.compliance?.status === 'Incomplete') {
                      <span class="pill tone-warn">Compliance incomplete</span>
                    } @else {
                      <span class="pill tone-ok">Ran</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="small muted" data-testid="pi-alt-fill-rule">Fills: {{ fillRule }}.</p>

        <div class="grid2">
          <app-chart-card
            title="Account paths (equity)"
            subtitle="Overlaid, UTC time axis"
            [options]="equityOptions()"
            height="280px"
            [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
          />
          <app-chart-card
            title="Underwater"
            subtitle="Drawdown from each path's peak (%)"
            [options]="underwaterOptions()"
            height="280px"
            [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
          />
          <app-chart-card
            title="Margin used"
            subtitle="Overlaid, UTC time axis"
            [options]="marginOptions()"
            height="280px"
            [emptyMessage]="overlay().length ? null : 'No stored path for these alternatives.'"
          />
          <app-chart-card title="Costs per alternative" [options]="costOptions()" height="280px" />
          <app-chart-card
            title="Missed signals per alternative"
            subtitle="Opportunities refused in each path"
            [options]="missedOptions()"
            height="280px"
          />
          <app-chart-card
            title="Peak concentration"
            subtitle="Largest share of open risk held by one member"
            [options]="concentrationOptions()"
            height="280px"
          />
        </div>

        @if (matrix().members.length) {
          <section aria-labelledby="pi-alt-members">
            <h4 id="pi-alt-members">Members in each path (net)</h4>
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-alt-members">
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    @for (r of rows(); track r.dto.id) {
                      <th scope="col">{{ r.label }}</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (m of matrix().members; track m) {
                    <tr>
                      <th scope="row">{{ m }}</th>
                      @for (r of rows(); track r.dto.id) {
                        <td>{{ cell(r.label, m) }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section aria-labelledby="pi-alt-stats">
          <h4 id="pi-alt-stats">Is each difference comparable?</h4>
          @if (verdicts().length) {
            <ul class="small" data-testid="pi-alt-verdicts">
              @for (v of verdicts(); track $index) {
                <li>
                  <strong>{{ v.alternative }}</strong>:
                  @if (v.comparable === false) {
                    <span class="bad" data-testid="pi-alt-refused">{{
                      v.refusalReason || 'Refused.'
                    }}</span>
                  } @else {
                    comparable with Keep ({{ v.declaration?.units ?? '' }},
                    {{ v.declaration?.clock ?? '' }}, denominator
                    {{ v.declaration?.denominator ?? '' }})
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="muted small">
              The engine recorded no statistic verdicts for this comparison.
            </p>
          }
        </section>

        <section aria-labelledby="pi-alt-unc">
          <h4 id="pi-alt-unc">Uncertainty against Keep</h4>
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-alt-uncertainty">
              <thead>
                <tr>
                  <th scope="col">Alternative</th>
                  <th scope="col">Paired daily difference (mean, interval)</th>
                  <th scope="col">Blocks</th>
                  <th scope="col">Largest block's share</th>
                  <th scope="col">Independent episodes</th>
                  <th scope="col">Cost sensitivity</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.dto.id) {
                  @if (!r.isKeep) {
                    @if (unc(r.dto.ordinal); as u) {
                      <tr>
                        <th scope="row">{{ r.label }}</th>
                        <td>
                          {{ u.paired?.paired?.result?.meanDifference ?? '—' }}
                          {{ intervalText(u.paired?.paired?.result) }}
                          @if (u.paired?.paired?.result?.intervalIncludesZero) {
                            <span class="pill tone-warn">includes zero</span>
                          }
                        </td>
                        <td>
                          {{ u.paired?.blocks ?? '—' }} × {{ u.paired?.blockLength ?? '—' }} on
                          {{ u.paired?.clock ?? '—' }}
                        </td>
                        <td>
                          {{ share(u.paired?.largestBlockShare) }}
                          @if (u.paired?.oneBlockExplains) {
                            <span class="pill tone-warn">one day explains it</span>
                          }
                        </td>
                        <td>
                          {{ u.episodes?.count ?? '—' }}
                          @if (u.episodes?.provisional) {
                            <span class="pill tone-warn">provisional</span>
                          }
                          <span class="small muted">{{ u.episodes?.note ?? '' }}</span>
                        </td>
                        <td class="small">
                          @for (c of u.costSensitivity ?? []; track c.multiplier) {
                            ×{{ c.multiplier }}: {{ signedMoney(c.difference)
                            }}{{ c.sameSignAsBase ? '' : ' (sign flips)' }};
                          }
                        </td>
                      </tr>
                    } @else {
                      <tr>
                        <th scope="row">{{ r.label }}</th>
                        <td colspan="5" class="muted">
                          No uncertainty recorded for this alternative.
                        </td>
                      </tr>
                    }
                  }
                }
              </tbody>
            </table>
          </div>
        </section>

        @if (compliance().length) {
          <section aria-labelledby="pi-alt-rules">
            <h4 id="pi-alt-rules">Account rules (FR-P11)</h4>
            <ul class="small" data-testid="pi-alt-compliance">
              @for (r of compliance(); track r.dto.id) {
                <li>
                  <strong>{{ r.label }}</strong>: {{ r.compliance!.status }}
                  @if (r.compliance!.clockZoneId) {
                    · clock {{ r.compliance!.clockZoneId }} {{ r.compliance!.dailyResetTime ?? '' }}
                  }
                  @for (b of r.compliance!.breaches ?? []; track $index) {
                    <br />Breach {{ utc(b.atUtc) }}: {{ b.rule }} {{ b.value }} vs limit
                    {{ b.limit }} — {{ b.detail }}
                  }
                  @if (r.compliance!.missing?.length) {
                    <br /><span class="warn">Missing: {{ r.compliance!.missing!.join('; ') }}</span>
                  }
                </li>
              }
            </ul>
          </section>
        }
      } @else {
        <p class="muted small" role="status">No alternative has been replayed yet.</p>
      }
      @if (comparison().tradingAccountId; as a) {
        <p class="small">
          <a [routerLink]="['/portfolio-intelligence/accounts', a, 'timeline']"
            >The account's recorded timeline</a
          >
        </p>
      }
    </section>
  `,
})
export class PiAlternativesComponent {
  readonly comparison = input.required<PortfolioComparisonDto>();
  readonly currency = input<string | null>(null);

  readonly money = money;
  readonly signedMoney = signedMoney;
  readonly pct = pct;
  readonly utc = utc;
  readonly intervalText = intervalText;

  readonly rows = computed(() => alternativeRows(this.comparison()));
  readonly overlay = computed(() => overlaySeries(this.rows()));
  readonly uncertainty = computed(() => uncertaintyOf(this.comparison()));
  /** Roadmap P2: hypothetical fills are labelled distinctly from recorded ones (counts from the DTO, else the stored result). */
  readonly fillRule = FILL_RULE;

  fills(r: AlternativeRow): string | null {
    return fillCountsText(
      r.dto.recordedFills ?? r.result?.fills?.recorded ?? null,
      r.dto.hypotheticalFills ?? r.result?.fills?.hypothetical ?? null,
    );
  }

  readonly verdicts = computed(() => statisticVerdicts(this.uncertainty()));
  readonly matrix = computed(() => memberMatrix(this.rows()));
  readonly compliance = computed(() => this.rows().filter((r) => !!r.compliance));

  readonly equityOptions = computed(() => overlayChart(this.overlay(), 'equity', 'equity'));
  readonly underwaterOptions = computed(() => overlayChart(this.overlay(), 'underwater', '%'));
  readonly marginOptions = computed(() => overlayChart(this.overlay(), 'margin', 'margin'));
  readonly costOptions = computed(() =>
    barsChart(
      this.rows().map((r) => r.label),
      this.rows().map((r) => r.costs),
      'costs',
    ),
  );
  readonly missedOptions = computed(() =>
    barsChart(
      this.rows().map((r) => r.label),
      this.rows().map((r) => r.missed),
      'missed signals',
    ),
  );
  readonly concentrationOptions = computed(() =>
    barsChart(
      this.rows().map((r) => r.label),
      this.rows().map((r) => (r.peakConcentration === null ? null : r.peakConcentration * 100)),
      '% of open risk',
    ),
  );

  unc(ordinal: number) {
    return uncertaintyFor(this.uncertainty(), ordinal);
  }

  cell(label: string, member: string): string {
    const v = this.matrix().cells[label]?.[member];
    return v === undefined ? 'not in this path' : money(v);
  }

  share(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`;
  }

  signed(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
  }
}
