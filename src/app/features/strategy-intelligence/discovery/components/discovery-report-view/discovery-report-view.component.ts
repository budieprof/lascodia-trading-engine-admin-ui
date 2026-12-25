import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  count,
  num,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import { DqBudgetChartsComponent } from '../dq-budget-charts/dq-budget-charts.component';
import { admissionsHeadline, contentOf, monthKey, pctText } from '../../model/discovery-logic';
import {
  evidenceState,
  monthName,
  outcomeLabel,
  outcomeState,
  reopenState,
} from '../../model/discovery-view';
import type { DiscoveryReport, ReportQueueSection } from '../../types/discovery.types';

const RI = '/research-studio/intelligence';
const DQ = '/strategy-intelligence/discovery';
const DOSSIER = '/strategy-intelligence/dossier/strategies';

/**
 * One monthly discovery report (FR-X06) on the research kit, every section as the engine wrote it. It leads with the
 * answer: was anything admitted (ZERO admissions is a valid outcome and said so), what was learned (ruled out /
 * uncertain), where the budget went (a chart per resource, charged | reserved | headroom of each queue's allotment, with
 * the Table toggle) and whether more spending would help. Then the activity per queue, ruled out, uncertainty, refused
 * revisits, reopens, preserved information (with units) and the data limits. Every record named is a link: strategy →
 * SX-4 dossier (and the strategy page), investigation / finding → RI, admission → its record, the month → its lists.
 * Deterministic text; no model. Actions (Refresh, other versions, Regenerate) are projected by the page (`[dqActions]`).
 */
@Component({
  selector: 'app-discovery-report-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    DqBudgetChartsComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../pages/discovery-lists.scss'],
  template: `
    @let r = report();
    <rk-page-shell
      [trail]="trail()"
      [eyebrow]="eyebrow()"
      [title]="monthName(month())"
      [facts]="facts()"
      [factColumns]="4"
      [kpis]="kpis()"
      kpiLabel="What the month produced"
      [asOf]="mode() === 'current' ? readAt() : r.report.knownAtUtc"
      [source]="
        mode() === 'current'
          ? 'built now from the ledgers, not stored'
          : 'stored version ' + r.report.version + ', immutable'
      "
      testId="dq-rep-view"
    >
      <ng-container rkStatus>
        <rk-chip kind="fact" [label]="r.report.mode + ' mode'" />
        @if (r.stored) {
          <rk-chip tone="neutral" label="Stored" />
        } @else {
          <rk-chip tone="warn" label="Not stored" />
        }
        @if (c()?.noAdmissions || c()?.admissions === 0) {
          <rk-chip tone="ok" label="Zero admissions — a valid outcome" />
        }
      </ng-container>
      <ng-container rkActions><ng-content select="[dqActions]" /></ng-container>
      <div rkLede class="lede">
        @if (c(); as c) {
          <p class="summary" data-testid="dq-rep-summary">{{ c.summary }}</p>
        }
        <p class="meta" data-testid="dq-rep-meta">
          <span
            >{{ month() }} · version {{ r.report.version
            }}{{
              r.stored
                ? ' · stored version, immutable'
                : ' — month to date, built now and NOT stored'
            }}</span
          >
          <rk-chip
            kind="fact"
            key="digest"
            [mono]="true"
            [label]="sha(r.contentDigest)"
            [hint]="r.contentDigest"
          />
        </p>
      </div>
      <div rkNotice>
        <ng-content select="[dqNotice]" />
        @if (c(); as c) {
          <p class="notice notice--ok" role="status" data-testid="dq-rep-admissions">
            <strong>{{ headline() }}</strong>
          </p>
        } @else {
          <p class="notice notice--warn" role="status">
            The report content cannot be read by this console: unavailable (never guessed).
          </p>
        }
      </div>

      @if (c(); as c) {
        <div class="stack">
          @if (c.admittedStrategies.length) {
            <rk-section
              title="Admitted strategies"
              [count]="c.admittedStrategies.length"
              countNoun="handoffs"
              [flush]="true"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Admitted strategies table"
              >
                <table class="rk-table" data-testid="dq-rep-admitted">
                  <caption class="sr-only">Strategy handoffs admitted this month</caption>
                  <thead>
                    <tr>
                      <th scope="col">Strategy</th>
                      <th scope="col">Queue</th>
                      <th scope="col">Investigation</th>
                      <th scope="col">Handoff</th>
                      <th scope="col">At (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of c.admittedStrategies; track a.handoffId) {
                      <tr>
                        <td class="links">
                          <a [routerLink]="[dossier, a.strategyId]"
                            >strategy #{{ a.strategyId }} dossier</a
                          >
                          <a class="small" [routerLink]="['/strategies', a.strategyId]"
                            >strategy page</a
                          >
                        </td>
                        <td>{{ a.queue }}</td>
                        <td>
                          @if (a.investigationId) {
                            <a [routerLink]="[ri + '/investigations', a.investigationId]"
                              >#{{ a.investigationId }}</a
                            >
                          } @else {
                            <span class="muted">not sent</span>
                          }
                        </td>
                        <td>
                          <a
                            [routerLink]="ri + '/deployment'"
                            [attr.title]="'Handoff ' + a.handoffId + ' on RI Deployment'"
                            >handoff #{{ a.handoffId }}</a
                          >
                        </td>
                        <td class="num">{{ short(a.atUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
          }

          <rk-section
            title="Budget by queue"
            hint="Charged, open reserved and headroom make up each queue's allotment — one chart per resource, in its own unit."
            testId="dq-rep-budget"
          >
            <dq-budget-charts
              [rows]="c.queues"
              [note]="
                monthName(month()) +
                (r.stored ? ' · version ' + r.report.version : ' · month to date')
              "
              testId="dq-rep-budget-chart"
            />
          </rk-section>

          <rk-section
            title="Activity by queue"
            [count]="c.queues.length"
            countNoun="queues"
            [hint]="
              'Further spending ' +
              (c.furtherSpendingWouldHelp ? 'would help' : 'would not help') +
              ': ' +
              c.furtherSpending
            "
            [flush]="true"
          >
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Activity by queue table"
            >
              <table class="rk-table" data-testid="dq-rep-queues">
                <caption class="sr-only">
                  Per queue: admissions, outcomes, searches and whether more spending would help
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Queue</th>
                    <th scope="col" class="num">Share</th>
                    <th scope="col" class="num">Admitted</th>
                    <th scope="col" class="num">Refused</th>
                    <th scope="col" class="num">Would refuse</th>
                    <th scope="col" class="num">Ended</th>
                    <th scope="col" class="num">Open</th>
                    <th scope="col" class="num">Searches</th>
                    <th scope="col" class="num">Refused attempts</th>
                    <th scope="col" class="num">Report-only charges</th>
                    <th scope="col" class="num">Deferred for budget</th>
                    <th scope="col">Outcomes</th>
                    <th scope="col">More spending</th>
                  </tr>
                </thead>
                <tbody>
                  @for (q of c.queues; track q.queue) {
                    <tr [attr.data-testid]="'dq-rep-queue-' + q.queue">
                      <th scope="row" class="links">
                        {{ q.queue }}
                        <span class="small">
                          <a
                            [routerLink]="dq + '/admissions'"
                            [queryParams]="{ queue: q.queue, period: month() }"
                            >admissions</a
                          >
                          ·
                          <a
                            [routerLink]="dq + '/charges'"
                            [queryParams]="{ queue: q.queue, period: month() }"
                            >charges</a
                          >
                          ·
                          <a
                            [routerLink]="dq + '/outcomes'"
                            [queryParams]="{ queue: q.queue, period: month() }"
                            >outcomes</a
                          >
                        </span>
                      </th>
                      <td class="num">{{ pct(q.share) }}</td>
                      <td class="num">{{ n(q.admitted) }}</td>
                      <td class="num">{{ n(q.refused) }}</td>
                      <td class="num">{{ n(q.wouldRefuse) }}</td>
                      <td class="num">{{ n(q.ended) }}</td>
                      <td class="num">{{ n(q.open) }}</td>
                      <td class="num">{{ n(q.searches) }}</td>
                      <td class="num">{{ n(q.refusedAttempts) }}</td>
                      <td class="num">{{ n(q.freshnessReportOnlyCharges) }}</td>
                      <td class="num">{{ n(q.deferredForBudget) }}</td>
                      <td>
                        <span class="chips">
                          @for (o of entries(q.outcomes); track o[0]) {
                            <rk-chip size="sm" [state]="outcomeChip(o[0], o[1])" />
                          } @empty {
                            <span class="muted">none</span>
                          }
                        </span>
                      </td>
                      <td class="wrap-cell">
                        <rk-chip size="sm" [state]="spending(q)" />
                        @if (q.spendingReasons.length) {
                          <details>
                            <summary class="small">Why ({{ q.spendingReasons.length }})</summary>
                            <ul class="small">
                              @for (s of q.spendingReasons; track $index) {
                                <li>{{ s }}</li>
                              }
                            </ul>
                          </details>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>

          <rk-section
            title="Ruled out"
            [count]="c.ruledOutCount"
            countNoun="ruled out"
            hint="Negative results, kept: each a finding with its reopen condition."
            [flush]="true"
            testId="dq-rep-ruled-out"
          >
            @if (c.ruledOut.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Ruled out table">
                <table class="rk-table">
                  <caption class="sr-only">Investigations that ruled an idea out</caption>
                  <thead>
                    <tr>
                      <th scope="col">Investigation</th>
                      <th scope="col">Title</th>
                      <th scope="col">Queue</th>
                      <th scope="col">Finding</th>
                      <th scope="col">Evidence</th>
                      <th scope="col">Statement</th>
                      <th scope="col">Reopen if</th>
                      <th scope="col" class="num">Variants</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of c.ruledOut; track x.investigationId) {
                      <tr>
                        <td>
                          <a [routerLink]="[ri + '/investigations', x.investigationId]"
                            >#{{ x.investigationId }}</a
                          >
                          <a
                            class="small"
                            [routerLink]="dq + '/outcomes'"
                            [queryParams]="{ investigationId: x.investigationId }"
                            [attr.data-testid]="'dq-rv-outcome-' + x.investigationId"
                            >outcome</a
                          >
                        </td>
                        <td class="wrap-cell">{{ x.title }}</td>
                        <td>{{ x.queue }}</td>
                        <td>
                          @if (x.findingId) {
                            <a [routerLink]="[ri + '/findings', x.findingId]"
                              >finding #{{ x.findingId }}</a
                            >
                          } @else {
                            <span class="muted">not sent</span>
                          }
                        </td>
                        <td>
                          @if (evidence(x.evidenceState); as e) {
                            <rk-chip size="sm" [state]="e" />
                          } @else {
                            <span class="muted">not sent</span>
                          }
                        </td>
                        <td class="wrap-cell">{{ x.statement ?? 'no statement' }}</td>
                        <td class="wrap-cell">
                          @if (x.reopenCondition) {
                            {{ x.reopenCondition }}
                            <a
                              class="small"
                              [routerLink]="dq + '/revisit-check'"
                              [queryParams]="{ prior: x.investigationId }"
                              >check a revisit</a
                            >
                          } @else {
                            <span class="muted">none</span>
                          }
                        </td>
                        <td class="num">{{ n(x.variantsRun) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="empty">Nothing ruled out this month.</p>
            }
          </rk-section>

          <rk-section
            title="Uncertainty"
            [count]="c.uncertainCount"
            countNoun="inconclusive"
            hint="Inconclusive results, kept with the smallest next observation that would decide them."
            [flush]="true"
            testId="dq-rep-uncertainty"
          >
            @if (c.uncertainty.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Uncertainty table">
                <table class="rk-table">
                  <caption class="sr-only">Inconclusive investigations</caption>
                  <thead>
                    <tr>
                      <th scope="col">Investigation</th>
                      <th scope="col">Queue</th>
                      <th scope="col">Why</th>
                      <th scope="col">Evidence</th>
                      <th scope="col">Smallest next observation</th>
                      <th scope="col">Instrument</th>
                      <th scope="col">Fresh history</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of c.uncertainty; track x.investigationId) {
                      <tr>
                        <td>
                          <a [routerLink]="[ri + '/investigations', x.investigationId]"
                            >#{{ x.investigationId }}</a
                          >
                          <a
                            class="small"
                            [routerLink]="dq + '/outcomes'"
                            [queryParams]="{ investigationId: x.investigationId }"
                            [attr.data-testid]="'dq-rv-outcome-' + x.investigationId"
                            >outcome</a
                          >
                        </td>
                        <td>{{ x.queue }}</td>
                        <td class="wrap-cell">{{ x.why }}</td>
                        <td>
                          @if (evidence(x.evidenceState); as e) {
                            <rk-chip size="sm" [state]="e" />
                          } @else {
                            <span class="muted">not sent</span>
                          }
                        </td>
                        <td class="wrap-cell">{{ x.smallestNextObservation ?? 'not sent' }}</td>
                        <td>{{ x.instrument ?? 'not sent' }}</td>
                        <td>
                          <rk-chip
                            size="sm"
                            [tone]="x.freshHistoryRemains ? 'ok' : 'neutral'"
                            [label]="x.freshHistoryRemains ? 'Remains' : 'Spent'"
                          />
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="empty">No inconclusive result this month.</p>
            }
          </rk-section>

          <div class="pair">
            <rk-section
              title="Refused revisits"
              [count]="c.refusedRevisitCount"
              countNoun="refused revisits"
              [flush]="true"
              testId="dq-rep-refused"
            >
              @if (c.refusedRevisits.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Refused revisits table"
                >
                  <table class="rk-table">
                    <caption class="sr-only"
                      >Revisits refused (or that would be refused) this month</caption
                    >
                    <thead>
                      <tr>
                        <th scope="col">Admission</th>
                        <th scope="col">Prior</th>
                        <th scope="col">Title · reason</th>
                        <th scope="col">State</th>
                        <th scope="col">At (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (x of c.refusedRevisits; track x.admissionId) {
                        <tr>
                          <td>
                            <a [routerLink]="[dq + '/admissions', x.admissionId]"
                              >Admission #{{ x.admissionId }}</a
                            >
                          </td>
                          <td>
                            @if (x.priorInvestigationId) {
                              <a [routerLink]="[ri + '/investigations', x.priorInvestigationId]"
                                >#{{ x.priorInvestigationId }}</a
                              >
                            } @else {
                              <span class="muted">not sent</span>
                            }
                          </td>
                          <td class="wrap-cell">
                            {{ x.title }}
                            @if (x.reason) {
                              <span class="muted small"> — {{ x.reason }}</span>
                            }
                          </td>
                          <td>
                            <rk-chip
                              size="sm"
                              [tone]="x.enforced ? 'info' : 'warn'"
                              [label]="x.enforced ? 'Refused' : 'Would refuse (Report mode)'"
                            />
                          </td>
                          <td class="num">{{ short(x.atUtc) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="empty">No revisit refused.</p>
              }
            </rk-section>

            <rk-section
              title="Reopens"
              [count]="c.reopens.length"
              countNoun="reopen decisions"
              [flush]="true"
              testId="dq-rep-reopens"
            >
              @if (c.reopens.length) {
                <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Reopens table">
                  <table class="rk-table">
                    <caption class="sr-only">Reopen decisions this month</caption>
                    <thead>
                      <tr>
                        <th scope="col">Prior</th>
                        <th scope="col">Correction</th>
                        <th scope="col">Decision</th>
                        <th scope="col">Reopened as</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (x of c.reopens; track x.correctionKey) {
                        <tr>
                          <td>
                            <a [routerLink]="[ri + '/investigations', x.priorInvestigationId]"
                              >#{{ x.priorInvestigationId }}</a
                            >
                          </td>
                          <td
                            ><code>{{ x.correctionKey }}</code></td
                          >
                          <td><rk-chip size="sm" [state]="reopen(x.decision)" /></td>
                          <td>
                            @if (x.reopenedInvestigationId) {
                              <a [routerLink]="[ri + '/investigations', x.reopenedInvestigationId]"
                                >#{{ x.reopenedInvestigationId }}</a
                              >
                            } @else {
                              <span class="muted">none</span>
                            }
                          </td>
                          <td class="wrap-cell">{{ x.reason }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="empty">No reopen decision.</p>
              }
            </rk-section>
          </div>

          <rk-section
            title="Preserved information"
            hint="What the month kept, negative and inconclusive findings included."
          >
            <div data-testid="dq-rep-preserved">
              <rk-fact-grid [facts]="preserved()" [columns]="4" />
            </div>
            @if (c.preserved.freshHistory.length) {
              <h4 class="sub">Fresh history per instrument and family</h4>
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Fresh history table"
              >
                <table class="rk-table" data-testid="dq-rep-fresh">
                  <caption class="sr-only"
                    >Fresh history per instrument and family, in month buckets</caption
                  >
                  <thead>
                    <tr>
                      <th scope="col">Instrument</th>
                      <th scope="col">Family</th>
                      <th scope="col" class="num">Untouched (month buckets)</th>
                      <th scope="col" class="num">Development used (month buckets)</th>
                      <th scope="col" class="num">Spent (month buckets)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (f of c.preserved.freshHistory; track f.symbol + f.family) {
                      <tr>
                        <td
                          ><a [routerLink]="ri + '/freshness'">{{ f.symbol }}</a></td
                        >
                        <td
                          ><code>{{ f.family }}</code></td
                        >
                        <td class="num">{{ n(f.untouched) }}</td>
                        <td class="num">{{ n(f.developmentUsed) }}</td>
                        <td class="num">{{ n(f.spent) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </rk-section>

          <rk-section title="Data limits" [count]="c.limits.length" countNoun="limits">
            <ul class="limits" data-testid="dq-rep-limits">
              @for (l of c.limits; track $index) {
                <li>{{ l }}</li>
              } @empty {
                <li class="muted">The report names no data limit.</li>
              }
            </ul>
          </rk-section>
        </div>
      }
    </rk-page-shell>
  `,
  styles: [
    `
      .lede {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 4px;
      }
      .summary {
        margin: 0;
        max-width: 92ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text-secondary);
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        margin: 0;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .empty {
        margin: 0;
        padding: 10px 14px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .sub {
        margin: 12px 0 6px;
        font-size: 12px;
        font-weight: 650;
      }
      .limits {
        margin: 0;
        padding-left: 18px;
        font-size: 12.5px;
      }
    `,
  ],
})
export class DiscoveryReportViewComponent {
  readonly report = input.required<DiscoveryReport>();
  /** Which view the page is: a stored version, a month's newest as of, or the month to date. */
  readonly mode = input<'id' | 'month' | 'current'>('id');
  /** The as-of the month view asked for (null = now). */
  readonly asOf = input<string | null>(null);
  /** When the page read it (the month to date is built at read time). */
  readonly readAt = input<string | null>(null);

  readonly c = computed(() => contentOf(this.report().content));
  readonly headline = computed(() => (this.c() ? admissionsHeadline(this.c()!) : ''));
  readonly month = computed(() => monthKey(this.report().report.periodStartUtc));
  readonly ri = RI;
  readonly dq = DQ;
  readonly dossier = DOSSIER;
  readonly monthName = monthName;
  readonly pct = pctText;
  readonly sha = shortSha;
  readonly evidence = evidenceState;
  readonly reopen = reopenState;
  readonly n = (v: number | null | undefined) => num(v, 0);
  readonly short = (iso: string | null | undefined) => utcStamp(iso).replace(' UTC', '');

  readonly eyebrow = computed(() => {
    const r = this.report();
    return r.stored
      ? `Discovery report · ${this.month()} · version ${r.report.version}`
      : `Month to date · ${this.month()} · NOT stored`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.report();
    const out: RkCrumb[] = [{ label: 'Monthly reports', route: DQ + '/reports' }];
    out.push({ kind: 'Month', label: this.month(), route: [DQ + '/reports/month', this.month()] });
    out.push(
      r.stored ? { kind: 'Version', label: String(r.report.version) } : { label: 'month to date' },
    );
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.report();
    const s = r.report;
    const out: RkFact[] = [
      {
        label: 'Window (UTC)',
        value: `${utcStamp(s.periodStartUtc, false)} – ${utcStamp(s.periodEndUtc, false)}`,
      },
      { label: 'Policy', value: `v${s.policyVersion}` },
      { label: 'Mode', value: s.mode },
      { label: 'Generated', value: utcStamp(s.generatedAtUtc), aside: `by ${s.generatedBy}` },
      { label: 'Known', value: utcStamp(s.knownAtUtc) },
      { label: 'Digest', value: shortSha(r.contentDigest), mono: true, hint: r.contentDigest },
    ];
    if (this.mode() === 'month')
      out.push({
        label: 'Read as of',
        value: this.asOf() ? utcStamp(this.asOf()) : 'now',
        aside: "the month's newest version known then",
        testId: 'dq-rep-read-asof',
      });
    return out;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.c();
    if (!c) return [];
    return [
      {
        label: 'Admissions',
        value: num(c.admissions, 0),
        unit: c.admissions === 1 ? 'handoff' : 'handoffs',
        caption:
          c.noAdmissions || c.admissions === 0
            ? 'zero is a valid outcome'
            : 'strategy handoffs admitted',
        tone: c.noAdmissions || c.admissions === 0 ? 'ok' : undefined,
      },
      {
        label: 'Investigations ended',
        value: num(c.investigationsEnded, 0),
        caption: 'this month',
      },
      {
        label: 'Ruled out',
        value: num(c.ruledOutCount, 0),
        caption: `of ${num(c.investigationsEnded, 0)} ended`,
      },
      {
        label: 'Uncertain',
        value: num(c.uncertainCount, 0),
        caption: `of ${num(c.investigationsEnded, 0)} ended`,
      },
      {
        label: 'Refused revisits',
        value: num(c.refusedRevisitCount, 0),
        caption: 'nothing spent on them',
      },
      {
        label: 'Findings recorded',
        value: num(c.preserved.findingsRecorded, 0),
        caption: `${num(c.preserved.negativeFindings, 0)} negative, ${num(c.preserved.inconclusiveFindings, 0)} inconclusive`,
      },
      {
        label: 'Further spending',
        value: c.furtherSpendingWouldHelp ? 'Would help' : 'Would not help',
        caption: c.furtherSpending,
        tone: c.furtherSpendingWouldHelp ? 'warn' : undefined,
        testId: 'dq-rep-spending',
      },
    ];
  });

  readonly preserved = computed<RkFact[]>(() => {
    const p = this.c()?.preserved;
    if (!p) return [];
    return [
      {
        label: 'Findings recorded',
        value: count(p.findingsRecorded, 'finding'),
        aside: `${num(p.negativeFindings, 0)} negative · ${num(p.inconclusiveFindings, 0)} inconclusive`,
      },
      { label: 'Variants run', value: count(p.variantsRun, 'variant') },
      { label: 'Exposures charged', value: count(p.exposuresCharged, 'exposure') },
      { label: 'Trials charged', value: count(p.trialsCharged, 'trial') },
      { label: 'History buckets charged', value: count(p.historyBucketsCharged, 'bucket') },
      {
        label: 'Exposures outside the queues',
        value: count(p.exposuresOutsideQueues, 'exposure'),
        aside: 'looks with no mandate',
      },
      { label: 'Trials outside the queues', value: count(p.trialsOutsideQueues, 'trial') },
    ];
  });

  entries(o: Record<string, number> | null | undefined): [string, number][] {
    return Object.entries(o ?? {});
  }

  outcomeChip(kind: string, n: number): RkState {
    const s = outcomeState(kind);
    return { ...s, label: `${outcomeLabel(kind)} ${num(n, 0)}` };
  }

  spending(q: ReportQueueSection): RkState {
    return q.wouldHelp
      ? { tone: 'warn', label: 'Would help', hint: 'The queue was budget-limited.' }
      : { tone: 'neutral', label: 'Would not help' };
  }
}
