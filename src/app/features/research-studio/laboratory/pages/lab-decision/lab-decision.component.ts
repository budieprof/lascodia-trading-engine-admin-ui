import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  utcStamp,
  type RkChartTable,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';

import { LAB_OUTCOMES, type LabInterval } from '../../types/lab.types';
import { decisionOption } from '../../model/lab-charts';
import {
  OUTCOME_LABELS,
  OUTCOME_RULES,
  computeText,
  noDecisionReason,
  outcomeState,
  refRoute,
  refText,
  rText,
  spaced,
  stageState,
} from '../../model/lab.logic';
import { LabInvestigationContext } from '../../services/lab-investigation-context';

/**
 * Investigation · Decision (plan §5.12): the decision first, then the strongest evidence against it, the four-outcome
 * rule that applied with the facts it read, the freshness check, the cost, the reopening condition and the related
 * records (the RI question, the stop record, the finding — a withheld one reads "hidden from you", never empty).
 */
@Component({
  selector: 'app-lab-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkSectionComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../../discovery/styles/sd.scss',
    '../../styles/lab.scss',
  ],
  template: `
    @if (c.investigation(); as inv) {
      <rk-section title="Decision" testId="lab-decision" [tone]="inv.outcome ? null : 'info'">
        <div class="body-pad">
          <p class="decision" data-testid="lab-decision-headline">
            <rk-chip [state]="outcome()" />
            @if (!inv.outcome) {
              @if (inv.status === 'Running' || inv.status === 'Queued') {
                Decided when the investigation ends.
              } @else if (inv.status === 'Interrupted') {
                Interrupted — not a scientific result.
              } @else if (inv.status === 'Refused') {
                Refused before any trial: nothing recorded, no outcome.
              } @else {
                No outcome was recorded.
              }
            }
          </p>
          @if (inv.outcomeReason) {
            <p class="m0" data-testid="lab-decision-reason">{{ inv.outcomeReason }}</p>
          }
          @if (hasIntervals()) {
            <rk-mini-chart
              title="Is the effect real, and does it survive costs?"
              unit="R per opportunity"
              note="95 % intervals · dashed line: the minimum useful gain · the figures are in the header"
              height="150px"
              [options]="decisionChart()"
              [table]="decisionTable()"
              testId="lab-decision-chart"
              tableTestId="lab-decision-chart-table"
            />
          }
          @if (inv.outcome === 'WorthStrategyExperiment') {
            <p class="side" data-testid="lab-decision-not-claim">
              This recommends a bounded strategy discovery campaign under the same mandate. It is
              not a discovery claim: discovery's own admission gates still decide.
            </p>
          }
        </div>
      </rk-section>

      <div class="pair-auto pair-start">
        <rk-section title="Strongest evidence against it" testId="lab-counter">
          <div class="body-pad">
            @if (inv.counterEvidence; as ce) {
              @if (ce.claim) {
                <p class="m0" data-testid="lab-counter-claim">
                  <span class="muted">The decision says:</span> {{ ce.claim }}
                </p>
              }
              @if (ce.against) {
                <p class="m0" data-testid="lab-counter-against">
                  <strong>Against it:</strong> {{ ce.against }}
                </p>
              }
              @if (ce.details.length) {
                <ul class="list">
                  @for (x of ce.details; track $index) {
                    <li>{{ x }}</li>
                  }
                </ul>
              }
            } @else {
              <p class="muted m0">
                {{
                  noDecision() ??
                    (inv.outcome
                      ? 'Not recorded for this investigation.'
                      : 'Recorded with the decision.')
                }}
              </p>
            }
          </div>
        </rk-section>

        <rk-section title="Reopening condition" testId="lab-reopen">
          <div class="body-pad">
            @if (inv.reopen; as ro) {
              @if (reopenFacts().length) {
                <rk-fact-grid [facts]="reopenFacts()" [columns]="1" />
              }
              @if (ro.schema) {
                <p class="side">
                  As recorded (<code>{{ ro.schema }}</code
                  >).
                </p>
              }
            } @else {
              <p class="muted m0">
                {{
                  noDecision() ??
                    (inv.outcome === 'WorthStrategyExperiment'
                      ? 'None: no stop is recorded for this outcome.'
                      : inv.outcome
                        ? 'Not recorded.'
                        : 'Recorded with the decision.')
                }}
              </p>
            }
            <p class="side">
              Stop record:
              @if (inv.stop.state === 'linked' && inv.stop.id) {
                <a
                  [routerLink]="['/research-studio/intelligence/stops', inv.stop.id]"
                  data-testid="lab-stop-link"
                  >Stop #{{ inv.stop.id }}</a
                >
              } @else {
                <span data-testid="lab-stop-link">{{ refText(inv.stop.state) }}</span>
              }
            </p>
          </div>
        </rk-section>
      </div>

      <rk-section
        title="The four-outcome rule"
        hint="Classified from these facts by the outcome rule; neither a person nor an agent can overrule it."
        testId="lab-rules"
      >
        <div class="body-pad">
          @if (facts().length) {
            <rk-fact-grid class="rule-facts" [facts]="facts()" [columns]="4" />
          }
          <ul class="rules">
            @for (o of outcomes; track o) {
              <li [class.applied]="inv.outcome === o" [attr.data-testid]="'lab-rule-' + o">
                <strong>{{ labels[o] }}</strong>
                @if (inv.outcome === o) {
                  <rk-chip [state]="applied" size="sm" />
                }
                <div>{{ rules[o].rule }}</div>
                <div class="when">{{ rules[o].stop }}</div>
              </li>
            }
          </ul>
          @if (inv.outcomeFacts?.rule; as r) {
            <p class="side" data-testid="lab-rule-applied">
              The row that applied: {{ r }}
              @if (inv.outcomeFacts?.rules; as v) {
                <span class="muted">
                  · rule set
                  <code [title]="'Provenance: the rule set the engine applied'">{{ v }}</code></span
                >
              }
            </p>
          }
        </div>
      </rk-section>

      <div class="pair-auto">
        <rk-section title="Fresh question check" testId="lab-freshness">
          <div class="body-pad">
            @if (inv.duplicateCheck; as d) {
              <rk-chip [state]="freshState()" testId="lab-freshness-state" />
              @if (d.reason) {
                <p class="m0">{{ d.reason }}</p>
              }
              @if (d.duplicateOf) {
                <p class="side" data-testid="lab-freshness-duplicate-of">
                  Same experiment as
                  @if (route(d.duplicateOf); as rt) {
                    <a [routerLink]="rt">{{ refWords(d.duplicateOf) }}</a>
                  } @else {
                    <code>{{ d.duplicateOf }}</code>
                  }
                </p>
              }
              @if (d.considered.length) {
                <ul class="list" data-testid="lab-freshness-considered">
                  @for (c of d.considered; track c.key) {
                    <li>
                      @if (route(c.key); as rt) {
                        <a [routerLink]="rt" [attr.data-testid]="'lab-freshness-link-' + c.key">{{
                          refWords(c.key)
                        }}</a>
                      } @else {
                        <code>{{ c.key }}</code>
                      }
                      @if (c.source) {
                        <span class="muted"> ({{ words(c.source) }})</span>
                      }
                      — {{ c.duplicate ? 'the same experiment' : 'materially different' }}
                      @if (c.verdict) {
                        <div class="cell-sub">{{ c.verdict }}</div>
                      }
                    </li>
                  }
                </ul>
              }
            } @else {
              <p class="muted m0">Not recorded.</p>
            }
            <p class="side">
              The duplicate-question check runs before any trial; a duplicate is refused and
              redirected, never run.
            </p>
          </div>
        </rk-section>

        <rk-section title="Cost and records" testId="lab-cost">
          <div class="body-pad">
            <rk-fact-grid [facts]="costFacts()" [columns]="2" />
          </div>
        </rk-section>
      </div>

      <rk-section title="Work of this investigation" testId="lab-work">
        <div class="body-pad">
          <p class="m0">
            Attributions:
            @for (a of inv.attributionIds; track a; let last = $last) {
              <a
                [routerLink]="[
                  '/research-studio/lab/investigations',
                  inv.investigationId,
                  'attribution',
                ]"
                [queryParams]="{ attribution: a }"
                [attr.data-testid]="'lab-attr-link-' + a"
                >#{{ a }}</a
              >{{ last ? '' : ', ' }}
            } @empty {
              <span class="muted">none</span>
            }
          </p>
          <p class="m0">
            Calibrations:
            @for (k of inv.calibrationRunIds; track k; let last = $last) {
              <a
                [routerLink]="['/research-studio/lab/calibrations', k]"
                [attr.data-testid]="'lab-cal-link-' + k"
                >run #{{ k }}</a
              >{{ last ? '' : ', ' }}
            } @empty {
              <span class="muted">none</span>
            }
          </p>
        </div>
      </rk-section>
    }
  `,
})
export class LabDecisionTabComponent {
  readonly c = inject(LabInvestigationContext);
  readonly outcomes = LAB_OUTCOMES;
  readonly labels = OUTCOME_LABELS;
  readonly rules = OUTCOME_RULES;
  readonly applied: RkState = { tone: 'accent', label: 'Applied' };

  private readonly theme = inject(ThemeService);
  private readonly dark = computed(() => this.theme.theme() === 'dark');

  readonly outcome = computed(() => {
    const i = this.c.investigation();
    return outcomeState(i?.outcome ?? null, i?.outcomeRaw ?? null, i?.status ?? null);
  });
  readonly noDecision = computed(() =>
    this.c.investigation()?.outcome ? null : noDecisionReason(this.c.investigation()?.status),
  );

  readonly hasIntervals = computed(() => {
    const f = this.c.investigation()?.outcomeFacts;
    return !!(f?.idealised || f?.realistic);
  });
  readonly decisionChart = computed(() => {
    const f = this.c.investigation()?.outcomeFacts;
    return decisionOption(
      f?.idealised ?? null,
      f?.realistic ?? null,
      f?.minimumUsefulGain ?? null,
      this.dark(),
    );
  });
  readonly decisionTable = computed<RkChartTable>(() => {
    const f = this.c.investigation()?.outcomeFacts;
    const row = (n: string, x: LabInterval | null | undefined) => [
      n,
      rText(x?.estimate),
      rText(x?.low),
      rText(x?.high),
    ];
    return {
      columns: ['Run', 'Estimate', '95 % low', '95 % high'],
      rows: [
        row('Idealised', f?.idealised),
        row('Realistic', f?.realistic),
        ['Minimum useful gain', rText(f?.minimumUsefulGain), '', ''],
      ],
    };
  });

  readonly freshState = computed<RkState>(() => {
    const p = this.c.investigation()?.duplicateCheck?.fresh;
    return p === true
      ? { tone: 'ok', label: 'Fresh question — passed' }
      : p === false
        ? { tone: 'bad', label: 'Duplicate — refused' }
        : { tone: 'neutral', label: 'not recorded' };
  });

  readonly facts = computed<RkFact[]>(() => {
    const f = this.c.investigation()?.outcomeFacts;
    if (!f) return [];
    const iv = (x: LabInterval | null) =>
      x ? `${rText(x.estimate)} (95%: ${rText(x.low)} to ${rText(x.high)})` : null;
    return [
      {
        label: 'Minimum useful gain',
        value: f.minimumUsefulGain === null ? null : rText(f.minimumUsefulGain),
        aside: 'from the design record',
        empty: 'not recorded',
      },
      {
        label: 'Idealised value',
        value: iv(f.idealised),
        empty: 'not recorded',
        testId: 'lab-fact-idealised',
      },
      {
        label: 'Realistic value',
        value: iv(f.realistic),
        empty: 'not recorded',
        testId: 'lab-fact-realistic',
      },
      {
        label: 'Independent episodes',
        value: f.independentEpisodes,
        aside: f.minimumEpisodes === null ? undefined : `at least ${f.minimumEpisodes} needed`,
        asideTone:
          f.minimumEpisodes !== null &&
          f.independentEpisodes !== null &&
          f.independentEpisodes < f.minimumEpisodes
            ? 'warn'
            : undefined,
        empty: 'not recorded',
        testId: 'lab-fact-episodes',
      },
      ...(f.largestCostStep
        ? [
            {
              label: 'Largest cost step',
              value: spaced(f.largestCostStep),
              aside:
                f.largestCostShare === null
                  ? undefined
                  : `share ${rText(f.largestCostShare, true)}`,
              mono: true,
            },
          ]
        : []),
      ...(f.lossStage ? [{ label: 'Loss stage', value: stageState(f.lossStage).label }] : []),
      ...(f.operational
        ? [
            {
              label: 'Operational cause',
              value: spaced(f.operational),
              aside: f.operationalDetail ?? undefined,
              asideTone: 'warn' as const,
              testId: 'lab-fact-operational',
            },
          ]
        : []),
      ...(f.missing.length ? [{ label: 'Missing', value: f.missing.join(', '), wide: true }] : []),
    ];
  });

  /** The reopen document as labelled facts (it has no single text field): enums in words, reference keys linked. */
  readonly reopenFacts = computed<RkFact[]>(() =>
    (this.c.investigation()?.reopen?.facts ?? []).map(([label, value], i) => {
      const parts = value.split(', ');
      const one = parts.length === 1 ? refRoute(parts[0]) : null;
      return {
        label: /\s/.test(label) ? label : spaced(label),
        value: parts.map((x) => this.words(x)).join(', '),
        ...(one ? { route: one } : {}),
        testId: 'lab-reopen-fact-' + i,
      };
    }),
  );

  readonly costFacts = computed<RkFact[]>(() => {
    const i = this.c.investigation();
    if (!i) return [];
    return [
      { label: 'Trials', value: i.trialCount, unit: 'trials', empty: 'not recorded' },
      { label: 'Compute', value: computeText(i.computeSeconds) },
      { label: 'LLM tokens', value: i.llmTokens, unit: 'tokens', empty: 'not recorded' },
      {
        label: 'Elapsed',
        value: computeText(i.elapsedSeconds),
        aside:
          i.status === 'Running' || i.status === 'Queued' ? 'so far' : 'from opening to the end',
      },
      {
        label: 'Finding',
        value:
          i.finding.state === 'linked' && i.finding.id
            ? `Finding #${i.finding.id}`
            : this.refText(i.finding.state),
        ...(i.finding.state === 'linked' && i.finding.id
          ? { route: ['/research-studio/intelligence/findings', i.finding.id] }
          : {}),
        testId: 'lab-fact-finding',
      },
      {
        label: 'Opened by',
        value: i.createdByActor,
        aside: i.createdAtUtc ? utcStamp(i.createdAtUtc) : undefined,
        empty: 'not sent',
      },
    ];
  });

  /** One stored value in words: a reference key ("Question #41"), an enum ("Failed adoption"), yes / no. */
  words(x: string): string {
    if (refRoute(x)) return refText(x);
    if (x === 'yes' || x === 'no') return x === 'yes' ? 'Yes' : 'No';
    return /^[A-Za-z][A-Za-z0-9]*$/.test(x) ? spaced(x) : x;
  }
  route(ref: string | null): (string | number)[] | null {
    return ref ? refRoute(ref) : null;
  }
  refWords(ref: string): string {
    return refText(ref);
  }

  refText(state: 'linked' | 'withheld' | 'none'): string {
    return state === 'withheld' ? 'hidden from you' : state === 'none' ? 'none' : 'not sent';
  }
}
