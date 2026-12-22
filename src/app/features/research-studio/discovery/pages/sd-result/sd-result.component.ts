import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type WritableSignal,
} from '@angular/core';
import type { Observable } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import { RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  signed,
  utcStamp,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SdExportComponent } from '../../components/sd-export/sd-export.component';
import { seriesOption, seriesTable } from '../../model/sd-charts';
import { confirmationNeedsCapture, confirmationState, spacedAction } from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import { SdContextService } from '../../services/sd-context.service';
import type {
  CampaignShortlist,
  DiscoveryHandoffDto,
  DiscoveryRuleDesignDto,
  RuleConfirmationDto,
} from '../../types/sd.types';

/**
 * Result (vision §3.4 "Read the result", `GET campaigns/{id}/report`): the recommended action first, then the strongest
 * counterargument, the effect after costs, the remaining uncertainty and what could change the decision. Drill-downs:
 * charts, trades (the finalist against its parent), studies and findings, the input snapshot, failed checks, the
 * shortlist under the registered rule, the confirmation and handoff records, the portfolio judgement — and the source
 * with its replay manifest (Download, or Copy where downloads are blocked).
 */
@Component({
  selector: 'app-sd-result',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkMiniChartComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    SdExportComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (!rep() || rep()!.status === 'loading') {
      <rk-skeleton shape="facts" [count]="6" label="Loading the result…" />
    } @else if (rep()!.data; as r) {
      <rk-section title="Recommended action" tone="info" testId="sd-result-action">
        <p class="big" data-testid="sd-result-recommended">{{ action(r.recommendedAction) }}</p>
        <p class="m0">{{ r.recommendation }}</p>
        <p class="side">
          As of {{ stamp(r.asOfUtc) }} · family trial count
          {{ r.familyTrialCount ?? 'not sent' }} (every attempt of this and related campaigns)
        </p>
      </rk-section>

      <div class="pair">
        <rk-section title="Strongest counterargument" testId="sd-result-counter">
          <p class="m0">
            {{
              r.strongestCounterargument ??
                'None was recorded — treat that as a gap, not as agreement.'
            }}
          </p>
        </rk-section>
        <rk-section title="Effect after costs" testId="sd-result-effect">
          @if (r.effectAfterCosts; as e) {
            <p class="big">{{ e.value === null ? 'unknown' : sgn(e.value) + ' ' + e.unit }}</p>
            <p class="m0">{{ e.metric }} against {{ e.against }}</p>
            <p class="side">
              Interval
              {{
                e.low === null || e.high === null
                  ? 'not sent'
                  : sgn(e.low) + ' to ' + sgn(e.high) + ' ' + e.unit
              }}{{ e.intervalMethod ? ' (' + e.intervalMethod + ')' : '' }} · cost model
              {{ e.costModelKey ?? 'not sent' }}
            </p>
          } @else {
            <p class="m0 muted">No effect was measured (nothing reached evaluation after costs).</p>
          }
        </rk-section>
      </div>

      <div class="pair">
        <rk-section title="Remaining uncertainty" testId="sd-result-uncertainty">
          <ul class="list">
            @for (u of r.uncertainty; track $index) {
              <li>{{ u }}</li>
            } @empty {
              <li class="muted">None recorded.</li>
            }
          </ul>
        </rk-section>
        <rk-section title="What could change the decision" testId="sd-result-change">
          <ul class="list">
            @for (w of r.whatWouldChange; track $index) {
              <li>{{ w }}</li>
            } @empty {
              <li class="muted">None recorded.</li>
            }
          </ul>
        </rk-section>
      </div>

      @if (captureOff() && !r.confirmationId) {
        <p class="notice notice--warn" role="status" data-testid="sd-result-capture">
          <span
            ><strong>Confirmation needs exposure capture.</strong> Capture is off, so Confirm once
            refuses and no unspent history is spent; the result above is development and challenge
            evidence only.</span
          >
        </p>
      }

      <div class="pair">
        <rk-section title="Confirm once" testId="sd-result-confirmation">
          @if (r.confirmationId) {
            @if (confirmation().data; as k) {
              <div class="chips"><rk-chip [state]="cState(k.status)" /></div>
              <p class="m0">{{ k.dispositionReason ?? '' }}</p>
              <p class="side">
                {{ k.symbol }} {{ k.timeframe }} · window {{ stamp(k.windowFromUtc) }} →
                {{ stamp(k.windowToUtc) }} · deflated significance
                {{
                  k.deflatedSignificance === null ? 'not computed' : n(k.deflatedSignificance, 3)
                }}
                over {{ k.familyTrialCount }} trials · reserved {{ stamp(k.reservedAtUtc) }}
              </p>
            } @else {
              <rk-state [panel]="confirmation()" [compact]="true" />
            }
          } @else {
            <p class="m0 muted">
              No confirmation yet. It runs only as a gateway protocol step inside the campaign —
              there is no button for it.
            </p>
          }
        </rk-section>
        <rk-section title="Handoff" testId="sd-result-handoff">
          @if (r.handoffId) {
            @if (handoff().data; as h) {
              <p class="m0">
                {{ h.kind === 'PureRule' ? 'Pure rule' : 'Hybrid' }} →
                <a [routerLink]="['/strategies', h.strategyId]">strategy #{{ h.strategyId }}</a> ·
                {{ h.status }}
              </p>
              <p class="side">
                Draft + Paused for Phase 0 (no manual gate) · created {{ stamp(h.createdAtUtc) }}
                {{ h.firstPaperAtUtc ? '· first paper ' + stamp(h.firstPaperAtUtc) : '' }}
                {{ h.firstLiveAtUtc ? '· first live ' + stamp(h.firstLiveAtUtc) : '' }}
              </p>
            } @else {
              <rk-state [panel]="handoff()" [compact]="true" />
            }
          } @else {
            <p class="m0 muted">Nothing handed off.</p>
          }
        </rk-section>
      </div>

      @if (r.portfolio; as p) {
        <rk-section
          title="Portfolio judgement"
          [hint]="
            'Credit is measured against the best alternative that does not need the candidate: ' +
            p.bestAlternativeWithoutCandidate
          "
          [flush]="true"
          testId="sd-result-portfolio"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Portfolio paths table">
            <table class="rk-table">
              <caption class="sr-only">
                Portfolio paths from one frozen start
              </caption>
              <thead>
                <tr>
                  <th scope="col">Path</th>
                  <th scope="col" class="num">Net result</th>
                  <th scope="col" class="num">vs keep</th>
                  <th scope="col" class="num">vs best without</th>
                  <th scope="col">Risk limits</th>
                </tr>
              </thead>
              <tbody>
                @for (x of p.paths; track x.path) {
                  <tr>
                    <th scope="row">{{ x.path }}</th>
                    <td class="num">{{ n(x.netResult, 2) }}</td>
                    <td class="num">{{ sgn(x.differenceFromKeep) }}</td>
                    <td class="num">{{ sgn(x.differenceFromBestWithout) }}</td>
                    <td>
                      <rk-chip
                        [tone]="x.withinRiskLimits ? 'ok' : 'bad'"
                        [label]="x.withinRiskLimits ? 'Within' : 'Breached'"
                        size="sm"
                      />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="side" style="padding: 0 14px 10px">
            Candidate credit {{ sgn(p.candidateCredit) }} · recommendation {{ p.recommendation }}
            {{ p.reconstructable ? '' : '· NOT reconstructable from the frozen start' }}
            {{ p.firstDivergence ? '· first divergence ' + p.firstDivergence : '' }}
            · {{ p.displacedTradeIds.length }} displaced trades ·
            <a [routerLink]="['/portfolio-intelligence/comparisons', p.comparisonId]"
              >comparison #{{ p.comparisonId }}</a
            >
          </p>
        </rk-section>
      }

      <rk-section title="Charts" testId="sd-result-charts">
        @if (r.series.length) {
          <rk-mini-chart
            title="Evidence over time"
            [unit]="r.series[0].unit"
            note="UTC · development and challenge windows only"
            [options]="chartOptions()"
            [table]="chartTable()"
          />
        } @else {
          <p class="m0 muted">The report carries no series.</p>
        }
      </rk-section>

      <div class="pair">
        <rk-section title="Trades and source" testId="sd-result-source">
          @if (r.finalistDesignId) {
            <p class="m0">
              Finalist: attempt #{{ r.finalistAttemptId }} ·
              <a [routerLink]="['/research-studio/builder', r.finalistDesignId]"
                >design #{{ r.finalistDesignId }}</a
              >
              @if (r.parentDesignId) {
                ·
                <a
                  [routerLink]="[
                    '/research-studio/builder',
                    r.finalistDesignId,
                    'compare',
                    r.parentDesignId,
                  ]"
                  data-testid="sd-result-compare"
                  >trades against the parent</a
                >
              }
            </p>
            @if (finalist().data; as d) {
              <div style="margin-top: 8px">
                <app-sd-export [design]="d" [canBuild]="ctx.canBuild()" />
              </div>
              <p class="lbl" style="margin-top: 10px">
                Input snapshot (effective inputs the run used)
              </p>
              <pre class="pre" data-testid="sd-result-inputs">{{
                pretty(d.effectiveInputsJson)
              }}</pre>
            } @else {
              <rk-state [panel]="finalist()" [compact]="true" />
            }
          } @else {
            <p class="m0 muted">No finalist: nothing survived the registered rule.</p>
          }
        </rk-section>

        <rk-section title="Studies and findings" testId="sd-result-links">
          <ul class="list">
            @for (s of r.studyIds; track s) {
              <li>
                <a [routerLink]="['/research-studio', s]">Study #{{ s }}</a>
              </li>
            }
            @for (f of r.findingIds; track f) {
              <li>
                <a [routerLink]="['/research-studio/intelligence/findings', f]">Finding #{{ f }}</a>
              </li>
            }
            @if (!r.studyIds.length && !r.findingIds.length) {
              <li class="muted">No study or finding is linked.</li>
            }
          </ul>
        </rk-section>
      </div>

      <rk-section
        title="Failed checks"
        [count]="r.failedChecks.length"
        countNoun="checks"
        [flush]="r.failedChecks.length > 0"
        testId="sd-result-failed"
      >
        @if (r.failedChecks.length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Failed checks table">
            <table class="rk-table">
              <caption class="sr-only">
                Failed checks
              </caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col">Detail</th>
                  <th scope="col">Attempt</th>
                  <th scope="col">Family</th>
                </tr>
              </thead>
              <tbody>
                @for (f of r.failedChecks; track $index) {
                  <tr>
                    <th scope="row">
                      <code>{{ f.check }}</code>
                    </th>
                    <td class="wrap">{{ f.detail }}</td>
                    <td>{{ f.attemptId ? '#' + f.attemptId : '—' }}</td>
                    <td>
                      @if (f.familyId) {
                        <a
                          [routerLink]="['/research-studio/campaigns', c.id(), 'families']"
                          [queryParams]="{ family: f.familyId }"
                          >#{{ f.familyId }}</a
                        >
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="m0 muted">No check failed on the finalist.</p>
        }
      </rk-section>

      <rk-section
        title="Shortlist under the registered rule"
        [flush]="(shortlist().data?.entries?.length ?? 0) > 0"
        testId="sd-result-shortlist"
      >
        @if (shortlist().data; as sl) {
          @if (sl.entries.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Shortlist table">
              <table class="rk-table">
                <caption class="sr-only">
                  Shortlist
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Attempt</th>
                    <th scope="col" class="num">Pareto rank</th>
                    <th scope="col" class="num">Rule rank</th>
                    <th scope="col">Constraints</th>
                    <th scope="col">Challenge</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of sl.entries; track e.id) {
                    <tr [attr.data-testid]="'sd-sl-' + e.attemptId">
                      <th scope="row">
                        #{{ e.attemptId }}
                        @if (e.attemptId === sl.finalistAttemptId) {
                          <div><rk-chip tone="accent" label="Finalist" size="sm" /></div>
                        }
                      </th>
                      <td class="num">{{ e.paretoRank }}</td>
                      <td class="num">{{ e.ruleRank ?? '—' }}</td>
                      <td class="wrap">
                        @for (k of e.constraints; track k.key) {
                          <div [class]="k.passed ? 'tone-ok' : 'tone-bad'">
                            {{ k.passed ? '✓' : '✗' }} {{ k.key }} {{ k.op }} {{ k.value }} (actual
                            {{ k.actual ?? 'unknown' }})
                          </div>
                        }
                      </td>
                      <td class="wrap">
                        {{
                          e.challenge
                            ? e.challenge.survived
                              ? 'Survived'
                              : 'Failed: ' + (e.challenge.failedCheck ?? 'not named')
                            : 'not challenged'
                        }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="m0 muted" style="padding: 10px 14px">
              Nothing passed the constraints. {{ sl.constraintFailures.join(' · ') }}
            </p>
          }
        } @else {
          <rk-state [panel]="shortlist()" [compact]="true" (retry)="loadShortlist()" />
        }
      </rk-section>
    } @else {
      <rk-state
        [panel]="rep()!"
        emptyText="No report yet: it is written when the campaign returns or hands off."
        (retry)="c.loadReport(true)"
      />
    }
  `,
})
export class SdResultTabComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  readonly ctx = inject(SdContextService);
  private readonly api = inject(SdApiService);
  private readonly theme = inject(ThemeService);

  readonly rep = this.c.report;
  readonly shortlist = signal<PanelState<CampaignShortlist>>(LOADING);
  readonly confirmation = signal<PanelState<RuleConfirmationDto>>(IDLE);
  readonly handoff = signal<PanelState<DiscoveryHandoffDto>>(IDLE);
  readonly finalist = signal<PanelState<DiscoveryRuleDesignDto>>(IDLE);
  private linked = '';

  readonly captureOff = computed(() => confirmationNeedsCapture(this.ctx.settings()) === true);
  readonly chartOptions = computed(() =>
    seriesOption(this.rep()?.data?.series ?? [], this.theme.theme() === 'dark'),
  );
  readonly chartTable = computed(() => seriesTable(this.rep()?.data?.series ?? []));

  constructor() {
    effect(() => {
      const r = this.rep()?.data;
      if (!r) return;
      const key = `${r.confirmationId}:${r.handoffId}:${r.finalistDesignId}`;
      if (key === this.linked) return;
      untracked(() => {
        this.linked = key;
        if (r.confirmationId) this.read(this.api.confirmation(r.confirmationId), this.confirmation);
        if (r.handoffId) this.read(this.api.handoff(r.handoffId), this.handoff);
        if (r.finalistDesignId) this.read(this.api.design(r.finalistDesignId), this.finalist);
      });
    });
  }

  ngOnInit(): void {
    this.c.loadReport();
    this.loadShortlist();
  }

  loadShortlist(): void {
    this.read(this.api.shortlist(this.c.id()), this.shortlist);
  }

  private read<T>(obs: Observable<ResponseData<T>>, target: WritableSignal<PanelState<T>>): void {
    target.set(LOADING);
    obs.subscribe({
      next: (r) => target.set(envelopeState(r, 'The engine refused the read.', () => false)),
      error: (e) => target.set(failureState(e)),
    });
  }

  action(a: string): string {
    return spacedAction(a);
  }
  cState(s: string) {
    return confirmationState(s);
  }
  stamp(s: string): string {
    return utcStamp(s);
  }
  n(v: number, d: number): string {
    return num(v, d);
  }
  sgn(v: number): string {
    return signed(v, '', 2);
  }
  pretty(json: string): string {
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  }
}
