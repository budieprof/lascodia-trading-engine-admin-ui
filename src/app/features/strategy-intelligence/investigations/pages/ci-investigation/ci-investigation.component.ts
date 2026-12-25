import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
  ofTotal,
  shortSha,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { IDLE, LOADING, type PanelState } from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { CiTimelineComponent } from '../../components/ci-timeline/ci-timeline.component';
import {
  INVESTIGATION_AREA,
  actionTally,
  actionsOf,
  asOfParam,
  asOfQuery,
  causeState,
  causeText,
  checkOutcomeState,
  checksOf,
  claimState,
  claimsOf,
  criticState,
  critiqueOf,
  dataLimitsOf,
  evidenceOf,
  evidenceState,
  justificationOf,
  nextBudgetOf,
  checkNumberText,
  numberLabel,
  strategyWords,
  numberText,
  readFailure,
  readState,
  recommendationOf,
  refKnown,
  refLabel,
  refQuery,
  refRoute,
  reopenOf,
  scoreText,
  stateState,
  viewStatus,
  type BudgetRow,
} from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { StrategyInvestigation, StrategyTimeline } from '../../types/investigation.types';

/** One entry of the Related records rail (route + optional query). */
interface RelatedLink {
  readonly kind: string;
  readonly text: string;
  readonly route: readonly (string | number)[];
  readonly query?: Record<string, string | number> | null;
  readonly testId?: string;
}

/**
 * One cross-capability investigation (`GET investigations/{id}?asOf`, smx.read; `-14` = hidden from you or does not exist).
 * Leads with the answer (research kit §3): the title is the cause in plain words (SX-4's situation, never the question's
 * wording), with the state, the evidence and the Critic as chips, a fact grid and a strip of counts with ONE as-of. Then
 * the body in the order a person investigates it: the evidence the cause REQUIRES (present / missing — an incomplete case
 * takes no action), the diagnosis checks it rests on, the actions within authority and the keyed effects they wrote
 * (joined by `effectKey`), the Director's ranked next budget (a bar list with a Table toggle), the justification of a
 * changed conclusion and the stitched timeline. The rail holds the Critic, the recommendation (agent output, never an
 * action), the related records and the provenance (the full input digest). SMX proposes, never applies.
 */
@Component({
  selector: 'app-ci-investigation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    CiTimelineComponent,
  ],
  styleUrls: ['../../styles/ci.scss'],
  styles: [
    `
      .facts {
        padding: 10px 14px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
      }
      .lead {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
        margin: 0 0 4px;
      }
      .lead strong {
        font-size: 14px;
      }
      .bars {
        list-style: none;
        margin: 10px 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .bar-row {
        display: grid;
        grid-template-columns: 2rem minmax(0, 1fr);
        gap: 2px 8px;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid transparent;
      }
      .bar-row.selected {
        border-color: var(--rk-hairline-strong, var(--border));
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .rank {
        font-variant-numeric: tabular-nums;
        font-weight: 650;
        color: var(--text-secondary);
      }
      .bar-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        min-width: 0;
      }
      .track {
        position: relative;
        height: 10px;
        margin: 6px 0 4px;
        border-radius: 3px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        overflow: hidden;
      }
      .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 0 3px 3px 0;
        background: var(--rk-series-1, var(--accent));
      }
      .figs {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 14px;
        font-size: 12px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .figs b {
        color: var(--text-primary);
        font-weight: 600;
      }
      .nums {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 12px;
        font-variant-numeric: tabular-nums;
      }
      .nums b {
        font-weight: 600;
      }
      .dl {
        display: grid;
        grid-template-columns: minmax(7rem, max-content) minmax(0, 1fr);
        gap: 6px 10px;
        margin: 8px 0 0;
        font-size: 12.5px;
      }
      .dl dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        padding-top: 2px;
      }
      .dl dd {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .obj {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
      }
      .obj li {
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline, var(--border));
        font-size: 12.5px;
      }
      .obj li:first-child {
        border-top: 0;
      }
      .digest {
        display: block;
        margin: 4px 0;
        padding: 4px 6px;
        border-radius: 6px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        overflow-wrap: anywhere;
      }
      pre.inputs {
        margin: 6px 0 0;
        max-height: 16rem;
        overflow: auto;
        padding: 6px 8px;
        border-radius: 6px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .arrow {
        color: var(--text-secondary);
      }
      .ev-anchor {
        scroll-margin-top: 80px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="ci-d-loading">
        <rk-skeleton shape="facts" [count]="8" label="Loading the investigation…" />
        <rk-skeleton shape="kpis" [count]="6" />
        <rk-skeleton shape="table" [count]="5" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell [title]="'Investigation #' + id()" eyebrow="Cross-capability investigation">
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a class="btn btn-sm" [routerLink]="area">All investigations</a>
        </ng-container>
        @if (status(); as st) {
          <rk-state
            [status]="st"
            [message]="state().message"
            permission="smx.read"
            why="it is the key that reads investigations"
            (retry)="load()"
          />
        }
      </rk-page-shell>
    }

    @if (state().data; as x) {
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="causeTitle()"
        titleTestId="ci-d-cause"
        [trail]="trail()"
        [rail]="true"
        railLabel="The Critic, the recommendation, related records and provenance"
        testId="ci-d-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ci-d-state"><rk-chip [state]="stateChip()" /></span>
          <rk-chip
            [tone]="x.evidenceComplete ? 'ok' : 'warn'"
            [label]="x.evidenceComplete ? 'Evidence complete' : 'Evidence incomplete'"
          />
          <rk-chip [state]="criticHeader()" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'strategies', x.strategyId]"
            [queryParams]="asOfLink()"
            data-testid="ci-d-stitched"
            >Stitched timeline</a
          >
          @if (canManage) {
            <a
              class="btn btn-sm"
              [routerLink]="[area, 'ask']"
              [queryParams]="{ strategyId: x.strategyId }"
              data-testid="ci-d-ask"
              >Ask again…</a
            >
          } @else {
            <button
              type="button"
              class="btn btn-sm"
              disabled
              title="Asking a question needs smx.manage"
              aria-label="Ask again… (needs smx.manage)"
              data-testid="ci-d-ask"
            >
              Ask again…
            </button>
          }
        </ng-container>
        <div rkLede>
          <p class="lede">
            {{ x.summary }}
            @if (x.stateReason) {
              <span data-testid="ci-d-state-reason">{{ x.stateReason }}.</span>
            }
          </p>
          <p class="lede">
            <strong>SMX proposes, never applies:</strong> no order, size or lifecycle change.
          </p>
        </div>

        <div class="facts" data-testid="ci-d-facts">
          <rk-fact-grid [facts]="facts()" [columns]="3" />
        </div>

        <div data-testid="ci-d-kpis">
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Investigation at a glance"
            [asOf]="x.asOfUtc"
            [source]="source()"
          />
        </div>

        @if (!x.evidenceComplete) {
          <p class="ci-notice ci-notice--warn" role="note" data-testid="ci-d-incomplete">
            <span
              >Not every required piece of evidence appeared: no downstream action is taken on an
              incomplete case.</span
            >
          </p>
        }
        @if (asOf(); as a) {
          <p class="ci-notice ci-notice--info" role="note" data-testid="ci-d-asof">
            <span
              >Viewing as known at <strong>{{ stamp(a) }}</strong> — live updates are off.</span
            >
            <a [routerLink]="[area, x.id]" data-testid="ci-d-now">Back to now</a>
          </p>
        }
        @if (stale(); as m) {
          <p class="ci-stale" role="status" data-testid="ci-d-stale">
            <span><strong>Could not refresh</strong> — {{ m }} Showing what was read before.</span>
            <button type="button" class="btn btn-sm" (click)="load()">Retry</button>
          </p>
        }

        <!-- 1. The evidence the cause requires -->
        <rk-section
          title="Evidence the cause requires"
          [count]="evidenceCountText()"
          countNoun="present"
          [tone]="x.evidenceComplete ? null : 'warn'"
          hint="Each requirement of the diagnosed cause, present or missing. A missing one stops every downstream action."
          [flush]="evidence().length > 0"
          testId="ci-d-evidence"
        >
          @if (evidence().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Required evidence table"
            >
              <table class="rk-table">
                <caption class="sr-only"> Each requirement, present or missing </caption>
                <thead>
                  <tr>
                    <th scope="col">Requirement</th>
                    <th scope="col">State</th>
                    <th scope="col">Detail</th>
                    <th scope="col">Records</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of evidence(); track e.id) {
                    <tr [attr.data-testid]="'ci-d-ev-' + e.id">
                      <th scope="row" class="wrap">
                        <span class="ev-anchor" [id]="'ci-ev-' + e.id" tabindex="-1">{{
                          e.requirement
                        }}</span>
                        <div class="sub"
                          ><code>{{ e.id }}</code></div
                        >
                      </th>
                      <td><rk-chip [state]="evState(e.present)" size="sm" /></td>
                      <td class="wrap">{{ e.detail }}</td>
                      <td>
                        @for (r of e.refs; track r) {
                          <div>
                            @if (route(r); as link) {
                              <a [routerLink]="link" [queryParams]="refQ(r)">{{ label(r) }}</a>
                            } @else {
                              <code>{{ r }}</code>
                            }
                          </div>
                        } @empty {
                          <span class="muted">none cited</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No evidence requirement recorded"
              emptyText="The engine records one per requirement of the diagnosed cause."
            />
          }
        </rk-section>

        <!-- 2. Diagnosis -->
        <rk-section
          title="Diagnosis"
          [count]="checks().length"
          countNoun="checks"
          hint="SX-4's checks the cause rests on, in the engine's order. Numbers as sent; the engine sends no units for them."
          testId="ci-d-diagnosis"
        >
          @if (checks().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Diagnosis checks table"
            >
              <table class="rk-table" data-testid="ci-d-checks">
                <caption class="sr-only"> The checks the cause rests on </caption>
                <thead>
                  <tr>
                    <th scope="col">Check</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Numbers</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of checks(); track c.id) {
                    <tr [attr.data-testid]="'ci-d-check-' + c.id">
                      <th scope="row" class="wrap">
                        {{ c.question }}
                        <div class="sub"
                          ><code>{{ c.id }}</code></div
                        >
                      </th>
                      <td><rk-chip [state]="checkState(c.outcome)" size="sm" /></td>
                      <td>
                        <span class="nums">
                          @for (n of c.numbers; track n.name) {
                            <span [attr.data-testid]="'ci-d-num-' + c.id + '-' + n.name"
                              >{{ numLabel(n.name) }} <b>{{ checkNum(n) }}</b></span
                            >
                          }
                        </span>
                        @if (unitless(c.numbers); as missing) {
                          <div class="sub">unit not sent: {{ missing }}</div>
                        }
                        @if (!c.numbers.length) {
                          <span class="muted">none</span>
                        }
                      </td>
                      <td class="wrap">{{ c.detail }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted m0">No diagnosis check recorded.</p>
          }
          @if (claims().length) {
            <h4 class="h4">Claims</h4>
            <ul class="plain" data-testid="ci-d-claims">
              @for (c of claims(); track $index) {
                <li>
                  <rk-chip [state]="claimOf(c.status)" size="sm" />
                  {{ c.claim }}
                  @if (c.evidence) {
                    <span class="muted small"
                      >— evidence <code>{{ c.evidence }}</code></span
                    >
                  }
                </li>
              }
            </ul>
          }
          @if (reopen().length) {
            <h4 class="h4">What would reopen it</h4>
            <ul class="plain" data-testid="ci-d-reopen">
              @for (r of reopen(); track $index) {
                <li>
                  @if (r.stopRecordId) {
                    <a [routerLink]="['/research-studio/intelligence/stops', r.stopRecordId]"
                      >RI-10 stop #{{ r.stopRecordId }}</a
                    >
                    ·
                  }
                  {{ r.text }}
                  @if (r.triggerKind) {
                    <rk-chip kind="fact" key="trigger" [label]="spaced(r.triggerKind)" size="sm" />
                  }
                </li>
              }
            </ul>
          }
          @if (limits().length) {
            <h4 class="h4">What the data cannot say</h4>
            <ul class="plain" data-testid="ci-d-limits">
              @for (l of limits(); track $index) {
                <li>{{ l }}</li>
              }
            </ul>
          }
        </rk-section>

        <!-- 3. Actions within authority -->
        <rk-section
          title="Actions within authority"
          [count]="actions().length"
          countNoun="actions"
          hint="SMX proposes, never applies: an effect is a queued research question, an RI-10 correction wake or a recorded proposal — never an order, a size or a strategy status. Authority is read again before every effect."
          [flush]="actions().length > 0"
          testId="ci-d-actions"
        >
          @if (actions().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Actions table">
              <table class="rk-table">
                <caption class="sr-only">
                  Every downstream action with its outcome within authority
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Outcome</th>
                    <th scope="col">Action</th>
                    <th scope="col">Writes an effect?</th>
                    <th scope="col">Target</th>
                    <th scope="col">Effect</th>
                    <th scope="col">Key</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of actions(); track $index; let i = $index) {
                    <tr [attr.data-testid]="'ci-d-action-' + i">
                      <td><rk-chip [tone]="a.tone" [label]="a.outcomeText" size="sm" /></td>
                      <th scope="row" class="wrap">
                        {{ spaced(a.kind) }}
                        <div class="sub">{{ a.description }}</div>
                      </th>
                      <td>{{ a.effectful ? 'Yes' : 'No' }}</td>
                      <td>
                        @if (a.target; as t) {
                          @if (route(t); as link) {
                            <a [routerLink]="link" [queryParams]="refQ(t)">{{ label(t) }}</a>
                          } @else {
                            <code>{{ t }}</code>
                          }
                        } @else {
                          <span class="muted">none</span>
                        }
                      </td>
                      <td>
                        @if (a.effectRef; as r) {
                          @if (route(r); as link) {
                            <a [routerLink]="link" [queryParams]="refQ(r)">{{ label(r) }}</a>
                          } @else {
                            <code>{{ r }}</code>
                          }
                        } @else {
                          <span class="muted">none</span>
                        }
                      </td>
                      <td>
                        @if (a.effectKey; as k) {
                          <code [attr.title]="k">{{ k }}</code>
                        } @else {
                          <span class="muted">no key</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted m0">No downstream action for this cause.</p>
          }
          <div rkFooter class="ci-pad">
            <h4 class="h4">Effects written</h4>
            @if (x.effects?.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Effects written table"
              >
                <table class="rk-table" data-testid="ci-d-effects">
                  <caption class="sr-only">
                    Each keyed effect, applied once per organisation, joined to its action by key
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Kind</th>
                      <th scope="col">Detail</th>
                      <th scope="col">Target</th>
                      <th scope="col">From action</th>
                      <th scope="col">When (UTC)</th>
                      <th scope="col">Key</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (f of x.effects!; track f.id) {
                      <tr [attr.data-testid]="'ci-d-effect-' + f.id">
                        <th scope="row">{{ spaced(f.kind) }}</th>
                        <td class="wrap">{{ f.detail }}</td>
                        <td>
                          @if (f.targetRef; as t) {
                            @if (route(t); as link) {
                              <a [routerLink]="link" [queryParams]="refQ(t)">{{ label(t) }}</a>
                            } @else {
                              <code>{{ t }}</code>
                            }
                          } @else {
                            <span class="muted">none</span>
                          }
                        </td>
                        <td>{{ actionOfEffect(f.effectKey) }}</td>
                        <td class="num">{{ stamp(f.atUtc) }}</td>
                        <td>
                          <code
                            [attr.data-testid]="'ci-d-effect-key-' + f.id"
                            [attr.title]="f.effectKey"
                            >{{ f.effectKey }}</code
                          >
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted m0">No effect written.</p>
            }
            <p class="small m0" style="margin-top: 6px">
              <rk-chip
                tone="hidden"
                size="sm"
                label="An effect built on research hidden from you is left out of this list"
              />
            </p>
          </div>
        </rk-section>

        <!-- 4. The next budget -->
        <rk-section
          title="The next budget"
          [count]="budget()?.ranked?.length ?? null"
          countNoun="candidates"
          hint="The Director's deterministic ranking. Worth = decision value × change probability; cost from the compute estimate; score = worth ÷ cost, unitless."
          testId="ci-d-budget"
        >
          <ng-container rkToolbar>
            @if (budget()?.ranked?.length) {
              <span class="seg" role="group" aria-label="Show the ranking as">
                <button
                  type="button"
                  [attr.aria-pressed]="budgetView() === 'bars'"
                  (click)="budgetView.set('bars')"
                  data-testid="ci-d-budget-bars"
                >
                  Bars
                </button>
                <button
                  type="button"
                  [attr.aria-pressed]="budgetView() === 'table'"
                  (click)="budgetView.set('table')"
                  data-testid="ci-d-budget-table"
                >
                  Table
                </button>
              </span>
            }
          </ng-container>
          @if (budget(); as b) {
            <p class="lead" data-testid="ci-d-budget-selected">
              @if (b.selectedKey) {
                <span class="muted">Selected</span>
                <strong>{{ selectedTitle() ?? b.selectedKey }}</strong>
                <code>{{ b.selectedKey }}</code>
              } @else {
                <rk-chip tone="neutral" label="Nothing deserves the budget now." />
              }
            </p>
            <p class="muted m0">{{ b.explanation }}</p>
            @if (b.ranked.length) {
              @if (budgetView() === 'bars') {
                <ol class="bars" aria-label="Candidates by score, highest first">
                  @for (c of b.ranked; track c.key) {
                    <li
                      class="bar-row"
                      [class.selected]="c.selected"
                      [attr.data-testid]="'ci-d-budget-' + c.key"
                    >
                      <span class="rank">{{ c.rank ?? '—' }}</span>
                      <div>
                        <div class="bar-head">
                          <strong>{{ c.title || c.key }}</strong>
                          <code>{{ c.key }}</code>
                          @if (c.selected) {
                            <rk-chip tone="accent" label="Selected" size="sm" />
                          }
                          @if (c.addresses) {
                            <rk-chip [state]="causeOf(c.addresses)" size="sm" />
                          }
                        </div>
                        <div class="track" aria-hidden="true">
                          <span class="fill" [style.width.%]="share(c, b.ranked)"></span>
                        </div>
                        <div class="figs">
                          <span
                            >score <b>{{ score(c.score) }}</b></span
                          >
                          <span
                            >worth <b>{{ score(c.worth) }}</b> = {{ score(c.decisionValue) }} ×
                            {{ score(c.changeProbability) }}</span
                          >
                          <span
                            >cost <b>{{ score(c.cost) }}</b></span
                          >
                          <span
                            >compute <b>{{ dur(c.computeSeconds) }}</b></span
                          >
                        </div>
                        @if (c.explanation) {
                          <div class="sub">{{ c.explanation }}</div>
                        }
                      </div>
                    </li>
                  }
                </ol>
              } @else {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Ranked candidates table"
                  style="margin-top: 10px"
                >
                  <table class="rk-table">
                    <caption class="sr-only">
                      Every candidate as the Director's ranking scored it
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" class="num">Rank</th>
                        <th scope="col">Candidate</th>
                        <th scope="col">Addresses</th>
                        <th scope="col" class="num">Decision value</th>
                        <th scope="col" class="num">Change probability</th>
                        <th scope="col" class="num">Worth</th>
                        <th scope="col" class="num">Compute</th>
                        <th scope="col" class="num">Cost</th>
                        <th scope="col" class="num">Score (worth ÷ cost)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (c of b.ranked; track c.key) {
                        <tr [attr.data-testid]="'ci-d-budget-row-' + c.key">
                          <td class="num"
                            >{{ c.rank ?? '—' }}{{ c.selected ? ' (selected)' : '' }}</td
                          >
                          <th scope="row" class="wrap">
                            {{ c.title || c.key }}
                            <div class="sub"
                              ><code>{{ c.key }}</code></div
                            >
                          </th>
                          <td>
                            @if (c.addresses) {
                              <rk-chip [state]="causeOf(c.addresses)" size="sm" />
                            }
                          </td>
                          <td class="num">{{ score(c.decisionValue) }}</td>
                          <td class="num">{{ score(c.changeProbability) }}</td>
                          <td class="num">{{ score(c.worth) }}</td>
                          <td class="num">{{ dur(c.computeSeconds) }}</td>
                          <td class="num">{{ score(c.cost) }}</td>
                          <td class="num">{{ score(c.score) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            }
          } @else {
            <p class="muted m0">No next-budget record.</p>
          }
        </rk-section>

        <!-- 5. Against the prior investigation -->
        @if (justification(); as j) {
          <rk-section
            title="Against the prior investigation"
            hint="A different cause is justified only when a decisive check moved."
            testId="ci-d-justification"
          >
            <p class="lead">
              @if (j.priorInvestigationId) {
                <a [routerLink]="[area, j.priorInvestigationId]" [queryParams]="asOfLink()"
                  >Investigation #{{ j.priorInvestigationId }}</a
                >
              } @else {
                <rk-chip
                  tone="hidden"
                  label="A prior investigation hidden from you or that does not exist"
                />
              }
              <rk-chip [state]="causeOf(j.priorCause)" size="sm" />
              <span class="arrow" aria-hidden="true">→</span>
              <span class="sr-only">then</span>
              <rk-chip [state]="causeOf(j.cause)" size="sm" />
              <span data-testid="ci-d-justified">
                @if (j.changed) {
                  <rk-chip
                    [tone]="j.justified ? 'ok' : 'bad'"
                    [label]="j.justified ? 'Change justified' : 'Change not justified'"
                  />
                } @else {
                  <rk-chip tone="neutral" label="Same conclusion" />
                }
              </span>
            </p>
            <p class="muted m0">{{ j.reason }}</p>
            @if (j.changedChecks.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Changed checks table"
                style="margin-top: 8px"
              >
                <table class="rk-table">
                  <caption class="sr-only"> The checks that moved </caption>
                  <thead>
                    <tr>
                      <th scope="col">Check</th>
                      <th scope="col">Before</th>
                      <th scope="col">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of j.changedChecks; track c.id) {
                      <tr>
                        <th scope="row"
                          ><code>{{ c.id }}</code></th
                        >
                        <td><rk-chip [state]="checkState(c.before)" size="sm" /></td>
                        <td><rk-chip [state]="checkState(c.after)" size="sm" /></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (j.changedInputs.length) {
              <p class="chips" style="margin: 8px 0 0">
                <span class="h4" style="margin: 0">Inputs that changed</span>
                @for (i of j.changedInputs; track i) {
                  <rk-chip kind="fact" [label]="i" size="sm" />
                }
              </p>
            }
          </rk-section>
        }

        <!-- 6. Timeline -->
        <rk-section
          [title]="'Timeline of ' + strategyText(x)"
          [count]="timeline().data?.entries?.length ?? null"
          countNoun="entries"
          hint="Every capability's records in the engine's order, each at its own time."
          testId="ci-d-timeline"
        >
          <ng-container rkToolbar>
            <a
              class="btn btn-sm"
              [routerLink]="[area, 'strategies', x.strategyId]"
              [queryParams]="asOfLink()"
              >Open the full timeline</a
            >
          </ng-container>
          @if (timeline().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" label="Loading the timeline…" />
          } @else if (timelineStatus(); as st) {
            <rk-state
              [status]="st"
              [message]="timeline().message"
              [compact]="true"
              permission="smx.read"
              (retry)="loadTimeline()"
            />
          }
          @if (timeline().data; as t) {
            <app-ci-timeline [timeline]="t" [asOf]="asOf()" />
          }
        </rk-section>

        <ng-container rkRail>
          <div class="stack" data-testid="ci-d-rail">
            <rk-section
              title="The Critic"
              [tone]="blocking() > 0 ? 'bad' : null"
              hint="A deterministic check of the recommendation."
              testId="ci-d-critic"
            >
              @if (critique(); as c) {
                <p class="lead">
                  <span data-testid="ci-d-verdict"
                    ><rk-chip [state]="criticChip(c.verdict)"
                  /></span>
                  <rk-chip kind="fact" key="v" [label]="c.version" [mono]="true" size="sm" />
                </p>
                <p class="m0">{{ c.summary }}</p>
                @if (c.objections.length) {
                  <ul class="obj">
                    @for (o of c.objections; track $index) {
                      <li [attr.data-testid]="'ci-d-objection-' + $index">
                        <rk-chip
                          [tone]="o.blocking ? 'bad' : 'neutral'"
                          [label]="o.blocking ? 'Blocking' : 'Note'"
                          size="sm"
                        />
                        <code>{{ o.check }}</code>
                        <div>{{ o.objection }}</div>
                        @if (o.evidence) {
                          <div class="sub">Evidence: {{ o.evidence }}</div>
                        }
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="muted small m0" style="margin-top: 6px">No objection.</p>
                }
              } @else {
                <p class="muted m0">No recommendation has been checked yet.</p>
              }
            </rk-section>

            @if (recommendation(); as r) {
              <rk-section
                title="The recommendation"
                hint="Agent output, never triggers an action."
                testId="ci-d-recommendation"
              >
                <dl class="dl">
                  <dt>Cause</dt>
                  <dd><rk-chip [state]="causeOf(r.cause)" size="sm" /></dd>
                  <dt>Next investigation</dt>
                  <dd>
                    @if (r.nextBudgetKey) {
                      {{ budgetTitleOf(r.nextBudgetKey) }}
                      <div class="sub"
                        ><code>{{ r.nextBudgetKey }}</code></div
                      >
                    } @else {
                      <span class="muted">none</span>
                    }
                  </dd>
                  <dt>Confidence</dt>
                  <dd>
                    @if (r.confidence) {
                      <rk-chip kind="fact" [label]="spaced(r.confidence)" size="sm" />
                    } @else {
                      <span class="muted">not sent</span>
                    }
                  </dd>
                  <dt>Cited evidence</dt>
                  <dd>
                    @for (e of r.citedEvidence; track e) {
                      <div>
                        @if (hasEvidence(e)) {
                          <button type="button" class="linklike" (click)="jump(e)">
                            <code>{{ e }}</code>
                          </button>
                        } @else {
                          <code>{{ e }}</code>
                        }
                      </div>
                    } @empty {
                      <span class="muted">none</span>
                    }
                  </dd>
                </dl>
                <div class="untrusted">
                  <span class="untrusted__label">Rationale — agent text</span>{{ r.rationale }}
                </div>
              </rk-section>
            }

            <rk-section title="Related records" [count]="related().length" countNoun="links">
              <ul class="links" data-testid="ci-d-related">
                @for (l of related(); track l.kind + l.text) {
                  <li>
                    <span class="k">{{ l.kind }}</span>
                    <a
                      [routerLink]="l.route"
                      [queryParams]="l.query ?? null"
                      [attr.data-testid]="l.testId ?? null"
                      >{{ l.text }}</a
                    >
                  </li>
                }
              </ul>
            </rk-section>

            <rk-section title="Provenance" testId="ci-d-provenance">
              <span class="h4" style="margin: 0">Input digest</span>
              <code class="digest" data-testid="ci-d-digest">{{ x.inputDigest }}</code>
              <button
                type="button"
                class="btn btn-sm"
                (click)="copyDigest(x.inputDigest)"
                data-testid="ci-d-copy-digest"
              >
                {{ copied() ? 'Copied' : 'Copy digest' }}
              </button>
              <span class="sr-only" role="status">{{ copied() ? 'Digest copied' : '' }}</span>
              <div class="prov" style="margin-top: 8px">
                <rk-chip
                  kind="fact"
                  key="investigator"
                  [label]="x.investigatorVersion"
                  [mono]="true"
                  size="sm"
                />
                @if (critique()?.version; as v) {
                  <rk-chip kind="fact" key="critic" [label]="v" [mono]="true" size="sm" />
                }
                <rk-chip kind="fact" key="as of" [label]="stamp(x.asOfUtc)" size="sm" />
                <rk-chip kind="fact" key="known" [label]="stamp(x.knownAtUtc)" size="sm" />
              </div>
              @if (inputsText(); as txt) {
                <details style="margin-top: 8px">
                  <summary class="small">Frozen inputs</summary>
                  <pre class="inputs">{{ txt }}</pre>
                </details>
              }
            </rk-section>
          </div>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class CiInvestigationPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route$ = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly route = refRoute;
  readonly label = refLabel;
  readonly known = refKnown;
  readonly spaced = spaced;
  readonly numLabel = numberLabel;
  readonly numText = numberText;
  readonly checkNum = checkNumberText;
  readonly strategyText = strategyWords;
  readonly score = scoreText;
  readonly causeOf = causeState;
  readonly criticChip = criticState;
  readonly checkState = checkOutcomeState;
  readonly claimOf = claimState;
  readonly evState = evidenceState;

  readonly id = signal('');
  readonly asOf = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyInvestigation>>(IDLE);
  readonly timeline = signal<PanelState<StrategyTimeline>>(IDLE);
  readonly stale = signal<string | null>(null);
  readonly copied = signal(false);
  readonly budgetView = signal<'bars' | 'table'>('bars');

  private readonly x = computed(() => this.state().data);
  readonly evidence = computed(() => (this.x() ? evidenceOf(this.x()!) : []));
  readonly actions = computed(() => (this.x() ? actionsOf(this.x()!) : []));
  readonly budget = computed(() => (this.x() ? nextBudgetOf(this.x()!) : null));
  readonly justification = computed(() => (this.x() ? justificationOf(this.x()!) : null));
  readonly critique = computed(() => (this.x() ? critiqueOf(this.x()!) : null));
  readonly recommendation = computed(() => (this.x() ? recommendationOf(this.x()!) : null));
  readonly checks = computed(() => (this.x() ? checksOf(this.x()!) : []));
  readonly claims = computed(() => (this.x() ? claimsOf(this.x()!) : []));
  readonly reopen = computed(() => (this.x() ? reopenOf(this.x()!) : []));
  readonly limits = computed(() => (this.x() ? dataLimitsOf(this.x()!) : []));

  readonly status = computed(() => viewStatus(this.state().status));
  readonly timelineStatus = computed(() => {
    const s = viewStatus(this.timeline().status);
    return s === 'loading' ? null : s;
  });
  readonly asOfLink = computed(() => asOfQuery(this.asOf()));
  readonly causeTitle = computed(() => causeText(this.x()?.cause));
  readonly stateChip = computed(() => stateState(this.x()?.state));
  readonly criticHeader = computed<RkState>(() => {
    const c = criticState(this.x()?.recommendationVerdict);
    return { ...c, label: `Critic: ${c.label}` };
  });
  readonly eyebrow = computed(() => {
    const x = this.x();
    return x
      ? `Cross-capability investigation #${x.id} · ${strategyWords(x)} · ${x.investigatorVersion}`
      : '';
  });
  readonly selectedTitle = computed(() => {
    const b = this.budget();
    return b?.selectedKey ? b.ranked.find((r) => r.key === b.selectedKey)?.title || null : null;
  });
  readonly blocking = computed(
    () => this.critique()?.objections.filter((o) => o.blocking).length ?? 0,
  );
  readonly evidenceCountText = computed(() => {
    const e = this.evidence();
    return e.length ? ofTotal(e.filter((r) => r.present).length, e.length) : null;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const x = this.x();
    if (!x) return [];
    const crumbs: RkCrumb[] = [
      { kind: 'Strategy', label: `#${x.strategyId}`, route: ['/strategies', x.strategyId] },
      { label: 'Dossier', route: ['/strategy-intelligence/dossier/strategies', x.strategyId] },
    ];
    if (x.priorInvestigationId)
      crumbs.push({
        kind: 'Follows',
        label: `#${x.priorInvestigationId}`,
        route: [this.area, x.priorInvestigationId],
      });
    crumbs.push({ kind: 'Investigation', label: `#${x.id}` });
    return crumbs;
  });

  readonly facts = computed<RkFact[]>(() => {
    const x = this.x();
    if (!x) return [];
    const j = this.justification();
    const r = this.recommendation();
    return [
      {
        label: 'Strategy',
        value: `#${x.strategyId}`,
        route: ['/strategies', x.strategyId],
        aside: 'strategy page',
      },
      {
        label: 'Situation → response',
        value: `${spaced(x.situation || 'not sent')} → ${spaced(x.response || 'not sent')}`,
        hint: "SX-4's retirement situation and its mandatory response; the cause is derived from them.",
      },
      {
        label: 'Prior',
        value: x.priorInvestigationId ? `#${x.priorInvestigationId}` : null,
        route: x.priorInvestigationId ? [this.area, x.priorInvestigationId] : undefined,
        aside: j ? `${causeState(j.priorCause).label} → ${causeState(j.cause).label}` : undefined,
        empty: 'none recorded',
      },
      {
        label: 'Question',
        value: x.question ? `“${x.question}”` : null,
        aside: `asked by ${x.askedBy || 'not sent'} (${spaced(x.askedByKind || 'unknown')}) · the question never decides the cause`,
        wide: true,
        testId: 'ci-d-question',
      },
      {
        label: 'Next budget',
        value: this.selectedTitle() ?? x.nextBudgetKey,
        aside: x.nextBudgetKey ?? undefined,
        empty: 'nothing deserves the budget now',
      },
      {
        label: 'Recommendation confidence',
        value: r?.confidence ? spaced(r.confidence) : null,
        empty: 'no recommendation',
      },
      { label: 'As of (UTC)', value: utcStamp(x.asOfUtc) },
      { label: 'Known (UTC)', value: utcStamp(x.knownAtUtc) },
      {
        label: 'Inputs digest',
        value: shortSha(x.inputDigest),
        mono: true,
        hint: x.inputDigest,
        aside: x.investigatorVersion,
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const x = this.x();
    if (!x) return [];
    const e = this.evidence();
    const a = this.actions();
    const b = this.budget();
    const c = this.critique();
    const t = this.timeline().data;
    const present = e.filter((r) => r.present).length;
    return [
      {
        label: 'Evidence',
        value: e.length ? ofTotal(present, e.length) : null,
        unit: e.length ? 'present' : undefined,
        caption: e.length
          ? x.evidenceComplete
            ? 'complete'
            : 'incomplete — no action'
          : 'none recorded',
        tone: x.evidenceComplete ? undefined : 'warn',
        testId: 'ci-d-kpi-evidence',
      },
      {
        label: 'Actions',
        value: a.length,
        caption: a.length ? actionTally(a) : 'none for this cause',
        testId: 'ci-d-kpi-actions',
      },
      {
        label: 'Effects written',
        value: x.effects ? x.effects.length : null,
        caption: x.effects ? 'visible to you' : 'not sent',
        testId: 'ci-d-kpi-effects',
      },
      {
        label: 'Budget candidates',
        value: b ? b.ranked.length : null,
        caption: b ? (b.selectedKey ? '1 selected' : 'none selected') : 'no record',
        testId: 'ci-d-kpi-budget',
      },
      {
        label: 'Critic objections',
        value: c ? this.blocking() : null,
        unit: c ? 'blocking' : undefined,
        caption: c ? `of ${c.objections.length} objections` : 'not checked yet',
        tone: this.blocking() > 0 ? 'bad' : undefined,
        testId: 'ci-d-kpi-objections',
      },
      {
        label: 'Timeline',
        value: t ? t.entries.length : null,
        unit: t ? 'entries' : undefined,
        caption: t
          ? t.withheld.length
            ? `+ ${t.withheld.length} hidden from you`
            : 'nothing hidden from you'
          : this.timeline().status === 'loading'
            ? 'loading'
            : 'not read',
        tone: t && t.withheld.length ? 'hidden' : undefined,
        testId: 'ci-d-kpi-timeline',
      },
    ];
  });

  readonly source = computed(() => {
    const x = this.x();
    const v = this.critique()?.version;
    return x ? `${x.investigatorVersion}${v ? ' · critic ' + v : ''}` : null;
  });

  /** Related records: SMX areas get `?strategyId` (and `?asOf` where they read it); RI from the stitched timeline. */
  readonly related = computed<RelatedLink[]>(() => {
    const x = this.x();
    if (!x) return [];
    const sid = x.strategyId;
    const name = strategyWords(x);
    const asOf = this.asOf();
    const withAsOf = (q: Record<string, string | number>) => (asOf ? { ...q, asOf } : q);
    const links: RelatedLink[] = [
      {
        kind: 'Strategy',
        text: name.charAt(0).toUpperCase() + name.slice(1),
        route: ['/strategies', sid],
        testId: 'ci-d-strategy',
      },
      ...(x.researchInvestigationId
        ? [
            {
              kind: 'Asked from',
              text: `RI investigation #${x.researchInvestigationId}`,
              route: ['/research-studio/intelligence/investigations', x.researchInvestigationId],
              testId: 'ci-d-asked-from',
            } as RelatedLink,
          ]
        : []),
      {
        kind: 'SX-4 dossier',
        text: `Dossier of ${name}`,
        route: ['/strategy-intelligence/dossier/strategies', sid],
        query: asOf ? { asOf } : null,
        testId: 'ci-d-dossier',
      },
      {
        kind: 'SX-4 retirement review',
        text: x.situation ? `${spaced(x.situation)} reviews` : 'Retirement reviews',
        route: ['/strategy-intelligence/dossier/retirements'],
        query: withAsOf(
          x.situation ? { strategyId: sid, situation: x.situation } : { strategyId: sid },
        ),
        testId: 'ci-d-retirements',
      },
      {
        kind: 'SX-4 admissions',
        text: `Admissions of ${name}`,
        route: ['/strategy-intelligence/dossier/admissions'],
        query: withAsOf({ strategyId: sid }),
      },
      {
        kind: 'SX-6 investigations',
        text: `Other investigations of ${name}`,
        route: [this.area],
        query: withAsOf({ strategyId: sid }),
        testId: 'ci-d-others',
      },
      {
        kind: 'Stitched timeline',
        text: `Timeline of ${name}`,
        route: [this.area, 'strategies', sid],
        query: asOf ? { asOf } : null,
      },
      {
        kind: 'SX-5 decomposition',
        text: 'Execution cost decomposition',
        route: ['/strategy-intelligence/execution/strategy'],
        query: withAsOf({ strategyId: sid }),
      },
      {
        kind: 'SX-5 divergences',
        text: `Divergences of ${name}`,
        route: ['/strategy-intelligence/execution/divergences'],
        query: withAsOf({ strategyId: sid }),
      },
      {
        kind: 'SX-5 chains',
        text: `Order chains of ${name}`,
        route: ['/strategy-intelligence/execution/chains'],
        query: withAsOf({ strategyId: sid }),
      },
    ];
    for (const r of this.timeline().data?.researchInvestigations ?? [])
      links.push({
        kind: 'RI investigation',
        text: `RI investigation #${r}`,
        route: ['/research-studio/intelligence/investigations', r],
      });
    for (const ref of this.namedRefs())
      if (ref.startsWith('comparison:')) {
        const link = refRoute(ref);
        if (link) links.push({ kind: 'PI comparison', text: refLabel(ref), route: link });
      }
    if (this.canManage)
      links.push({
        kind: 'Ask',
        text: 'Ask again about this strategy',
        route: [this.area, 'ask'],
        query: { strategyId: sid },
      });
    return links;
  });

  /** Every ref the record and its timeline name (for the PI comparisons in the rail). */
  private readonly namedRefs = computed(() => {
    const set = new Set<string>();
    for (const e of this.evidence()) e.refs.forEach((r) => set.add(r));
    for (const a of this.actions()) [a.effectRef, a.target].forEach((r) => r && set.add(r));
    for (const f of this.x()?.effects ?? []) if (f.targetRef) set.add(f.targetRef);
    for (const e of this.timeline().data?.entries ?? []) set.add(e.ref);
    return [...set];
  });

  readonly inputsText = computed(() => {
    const i = this.x()?.inputs;
    if (i === null || i === undefined) return null;
    try {
      return JSON.stringify(i, null, 2);
    } catch {
      return null;
    }
  });

  ngOnInit(): void {
    const snap = this.route$.snapshot;
    this.id.set(snap.paramMap.get('id') ?? '');
    this.asOf.set(asOfParam(snap.queryParamMap.get('asOf')));
    // "Back to now" or a link with another `?asOf` keeps this instance (only the query changed): re-read on change.
    const q$ = this.route$.queryParamMap ?? of(snap.queryParamMap ?? convertToParamMap({}));
    let first = true;
    const sub = q$.subscribe((q) => {
      const a = asOfParam(q.get('asOf'));
      if (first) {
        first = false;
        this.load();
        return;
      }
      if (a !== this.asOf()) {
        this.asOf.set(a);
        this.load();
      }
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const live = this.activity
        .changes('investigation')
        .subscribe(() => !this.loading() && !this.asOf() && this.load(true));
      this.destroyRef.onDestroy(() => live.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  dur(s: number | null): string {
    return s === null ? 'not sent' : duration(s);
  }

  refQ(ref: string): Record<string, string> | null {
    return refQuery(ref, this.asOf());
  }

  /** The labels of the numbers the engine sent no unit for (null when every number has one). */
  unitless(ns: readonly { name: string; unit: string | null }[]): string | null {
    const missing = ns.filter((n) => !n.unit).map((n) => numberLabel(n.name).toLowerCase());
    return missing.length ? missing.join(', ') : null;
  }

  /** A candidate's share of the highest score (bar length); no positive score → no bar. */
  share(c: BudgetRow, all: readonly BudgetRow[]): number {
    const max = Math.max(0, ...all.map((r) => r.score ?? 0));
    if (!max || c.score === null || c.score <= 0) return 0;
    return Math.max(2, (c.score / max) * 100);
  }

  budgetTitleOf(key: string): string {
    return this.budget()?.ranked.find((r) => r.key === key)?.title || key;
  }

  /** "Action 1" — the action whose key wrote this effect (joined by `effectKey`). */
  actionOfEffect(key: string): string {
    const i = this.actions().findIndex((a) => a.effectKey === key);
    return i < 0 ? 'not in the action list' : `Action ${i + 1}`;
  }

  hasEvidence(id: string): boolean {
    return this.evidence().some((e) => e.id === id);
  }

  /** In-page jump to a cited piece of evidence (focus follows, for keyboard and screen-reader users). */
  jump(id: string): void {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('ci-ev-' + id);
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus?.();
  }

  copyDigest(digest: string): void {
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clip?.writeText) return;
    void clip.writeText(digest).then(
      () => {
        this.copied.set(true);
        setTimeout(() => this.copied.set(false), 2000);
      },
      () => undefined,
    );
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such investigation id.' });
      return;
    }
    const keep = quiet && this.state().status === 'ready';
    if (!keep) this.state.set(LOADING);
    this.loading.set(true);
    this.api.investigation(id, this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = readState(r, 'The investigation could not be read.', 'investigation');
        if (keep && s.status !== 'ready') {
          this.stale.set(s.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.state.set(s);
        if (s.data) this.loadTimeline(quiet);
      },
      error: (e) => {
        this.loading.set(false);
        const s = readFailure<StrategyInvestigation>(
          e,
          'The investigation could not be read.',
          'investigation',
        );
        if (keep) {
          this.stale.set(s.message ?? 'The investigation could not be read.');
          return;
        }
        this.state.set(s);
      },
    });
  }

  loadTimeline(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) return;
    const keep = quiet && this.timeline().status === 'ready';
    if (!keep) this.timeline.set(LOADING);
    this.api.investigationTimeline(id, this.asOf()).subscribe({
      next: (r) => {
        const s = readState(r, 'The timeline could not be read.', 'timeline', () => false);
        if (keep && s.status !== 'ready') return;
        this.timeline.set(s);
      },
      error: (e) => {
        if (keep) return;
        this.timeline.set(
          readFailure<StrategyTimeline>(e, 'The timeline could not be read.', 'timeline'),
        );
      },
    });
  }
}
