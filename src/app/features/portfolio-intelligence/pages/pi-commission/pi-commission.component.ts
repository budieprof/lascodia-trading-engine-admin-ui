import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  duration,
  num,
  utcStamp,
  verdictState,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  WITHHELD,
  linkStateOf,
  hiddenOrMissing,
} from '../../model/pi-availability';
import {
  NOT_RECORDED_TEXT,
  OUTCOME_LABEL,
  ROLE_LABEL,
  appliedText,
  commissionStatusState,
  commissionView,
  evidenceRefRoute,
  kindLabel,
  numberLabel,
  outcomeOfCommission,
  preRegistrationState,
  preRegistrationView,
  probabilityText,
  proposalState,
  recorded,
  ri10Note,
} from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { piAccountRoute, piRoute, riRoute, tradingRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type {
  PortfolioCommissionDto,
  PortfolioProposalDto,
} from '../../types/pi-investigate.types';

/** "at most 3 iteration(s)", or "not recorded" (a missing bound is never 0). */
function atMost(v: unknown, unit: string): string {
  return typeof v === 'number' && Number.isFinite(v) ? `at most ${v} ${unit}` : NOT_RECORDED_TEXT;
}

/** A plain payload number, or "not recorded". */
function plain(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v) ? num(v) : NOT_RECORDED_TEXT;
}

/**
 * One commission (FR-P17), ANSWER FIRST (research kit v2, brief B3): what came back — the returned comparison's
 * deterministic verdict (`applied: false`), the stopping outcome (scientific conclusion apart from the operational end,
 * the engine's "RI-10 pending" note) and the proposals recorded on it — then the bounded question as the engine planned
 * it (observation and evidence, rival explanations, the alternatives incl. Keep and the reduce-only control), the plan
 * (cheapest test, stopping rule, return path, the Director's forecast — every bound with its unit, a missing one "not
 * recorded", never 0, probabilities as %), the decision fixed in advance (the commission's own pre-registration:
 * available / none / unavailable — never fetched from RI another way) and the memory check. The rail holds the related
 * records (RI question, investigation, finding, programme, duplicate / related with the engine's link states) and the
 * provenance. Every number is the engine's; nothing is applied.
 */
@Component({
  selector: 'app-pi-commission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .ri10 {
        border-left: 3px solid var(--rk-tone-warn, var(--warning));
        padding: 6px 10px;
        margin: 8px 0 0;
      }
      .k {
        margin: 12px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .answer-head {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
        margin: 0 0 6px;
      }
      .answer-head strong {
        font-size: 15px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
      .rel {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .rel .kind {
        display: block;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .hints {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
      .mono {
        font-family: var(--font-mono);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div data-testid="pi-cm-invalid">
        <app-pi-state [state]="invalidState">
          “{{ raw }}” is not a commission id.
          <a routerLink="/portfolio-intelligence/commissions">All commissions</a>
        </app-pi-state>
      </div>
    } @else if (c(); as c) {
      @let v = view()!;
      @let pr = preReg()!;
      <rk-page-shell
        [eyebrow]="'Commission #' + c.id + ' · ' + kindLabel(c.observationKind)"
        [title]="c.question"
        titleTestId="pi-cm-question"
        [trail]="trail()"
        lede="A bounded question Portfolio Intelligence sent to research on its own. The answer is recorded beside the decision it informs — nothing here is applied to an account, and nothing waits for you."
        [kpis]="kpis()"
        kpiLabel="Director's forecast"
        [asOf]="readAt()"
        source="engine commission record"
        [rail]="true"
        railLabel="Related records and provenance"
        testId="pi-cm-page"
      >
        <ng-container rkStatus>
          <span data-testid="pi-cm-outcome"><rk-chip [state]="outcomeChip()" /></span>
          <span data-testid="pi-cm-status"><rk-chip [state]="statusChip()" /></span>
        </ng-container>
        <ng-container rkActions>
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/commissions">All commissions</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>

        <div class="pi-stack">
          <!-- 1. The answer -->
          <rk-section
            title="What came back"
            hint="The returned comparison's verdict, the stopping outcome and the proposals recorded on this commission."
            [tone]="v.returnVerdict ? 'info' : null"
            testId="pi-cm-answer"
          >
            @if (v.returnVerdict; as rv) {
              <div data-testid="pi-cm-verdict">
                <p class="answer-head">
                  <span class="muted small">Verdict</span>
                  <rk-chip [state]="verdict(rv.disposition)" />
                  @if (rv.comparisonId) {
                    <a
                      [routerLink]="piRoute.comparison(rv.comparisonId)"
                      data-testid="pi-cm-comparison-link"
                      >returned comparison #{{ rv.comparisonId }}</a
                    >
                    <span class="small muted"
                      >({{ rv.comparisonStatus ?? 'status not sent' }})</span
                    >
                  }
                  @if (rv.shadowCandidate) {
                    <span class="small">· shadow candidate {{ rv.shadowCandidate }}</span>
                  }
                </p>
                <p class="small">{{ rv.summary ?? rv.reason }}</p>
                <p class="small" data-testid="pi-cm-applied">
                  <rk-chip
                    [tone]="rv.applied === false ? 'neutral' : 'warn'"
                    size="sm"
                    [label]="rv.applied === false ? 'Applied: no' : 'Applied: not stated'"
                  />
                  <strong>{{ applied(rv) }}</strong>
                </p>
                @if (rv.alternatives?.length) {
                  <p class="k">Per alternative</p>
                  <ul class="list">
                    @for (a of rv.alternatives; track $index) {
                      <li>
                        {{ a.label }}
                        <rk-chip [state]="verdict(a.verdict)" size="sm" />
                        <span class="muted">{{ a.role }}{{ a.kind ? ' · ' + a.kind : '' }}</span>
                      </li>
                    }
                  </ul>
                }
              </div>
            } @else {
              <p class="small muted" data-testid="pi-cm-verdict-none">
                No answer has returned yet{{
                  c.returnComparisonId
                    ? ' (comparison #' + c.returnComparisonId + ' is pending)'
                    : ''
                }}.
              </p>
            }
            @if (c.statusReason) {
              <p class="small" data-testid="pi-cm-reason">{{ c.statusReason }}</p>
            }

            @if (v.stoppingOutcome; as so) {
              <p class="k">Stopping outcome</p>
              <rk-fact-grid [facts]="stoppingFacts()" [columns]="2" data-testid="pi-cm-stopping" />
            }
            @if (ri10(); as note) {
              <p class="ri10 small" role="note" data-testid="pi-cm-ri10">{{ note }}</p>
            }

            <p class="k">Proposals on this commission</p>
            <app-pi-state
              [state]="proposals()"
              [compact]="true"
              emptyText="No proposal recorded on this commission."
              (retry)="loadProposals()"
            />
            @if (proposals().data?.data?.length) {
              <ul class="list" data-testid="pi-cm-proposals">
                @for (p of proposals().data!.data; track p.id) {
                  <li>
                    <a [routerLink]="piRoute.proposal(p.id)"
                      >#{{ p.id }} {{ p.alternativeLabel }}</a
                    >
                    <rk-chip [state]="propState(p.status)" size="sm" />
                    <span class="muted">effective {{ p.effectiveDisposition }} (not applied)</span>
                  </li>
                }
              </ul>
              <p class="small">
                <a
                  [routerLink]="['/portfolio-intelligence/proposals']"
                  [queryParams]="{ commissionId: c.id }"
                  >All proposals of this commission</a
                >
              </p>
            }
          </rk-section>

          <!-- 2. The bounded question -->
          <rk-section
            title="The bounded question"
            hint="The observation it came from, its evidence, the rival explanations and the alternatives the answer must choose between."
          >
            @if (v.observation; as o) {
              <p data-testid="pi-cm-observation">{{ o.text ?? o.summary }}</p>
              <rk-fact-grid [facts]="observationFacts()" [columns]="3" />
              @if (observationNumbers().length) {
                <p class="k">Numbers</p>
                <rk-fact-grid [facts]="observationNumbers()" [columns]="3" />
              }
            } @else {
              <p class="small muted">The observation record is unavailable.</p>
            }
            <p class="k">Evidence</p>
            <p class="small">
              @for (r of v.evidenceRefs; track r) {
                @if (refRoute(r); as route) {
                  <a [routerLink]="route" class="mono">{{ r }}</a>
                } @else {
                  <code>{{ r }}</code>
                }
                {{ $last ? '' : ' · ' }}
              } @empty {
                <span class="muted">none recorded</span>
              }
            </p>
            <div class="pi-pair">
              <div>
                <p class="k">Rival explanations</p>
                <ul class="list" data-testid="pi-cm-rivals">
                  @for (r of v.rivals; track r) {
                    <li>{{ r }}</li>
                  } @empty {
                    <li class="muted">none recorded</li>
                  }
                </ul>
              </div>
              <div>
                <p class="k">Subjects</p>
                <p class="small">
                  @for (sId of v.subjects; track sId) {
                    <a [routerLink]="tradingRoute.strategy(sId)">Strategy #{{ sId }}</a
                    >{{ $last ? '' : ', ' }}
                  } @empty {
                    <span class="muted">none</span>
                  }
                </p>
              </div>
            </div>
            <p class="k">Alternatives</p>
            @if (v.alternatives.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Alternatives table">
                <table class="rk-table" data-testid="pi-cm-alternatives">
                  <caption class="sr-only">
                    The alternatives, Keep and the reduce-only control always among them
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Role</th>
                      <th scope="col">Alternative</th>
                      <th scope="col">Key</th>
                      <th scope="col">Rationale</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of v.alternatives; track a.key) {
                      <tr [attr.data-testid]="'pi-cm-alt-' + a.key">
                        <td>
                          <rk-chip
                            [tone]="
                              a.role === 'keep'
                                ? 'info'
                                : a.role === 'reduce-control'
                                  ? 'neutral'
                                  : 'accent'
                            "
                            size="sm"
                            [label]="roleLabel(a.role)"
                          />
                        </td>
                        <td>
                          <strong>{{ a.label }}</strong>
                          @if (proposalKind(a.proposal); as k) {
                            <span class="muted small"> · {{ k }}</span>
                          }
                        </td>
                        <td
                          ><code>{{ a.key }}</code></td
                        >
                        <td class="small">{{ a.rationale ?? '—' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="small muted" data-testid="pi-cm-alternatives">
                The alternatives record is unavailable.
              </p>
            }
          </rk-section>

          <!-- 3. The plan -->
          <rk-section
            title="The plan"
            hint="The cheapest test, the rule that stops the research, where the answer returns and what the Research Director forecast — every bound as the engine stored it."
          >
            <div class="pi-pair">
              <div data-testid="pi-cm-first-test">
                <p class="k">Cheapest test</p>
                @if (v.firstTest; as t) {
                  <p class="small">{{ t.description ?? 'not described' }}</p>
                  <rk-fact-grid [facts]="firstTestFacts()" [columns]="2" />
                } @else {
                  <p class="small muted">unavailable</p>
                }
              </div>
              <div data-testid="pi-cm-stopping-rule">
                <p class="k">Stopping rule</p>
                @if (v.stoppingRule; as sr) {
                  <p class="small">{{ sr.criterion ?? 'no criterion recorded' }}</p>
                  <rk-fact-grid [facts]="stoppingRuleFacts()" [columns]="2" />
                  @if ((sr.closeIf?.length ?? 0) + (sr.waitIf?.length ?? 0) > 0) {
                    <ul class="list">
                      @for (x of sr.closeIf ?? []; track $index) {
                        <li>close if: {{ x }}</li>
                      }
                      @for (x of sr.waitIf ?? []; track $index) {
                        <li>wait if: {{ x }}</li>
                      }
                    </ul>
                  }
                } @else {
                  <p class="small muted">unavailable</p>
                }
              </div>
              <div data-testid="pi-cm-return-path">
                <p class="k">Returns to</p>
                @if (v.returnPath; as p) {
                  <p class="small">{{ p.destination ?? 'destination not recorded' }}</p>
                  <rk-fact-grid [facts]="returnFacts()" [columns]="2" />
                } @else {
                  <p class="small muted">unavailable</p>
                }
              </div>
              <div data-testid="pi-cm-forecast">
                <p class="k">Director's forecast</p>
                @if (v.forecast) {
                  <rk-fact-grid [facts]="forecastFacts()" [columns]="2" />
                } @else {
                  <p class="small muted">unavailable</p>
                }
              </div>
            </div>
          </rk-section>

          <!-- 4. The decision fixed in advance -->
          <rk-section
            title="Decision fixed in advance"
            hint="The research question's pre-registered decision rule, as the commission projects it under portfolio.read."
          >
            <div data-testid="pi-cm-decision-rule">
              <p class="answer-head">
                <span data-testid="pi-cm-prereg-state"><rk-chip [state]="preRegChip()" /></span>
                @if (pr.sealed) {
                  <rk-chip tone="warn" size="sm" label="Sealed (shown to you as intel.admin)" />
                }
              </p>
              @if (pr.state === 'available') {
                <p
                  ><strong>{{ pr.decision }}</strong></p
                >
                @if (pr.criteria.length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Decision criteria table"
                  >
                    <table class="rk-table">
                      <caption class="sr-only"> Decision criteria </caption>
                      <thead>
                        <tr>
                          <th scope="col">Rule</th>
                          <th scope="col">Means</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (cr of pr.criteria; track $index) {
                          <tr>
                            <td
                              ><code>{{ cr.metric }} {{ cr.op }} {{ cr.threshold }}</code></td
                            >
                            <td class="small">{{ cr.description ?? '—' }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
                <p class="small muted">
                  {{ pr.combine ? 'Combine: ' + pr.combine + ' · ' : '' }}declared
                  {{ pr.declaredBeforeResults === false ? 'after' : 'before' }} results{{
                    pr.declaredAtUtc ? ' · ' + stamp(pr.declaredAtUtc) : ''
                  }}{{ pr.source ? ' · ' + pr.source : '' }}
                  @if (pr.researchQuestionId) {
                    ·
                    <a [routerLink]="riRoute.question(pr.researchQuestionId)"
                      >RI question #{{ pr.researchQuestionId }}</a
                    >
                  }
                </p>
              } @else {
                <p class="small">
                  {{ pr.text }}
                  @if (pr.state === 'unavailable' && pr.researchQuestionId) {
                    <span class="muted"> (RI question #{{ pr.researchQuestionId }})</span>
                  }
                </p>
              }
            </div>
          </rk-section>

          <!-- 5. Memory check -->
          <rk-section
            title="Memory check"
            hint="What research memory held on this question before anything was commissioned."
            [level]="3"
          >
            <div data-testid="pi-cm-memory">
              @if (v.memoryCheck; as m) {
                <p class="small">
                  Retrieval <code>{{ m.retrieval ?? 'not recorded' }}</code>
                  @if (m.noRelevantPrecedent) {
                    <rk-chip tone="neutral" size="sm" label="No relevant precedent" />
                  }
                  @if (m.embeddingsUsed !== undefined) {
                    <span class="muted">
                      · embeddings {{ m.embeddingsUsed ? 'used' : 'not used' }}</span
                    >
                  }
                  {{ m.reason ? ' — ' + m.reason : '' }}
                </p>
                @if (m.results?.length) {
                  <ul class="list">
                    @for (r of m.results; track $index) {
                      <li>
                        #{{ r.rank }} <code>{{ r.key }}</code> {{ r.kind }} · {{ r.classification }}
                        @if (r.questionId) {
                          ·
                          <a [routerLink]="riRoute.question(r.questionId)"
                            >question #{{ r.questionId }}</a
                          >
                        }
                      </li>
                    }
                  </ul>
                }
              } @else {
                <p class="small muted">not recorded</p>
              }
            </div>
          </rk-section>
        </div>

        <div rkRail class="pi-stack">
          <rk-section title="Related records" [level]="3">
            <ul class="rel" data-testid="pi-cm-links">
              <li>
                <span class="kind">Scope</span>
                @if (accountRoute(c.tradingAccountId); as r) {
                  <a [routerLink]="r">Account #{{ c.tradingAccountId }}</a>
                }
                @if (c.portfolioBacktestRunId) {
                  <a [routerLink]="tradingRoute.portfolioBacktest(c.portfolioBacktestRunId)"
                    >Portfolio backtest #{{ c.portfolioBacktestRunId }}</a
                  >
                }
                @if (!c.tradingAccountId && !c.portfolioBacktestRunId) {
                  <span class="muted">none</span>
                }
              </li>
              <li>
                <span class="kind">RI research</span>
                @if (c.researchQuestionId) {
                  <a
                    [routerLink]="riRoute.question(c.researchQuestionId)"
                    data-testid="pi-cm-question-link"
                    >question #{{ c.researchQuestionId }}</a
                  >
                }
                @if (c.investigationId) {
                  ·
                  <a
                    [routerLink]="riRoute.investigation(c.investigationId)"
                    data-testid="pi-cm-investigation-link"
                    >investigation #{{ c.investigationId }}</a
                  >
                }
                @if (c.findingId) {
                  ·
                  <a [routerLink]="riRoute.finding(c.findingId)">finding #{{ c.findingId }}</a>
                }
                @if (c.programmeId) {
                  ·
                  <a [routerLink]="riRoute.programme(c.programmeId)"
                    >programme #{{ c.programmeId }}</a
                  >
                }
                @if (!c.researchQuestionId && !c.investigationId) {
                  <span class="muted">none — no research was commissioned for this outcome</span>
                }
              </li>
              @switch (link(c.duplicateOfInvestigationId, c.duplicateOfInvestigationLink)) {
                @case ('linked') {
                  <li>
                    <span class="kind">Duplicate of</span>
                    <a [routerLink]="riRoute.investigation(c.duplicateOfInvestigationId)"
                      >investigation #{{ c.duplicateOfInvestigationId }}</a
                    >
                  </li>
                }
                @case ('withheld') {
                  <li>
                    <span class="kind">Duplicate of</span>
                    an investigation
                    <span class="muted" data-testid="pi-cm-duplicate-hidden">{{ withheld }}</span>
                  </li>
                }
                @case ('unknown') {
                  @if (c.status === 'RefusedDuplicate') {
                    <li>
                      <span class="kind">Duplicate of</span>
                      an investigation
                      <span class="muted" data-testid="pi-cm-duplicate-hidden">{{ hidden }}</span>
                    </li>
                  }
                }
              }
              @switch (link(c.relatedCommissionId, c.relatedCommissionLink)) {
                @case ('linked') {
                  <li>
                    <span class="kind">Related commission</span>
                    <a [routerLink]="piRoute.commission(c.relatedCommissionId)"
                      >commission #{{ c.relatedCommissionId }}</a
                    >
                  </li>
                }
                @case ('withheld') {
                  <li>
                    <span class="kind">Related commission</span>
                    <span class="muted" data-testid="pi-cm-related-hidden">{{ withheld }}</span>
                  </li>
                }
                @case ('unknown') {
                  @if (c.replayCount > 0 || c.status === 'RefusedLoop') {
                    <li>
                      <span class="kind">Related commission</span>
                      <span class="muted" data-testid="pi-cm-related-hidden">{{ hidden }}</span>
                    </li>
                  }
                }
              }
              @if (v.observation?.sourceComparisonId; as sc) {
                <li>
                  <span class="kind">Observed in</span>
                  <a [routerLink]="piRoute.comparison(sc)">comparison #{{ sc }}</a>
                </li>
              }
              @if (c.returnComparisonId) {
                <li>
                  <span class="kind">Returned to</span>
                  <a [routerLink]="piRoute.comparison(c.returnComparisonId)"
                    >comparison #{{ c.returnComparisonId }}</a
                  >
                </li>
              }
              <li>
                <span class="kind">Proposals</span>
                <a
                  [routerLink]="['/portfolio-intelligence/proposals']"
                  [queryParams]="{ commissionId: c.id }"
                  >proposals of this commission</a
                >
              </li>
            </ul>
          </rk-section>
          @if (hints().length) {
            <rk-section title="What this means" [level]="3">
              <ul class="hints" data-testid="pi-cm-hints">
                @for (h of hints(); track $index) {
                  <li>{{ h }}</li>
                }
              </ul>
            </rk-section>
          }
          <rk-section title="Provenance" [level]="3">
            <rk-fact-grid [facts]="provenance()" [columns]="1" />
          </rk-section>
        </div>
      </rk-page-shell>
    } @else {
      <app-pi-state
        [state]="state()"
        shape="facts"
        unavailableTestId="pi-cm-unavailable"
        (retry)="load()"
      >
        <a routerLink="/portfolio-intelligence/commissions">All commissions</a>
      </app-pi-state>
    }
  `,
})
export class PiCommissionPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one (older engine). */
  readonly hidden = HIDDEN_OR_MISSING;
  readonly withheld = WITHHELD;
  readonly link = linkStateOf;
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly applied = appliedText;
  readonly kindLabel = kindLabel;
  readonly propState = proposalState;
  readonly refRoute = evidenceRefRoute;
  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly tradingRoute = tradingRoute;
  /** Kept for callers / specs that read the words: a missing field is "not recorded". */
  readonly recorded = recorded;
  readonly probabilityText = probabilityText;
  readonly notRecorded = NOT_RECORDED_TEXT;
  readonly invalidState = { status: 'notFound', message: null } as const;
  raw = '';
  id: number | null = null;

  readonly state = signal<PiState<PortfolioCommissionDto>>(LOADING);
  readonly proposals = signal<PanelState<PagedData<PortfolioProposalDto>>>(LOADING);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly c = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly view = computed(() => (this.c() ? commissionView(this.c()!) : null));
  readonly outcome = computed(() =>
    this.c() ? OUTCOME_LABEL[outcomeOfCommission(this.c()!)] : '',
  );
  readonly preReg = computed(() => (this.c() ? preRegistrationView(this.c()!) : null));
  readonly ri10 = computed(() => (this.view() ? ri10Note(this.view()!) : null));

  readonly outcomeChip = computed<RkState>(() => {
    const c = this.c();
    if (!c) return { tone: 'neutral', label: '' };
    const k = outcomeOfCommission(c);
    const tone =
      k === 'duplicateRefused' || k === 'loopRefused'
        ? 'warn'
        : k === 'answerFromMemory'
          ? 'neutral'
          : 'info';
    return {
      tone,
      label: this.outcome() + (c.replayCount > 0 ? ` · replayed ${c.replayCount}×` : ''),
      hint: c.lastReplayAtUtc ? `Last replay ${utcStamp(c.lastReplayAtUtc)}` : undefined,
    };
  });
  readonly statusChip = computed(() => commissionStatusState(this.c()?.status));
  readonly preRegChip = computed(() =>
    this.preReg()
      ? preRegistrationState(this.preReg()!)
      : ({ tone: 'neutral', label: '' } as RkState),
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const c = this.c();
    if (!c) return [];
    const t: RkCrumb[] = [{ label: 'Commissions', route: '/portfolio-intelligence/commissions' }];
    if (c.tradingAccountId)
      t.push({
        kind: 'Account',
        label: `#${c.tradingAccountId}`,
        route: piAccountRoute(c.tradingAccountId)!,
      });
    t.push({ kind: 'Commission', label: `#${c.id}` });
    return t;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const f = this.view()?.forecast;
    const sr = this.view()?.stoppingRule;
    if (!this.c()) return [];
    return [
      {
        label: 'P(decision changes)',
        value: probabilityText(f?.decisionChangeProbability),
        caption: 'the Director’s forecast',
        testId: 'pi-cm-kpi-change',
      },
      {
        label: 'P(resolves)',
        value: probabilityText(f?.resolutionProbability),
        caption: 'within the stopping rule',
      },
      {
        label: 'Decision value',
        value: plain(f?.decisionValue),
        caption: 'the Director’s score (engine scale)',
      },
      {
        label: 'Compute budget',
        value:
          typeof sr?.maxComputeSeconds === 'number'
            ? duration(sr.maxComputeSeconds)
            : NOT_RECORDED_TEXT,
        caption:
          typeof f?.computeSeconds === 'number'
            ? `forecast ${duration(f.computeSeconds)} · the stopping rule's maximum`
            : 'the stopping rule’s maximum',
      },
      {
        label: 'Iterations',
        value: typeof sr?.maxIterations === 'number' ? `≤ ${sr.maxIterations}` : NOT_RECORDED_TEXT,
        unit: typeof sr?.maxIterations === 'number' ? 'iterations' : undefined,
        caption: 'the stopping rule’s maximum',
      },
      {
        label: 'Replays',
        value: num(this.c()!.replayCount),
        unit: 'times',
        caption: 'the same observation reached again',
      },
    ];
  });

  readonly stoppingFacts = computed<RkFact[]>(() => {
    const so = this.view()?.stoppingOutcome;
    if (!so) return [];
    const f: RkFact[] = [
      {
        label: 'Scientific conclusion',
        value: so.scientificConclusion,
        empty: 'not assessed',
      },
      {
        label: 'Operational end',
        value: so.operationalReason,
        empty: 'none',
      },
      {
        label: 'Narrowest conclusion',
        value: so.narrowestConclusion,
        empty: 'none (RI-10 pending)',
      },
    ];
    if (so.reopenRule)
      f.push({
        label: 'Reopening rule',
        value: so.reopenRule,
        aside: so.evidenceGrowth !== undefined ? `evidence growth ${so.evidenceGrowth}` : undefined,
      });
    if (so.investigationOutcome || so.investigationStage)
      f.push({
        label: 'Investigation',
        value: [so.investigationStage, so.investigationOutcome].filter(Boolean).join(' · '),
      });
    if (so.evidenceVersion)
      f.push({ label: 'Evidence version', value: so.evidenceVersion, mono: true });
    return f;
  });

  readonly observationFacts = computed<RkFact[]>(() => {
    const o = this.view()?.observation;
    const c = this.c();
    if (!o || !c) return [];
    return [
      {
        label: 'Kind',
        value: kindLabel(o.kind ?? c.observationKind),
        aside: o.kind ?? c.observationKind,
      },
      {
        label: 'Evidence volume',
        value: num(o.evidenceVolume ?? c.evidenceVolume),
        unit: 'observations of evidence',
      },
      { label: 'Supported', value: o.supported, empty: 'inconclusive' },
      { label: 'Blocks reallocation', value: o.blocksReallocation ? 'yes' : 'no' },
      {
        label: 'Source',
        value: o.sourceKey,
        mono: true,
        route: evidenceRefRoute(o.sourceKey ?? '') ?? undefined,
      },
      { label: 'Record version', value: o.version, mono: true },
    ];
  });

  readonly observationNumbers = computed<RkFact[]>(() =>
    Object.entries(this.view()?.observation?.numbers ?? {})
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, n]) => ({
        label: numberLabel(k),
        value: num(n),
        aside: k,
        hint: 'The engine sends no unit for this number.',
      })),
  );

  readonly firstTestFacts = computed<RkFact[]>(() => {
    const t = this.view()?.firstTest;
    if (!t) return [];
    return [
      { label: 'Method', value: t.method, mono: true },
      { label: 'History', value: t.history },
      {
        label: 'Compute',
        value: recorded(t.computeSeconds, 's compute'),
        testId: 'pi-cm-first-test-compute',
      },
      {
        label: 'New freshness buckets',
        value: recorded(t.exposureBuckets, 'new freshness bucket(s)'),
        testId: 'pi-cm-first-test-buckets',
      },
    ];
  });

  readonly stoppingRuleFacts = computed<RkFact[]>(() => {
    const s = this.view()?.stoppingRule;
    if (!s) return [];
    return [
      { label: 'Iterations', value: atMost(s.maxIterations, 'iteration(s)') },
      {
        label: 'Compute',
        value:
          typeof s.maxComputeSeconds === 'number'
            ? `at most ${duration(s.maxComputeSeconds)}`
            : NOT_RECORDED_TEXT,
      },
    ];
  });

  readonly returnFacts = computed<RkFact[]>(() => {
    const p = this.view()?.returnPath;
    if (!p) return [];
    return [
      { label: 'Comparison', value: p.comparison },
      { label: 'Against', value: p.incumbent },
      { label: 'Scope', value: p.scope, mono: true },
      { label: 'Purpose', value: p.purpose },
      {
        label: 'Objective',
        value: p.objectiveVersion ? `v${p.objectiveVersion}` : null,
        route: p.tradingAccountId
          ? (piAccountRoute(p.tradingAccountId, 'objective') ?? undefined)
          : undefined,
      },
      {
        label: 'Alternatives',
        value: (p.alternativeKeys ?? []).join(', '),
        mono: true,
        empty: 'none recorded',
      },
    ];
  });

  readonly forecastFacts = computed<RkFact[]>(() => {
    const f = this.view()?.forecast;
    if (!f) return [];
    return [
      { label: 'Decision value', value: plain(f.decisionValue), testId: 'pi-cm-fc-value' },
      {
        label: 'Change probability',
        value: probabilityText(f.decisionChangeProbability),
        testId: 'pi-cm-fc-change',
      },
      { label: 'Resolution probability', value: probabilityText(f.resolutionProbability) },
      { label: 'Familiarity', value: plain(f.familiarity) },
      {
        label: 'Compute',
        value:
          typeof f.computeSeconds === 'number' ? duration(f.computeSeconds) : NOT_RECORDED_TEXT,
      },
      { label: 'Model tokens', value: recorded(f.llmTokens, 'tokens'), testId: 'pi-cm-fc-tokens' },
      { label: 'Freshness buckets', value: recorded(f.exposureBuckets, 'bucket(s)') },
      { label: 'Horizon', value: recorded(f.horizonDays, 'day(s)') },
      { label: 'Difficulty', value: plain(f.difficulty) },
    ];
  });

  readonly hints = computed<string[]>(() => {
    const c = this.c();
    const v = this.view();
    if (!c || !v) return [];
    const h: string[] = [];
    if (v.returnVerdict?.applied === false)
      h.push(
        'The returned verdict is recorded beside the decision only: the account did not change.',
      );
    else if (!v.returnVerdict && (c.investigationId || c.researchQuestionId))
      h.push('Research is open: the answer returns to the comparison named under “The plan”.');
    if (!c.researchQuestionId && !c.investigationId)
      h.push(
        'This outcome opened no research: the engine answered or refused it without a new question.',
      );
    if (this.ri10())
      h.push(
        'Reopening follows the interim evidence-growth rule until RI-10 scoped stopping is installed.',
      );
    return h.slice(0, 3);
  });

  readonly provenance = computed<RkFact[]>(() => {
    const c = this.c();
    if (!c) return [];
    return [
      { label: 'Fingerprint', value: c.observationFingerprint, mono: true },
      { label: 'Class', value: c.observationClassKey, mono: true },
      { label: 'Conclusion', value: c.conclusion },
      { label: 'Created', value: utcStamp(c.createdAtUtc) },
      { label: 'Updated', value: utcStamp(c.updatedAtUtc) },
      { label: 'Closed', value: c.closedAtUtc ? utcStamp(c.closedAtUtc) : null, empty: 'open' },
      {
        label: 'Last replay',
        value: c.lastReplayAtUtc ? utcStamp(c.lastReplayAtUtc) : null,
        empty: 'never replayed',
      },
    ];
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('commissions').subscribe((t) => {
        if (
          t.event?.subjectId != null &&
          t.event.subjectType === 'commission' &&
          t.event.subjectId !== this.id
        )
          return;
        this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  accountRoute(id: number | null): (string | number)[] | null {
    return piAccountRoute(id);
  }

  verdict(v: string | null | undefined): RkState {
    return verdictState(v ?? null);
  }

  roleLabel(role: string): string {
    return ROLE_LABEL[role] ?? role;
  }

  proposalKind(p: Record<string, unknown> | undefined): string | null {
    const k = p?.['kind'];
    return typeof k === 'string' ? k : null;
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.commissionDetail(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        const s = hiddenOrMissing(
          piEnvelope(r, 'The engine refused the commission.'),
          'commission',
        );
        this.state.set(s);
        if (s.status === 'ready' && s.data) {
          this.loadProposals();
        }
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(
          hiddenOrMissing(piFailure(e, 'Could not load the commission.'), 'commission'),
        );
      },
    });
  }

  loadProposals(): void {
    if (this.id === null) return;
    this.api.proposals({ commissionId: this.id, itemCountPerPage: 50 }).subscribe({
      next: (r) =>
        this.proposals.set(
          envelopeState(r, 'The engine refused the proposals.', (d) => !d?.data?.length),
        ),
      error: (e) => this.proposals.set(failureState(e, 'Could not load the proposals.')),
    });
  }
}
