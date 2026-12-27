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
  shortSha,
  signed,
  spaced,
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
import { foldsOption, foldsTable } from '../../model/sd-charts';
import {
  attemptState,
  confirmationNeedsCapture,
  confirmationState,
  endedInsteadOfResume,
  insufficientEvidenceOf,
  outcomeState,
  spacedAction,
  windowQuery,
} from '../../model/sd-logic';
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
 * counterargument, the effect after costs (null until the one-time confirmation — development figures are never the
 * effect), the remaining uncertainty and what could change the decision. Drill-downs: every attempt counted by outcome,
 * the finalist's development folds (labelled development), trades (the finalist against its parent), findings, the input
 * snapshot, failed checks, the shortlist under the registered rule with each challenge check, the confirmation and handoff
 * records, the portfolio judgement when one is recorded — and the source with its replay manifest.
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
        @if (endedText(r); as text) {
          <p class="big" data-testid="sd-result-recommended">Not fully searched</p>
          <p class="m0">{{ text }}</p>
        } @else {
          <p class="big" data-testid="sd-result-recommended">{{ action(r.recommendedAction) }}</p>
          <p class="m0">{{ r.recommendation }}</p>
        }
        <div class="chips" style="margin-top: 6px">
          <rk-chip [state]="outcome(r.outcome)" size="sm" />
          <rk-chip kind="fact" size="sm" [label]="'Stage ' + r.stage + ' · ' + r.status" />
          @if (!endedText(r)) {
            <rk-chip kind="fact" [mono]="true" size="sm" [label]="r.recommendedAction" />
          }
        </div>
        @if (evidenceOf(r.outcome, r.outcomeReason); as ev) {
          <div data-testid="sd-result-insufficient">
            <p class="m0">
              <strong>Insufficient evidence — never a pass.</strong> Nothing was admitted; the
              engine named what it would need to judge.
            </p>
            @if (ev.missing.length) {
              <ul class="list" data-testid="sd-result-missing">
                @for (m of ev.missing; track $index) {
                  <li>{{ m }}</li>
                }
              </ul>
            } @else if (r.outcomeReason) {
              <p class="side">Reason: {{ r.outcomeReason }}</p>
            }
            @if (ev.searchEnd) {
              <p class="side" data-testid="sd-result-search-end">
                The search's own end, replaced by this ending: {{ ev.searchEnd }}
              </p>
            }
          </div>
        } @else if (r.outcomeReason) {
          <p class="side">Reason: {{ r.outcomeReason }}</p>
        }
        @if (r.handedOffStrategyId) {
          <p class="side">
            Handed off as
            <a [routerLink]="['/strategies', r.handedOffStrategyId]"
              >strategy #{{ r.handedOffStrategyId }}</a
            >
            (Draft + Paused for Phase 0).
          </p>
        }
        <p class="side">
          As of {{ stamp(r.asOfUtc) }} · family trial count at confirmation
          {{ r.familyTrialCount ?? 'not recorded (no confirmation yet)' }}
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
            <p class="m0 muted" data-testid="sd-result-effect-none">
              Not stated yet: the effect after costs is reported only once the one-time confirmation
              is recorded. Development figures are never presented as the effect
              {{ r.finalistDevelopment ? '(the finalist’s are below, labelled development)' : '' }}.
            </p>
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
                {{ k.symbol }} {{ k.timeframe }} · source {{ sha(k.sourceHash) }} · configuration
                {{ sha(k.configurationHash) }} · window {{ stamp(k.windowFromUtc) }} →
                {{ stamp(k.windowToUtc) }} · deflated significance
                {{
                  k.deflatedSignificance === null ? 'not computed' : n(k.deflatedSignificance, 3)
                }}
                over {{ k.familyTrialCount }} trials · reserved {{ stamp(k.reservedAtUtc) }}
                {{ k.disposedAtUtc ? '· disposed ' + stamp(k.disposedAtUtc) : '' }} · agent run #{{
                  k.agentRunId
                }}
                · mandate #{{ k.mandateId }}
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
                {{ h.haltRequestedAtUtc ? '· halt requested ' + stamp(h.haltRequestedAtUtc) : '' }}
                {{ h.statusReason ? '· ' + h.statusReason : '' }}
              </p>
              @if (h.initialBacktestRunId) {
                <p class="side">
                  <a [routerLink]="['/backtests', h.initialBacktestRunId]"
                    >Initial backtest #{{ h.initialBacktestRunId }}</a
                  >
                </p>
              }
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
              <caption class="sr-only"> Portfolio paths from one frozen start </caption>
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

      <div class="pair">
        <rk-section
          title="Every attempt counted"
          [count]="r.attemptsTotal"
          countNoun="attempts"
          hint="Rejected, refused and failed-to-compile included: every one is a trial against the question."
          testId="sd-result-counts"
        >
          <p class="side">
            {{ r.families }} behavioural families · {{ r.shortlisted }} shortlisted
          </p>
          <ul class="list small">
            @for (o of outcomeCounts(); track o.outcome) {
              <li>
                <rk-chip [state]="aState(o.outcome)" size="sm" /> {{ o.count }}
                <a
                  [routerLink]="['/research-studio/campaigns', c.id(), 'search']"
                  [queryParams]="{ outcome: o.outcome }"
                  >list them</a
                >
              </li>
            } @empty {
              <li class="muted">No attempt yet.</li>
            }
          </ul>
        </rk-section>

        <rk-section
          title="Finalist on the development folds"
          hint="Development data only — not a test and not the effect after costs."
          testId="sd-result-development"
        >
          @if (r.finalistDevelopment; as dev) {
            @if (dev.pooled; as p) {
              <p class="m0" data-testid="sd-result-dev-pooled">
                Pooled: {{ p['trades'] ?? 'unknown' }} trades · net return
                {{ p['netReturnPct'] === undefined ? 'unknown' : n(p['netReturnPct'], 2) + ' %' }}
                · max drawdown
                {{
                  p['maxDrawdownPct'] === undefined ? 'unknown' : n(p['maxDrawdownPct'], 2) + ' %'
                }}
                · Sharpe {{ p['sharpe'] === undefined ? 'unknown' : n(p['sharpe'], 2) }}
              </p>
            }
            @if (dev.folds.length) {
              <rk-mini-chart
                title="Net return per development fold"
                unit="%"
                note="UTC · development folds only"
                [options]="foldOptions()"
                [table]="foldTable()"
              />
            }
            <p class="side">
              Cost model {{ dev.costModelKey ?? 'not recorded' }} · data
              {{ dev.dataHash ? sha(dev.dataHash) : 'not recorded' }} ·
              {{ dev.engineVersion ?? 'engine not recorded' }}
              {{ dev.accountCurrency ? '· ' + dev.accountCurrency : '' }}
            </p>
          } @else {
            <p class="m0 muted">No finalist development record.</p>
          }
        </rk-section>
      </div>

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
                  [queryParams]="compareQuery()"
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

        <rk-section title="Findings" testId="sd-result-links">
          <ul class="list">
            @for (f of r.findingIds; track f) {
              <li>
                <a [routerLink]="['/research-studio/intelligence/findings', f]">Finding #{{ f }}</a>
              </li>
            } @empty {
              <li class="muted">No finding is linked (findings come with a handoff).</li>
            }
            <li>
              <a
                [routerLink]="[
                  '/research-studio/intelligence/questions',
                  c.view()?.question?.questionId,
                ]"
                >The research question</a
              >
            </li>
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
              <caption class="sr-only"> Failed checks </caption>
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
        [hint]="ruleHint()"
        [flush]="(shortlist().data?.entries?.length ?? 0) > 0"
        testId="sd-result-shortlist"
      >
        @if (shortlist().data; as sl) {
          @if (sl.entries.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Shortlist table">
              <table class="rk-table">
                <caption class="sr-only"> Shortlist </caption>
                <thead>
                  <tr>
                    <th scope="col">Attempt</th>
                    <th scope="col" class="num">Pareto rank</th>
                    <th scope="col" class="num">Rule rank</th>
                    <th scope="col">Constraints</th>
                    <th scope="col">Objectives</th>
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
                        @for (k of e.constraints; track $index) {
                          <div [class]="k.passed ? 'tone-ok' : 'tone-bad'">
                            {{ k.passed ? '✓' : '✗' }} {{ k.key }} {{ k.op }}
                            {{ k.value ?? '?' }} (actual {{ k.actual ?? 'unknown' }})
                          </div>
                        } @empty {
                          <span class="muted">not recorded</span>
                        }
                      </td>
                      <td class="wrap small">
                        {{ objectivesText(e.objectives) }}
                        @if (e.deflatedBar !== null) {
                          <div class="cell-sub">
                            deflated bar {{ n(e.deflatedBar, 3) }} over
                            {{ e.trialCount ?? 'unknown' }} trials
                          </div>
                        }
                      </td>
                      <td class="wrap">
                        @if (e.challenge; as ch) {
                          <strong>{{
                            ch.survived ? 'Survived' : 'Failed: ' + (ch.failedCheck ?? 'not named')
                          }}</strong>
                          @for (k of ch.checks; track k.name) {
                            <div
                              class="small"
                              [class]="
                                k.status === 'Pass'
                                  ? 'small tone-ok'
                                  : k.status === 'Fail' || k.status === 'Missing'
                                    ? 'small tone-bad'
                                    : 'small muted'
                              "
                            >
                              {{ k.name }}: {{ checkStatus(k.status) }}
                              {{
                                k.value === null ? '' : '(' + n(k.value, 3) + ', ' + k.limit + ')'
                              }}
                              — {{ k.detail }}
                            </div>
                          }
                          @if (ch.variantAttemptIds.length) {
                            <div class="cell-sub">
                              variants #{{ ch.variantAttemptIds.join(', #') }} (each a counted
                              attempt)
                            </div>
                          }
                        } @else {
                          not challenged
                        }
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
  readonly foldOptions = computed(() =>
    foldsOption(this.rep()?.data?.finalistDevelopment?.folds ?? [], this.theme.theme() === 'dark'),
  );
  readonly foldTable = computed(() =>
    foldsTable(this.rep()?.data?.finalistDevelopment?.folds ?? []),
  );
  readonly outcomeCounts = computed(() =>
    Object.entries(this.rep()?.data?.attemptsByOutcome ?? {})
      .filter(([, n]) => n > 0)
      .map(([outcome, count]) => ({ outcome, count }))
      .sort((a, b) => b.count - a.count),
  );
  /** The finalist's development window, so "trades against the parent" opens with it filled in. */
  readonly compareQuery = computed(() => {
    return windowQuery(this.rep()?.data?.finalistDevelopment?.window);
  });
  readonly ruleHint = computed(() => {
    const sl = this.shortlist().data;
    const rule = sl?.rule;
    if (!sl) return null;
    if (!rule) return `Rule ${shortSha(sl.ruleHash)} (not readable as sd-select/1).`;
    const parts = [
      `Rule ${shortSha(sl.ruleHash)}`,
      `${rule.constraints.length} constraints`,
      `objectives ${rule.objectives.join(', ') || 'none'}`,
    ];
    if (rule.shortlist)
      parts.push(`${rule.shortlist.method}, at most ${rule.shortlist.maxEntries}`);
    if (rule.finalist)
      parts.push(
        `finalist by ${rule.finalist.order.join(' → ') || '—'}, ties by ${rule.finalist.tieBreak}`,
      );
    return parts.join(' · ') + '.';
  });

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

  readonly endedText = endedInsteadOfResume;
  action(a: string): string {
    return spacedAction(a);
  }
  /** sd-evidence/1: the missing evidence the engine named (null for any other outcome). */
  evidenceOf(outcome: string, reason: string | null) {
    return insufficientEvidenceOf(outcome, reason);
  }
  outcome(o: string) {
    return outcomeState(o);
  }
  aState(o: string) {
    return attemptState(o);
  }
  sha(h: string): string {
    return shortSha(h);
  }
  checkStatus(s: string): string {
    return s === 'NotApplicable'
      ? 'not applicable'
      : s === 'NotMeasurable'
        ? 'not measurable'
        : spaced(s).toLowerCase();
  }
  objectivesText(o: Record<string, number>): string {
    const keys = Object.keys(o);
    return keys.length ? keys.map((k) => `${k} ${num(o[k], 3)}`).join(' · ') : 'not recorded';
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
