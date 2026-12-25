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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  count,
  duration,
  num,
  shortSha,
  signed as rkSigned,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  NOT_RECORDED,
  alternativeBinding,
  digestShort,
  eventText,
  isStressTerminal,
  ledgerTone,
  ofText,
  parseStressProvenance,
  parseStressReport,
  provenanceFor,
  queuedScenarios,
  reExecutionNote,
  SCENARIO_MODE_TONE,
  SIMULATION_MODE_TONE,
  capacityBound,
  scenarioBinding,
  scenarioModeLabel,
  scenarioSimulation,
  simulationModeText,
  stressFillsText,
  stressMatrix,
  stressStatusState,
  stressStatusTone,
  stressSummary,
  verdictTone,
  type StressMatrixCell,
} from '../../model/pi-author';
import { parseJson } from '../../model/pi-compare';
import { piAccountRoute, piRoute, tradingRoute } from '../../model/pi-routes';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { money, pct, positiveId, signedMoney, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';
import type {
  PortfolioStressRunDto,
  StressAlternativeResultPayload,
  StressReportPayload,
  StressScenarioResultPayload,
} from '../../types/pi-author.types';

export const STRESS_POLL_MS = 10_000;

/**
 * One stress run (FR-P16), read from the engine's own records (engine feat/ri 5727b9b3d, "Stress runs and capacity
 * detail"): its status and — when refused — the engine's reason VERBATIM (a start digest that no longer reproduces, a
 * freshness refusal with its policy mode, a comparison without a Keep); the instruments of its stream; EVERY freshness
 * verdict with its buckets; the exposure-ledger entries actually charged with their ledger state; the frozen start it
 * ran from; and per scenario every alternative's baseline and stressed result with its statistic provenance, the
 * engine's binding constraint (typed key, counts with denominators, first event, its own `why`), rank flips against Keep,
 * and the engine's notes — including that re-executed members are stressed on their stored stream. Nothing is derived
 * here: a record an older run does not carry reads "not recorded for this run". A queued / running run refreshes itself.
 */
@Component({
  selector: 'app-pi-stress-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scenario {
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
        background: var(--rk-surface);
        margin: 0;
      }
      .scenario > summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        padding: 8px 12px;
        cursor: pointer;
        font-size: 13px;
      }
      .scenario > summary h3 {
        display: inline;
        margin: 0;
        font-size: 13.5px;
        font-weight: 650;
      }
      .scenario[open] > summary {
        border-bottom: 1px solid var(--rk-hairline);
      }
      .scenario__body {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px 12px;
        min-width: 0;
      }
      .sum-aside {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .prov dt {
        font-weight: 600;
      }
      .reexec,
      .binding {
        border-left: 3px solid var(--rk-tone-warn, var(--warning));
        padding: 6px 10px;
        margin: 0;
      }
      .binding {
        border-left-color: var(--accent, #2563eb);
      }
      .binding p {
        margin: 2px 0;
      }
      .matrix th[scope='row'] {
        white-space: nowrap;
      }
      .cell-btn {
        display: inline-flex;
        gap: 6px;
        align-items: baseline;
        border: 0;
        background: none;
        padding: 0;
        font: inherit;
        color: inherit;
        cursor: pointer;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .cell-btn:hover .v {
        text-decoration: underline;
      }
      .glyph-yes {
        color: var(--rk-tone-ok, var(--profit));
        font-weight: 700;
      }
      .glyph-no {
        color: var(--rk-tone-bad, var(--loss));
        font-weight: 700;
      }
      .glyph-unk {
        color: var(--text-secondary);
      }
      .stream {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
        margin: 0;
        font-size: 12.5px;
      }
      .audit-p {
        margin: 0 0 6px;
        font-size: 12.5px;
      }
      .rail-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .rail-k {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .alt-sub {
        display: block;
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div data-testid="pi-sr-invalid">
        <rk-state
          status="notFound"
          title="Hidden from you or does not exist"
          [message]="'“' + raw + '” is not a stress run id.'"
        >
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/stress-runs"
            >Stress laboratory</a
          >
        </rk-state>
      </div>
    } @else {
      <rk-page-shell
        [title]="'Stress run #' + id"
        [eyebrow]="eyebrow()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Does anything beat Keep under stress?"
        [asOf]="readAt()"
        [source]="'engine stress record' + (currency() ? ' · amounts in ' + currency() : '')"
        [rail]="!!run()"
        railLabel="Related records and provenance"
        lede="Every scenario replays every alternative from the comparison's frozen start. Read only: a stress run is research and changes nothing on the account."
      >
        <ng-container rkStatus>
          @if (run(); as r) {
            <rk-chip [state]="statusState(r.status)" data-testid="pi-sr-status" />
          }
        </ng-container>
        <ng-container rkActions>
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/stress-runs"
            >Stress laboratory</a
          >
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>

        <ng-container rkNotice>
          @if (run(); as r) {
            @if (r.failureReason) {
              <p class="notice notice--bad small" role="alert" data-testid="pi-sr-refusal">
                <span
                  ><strong>{{
                    r.status === 'Refused' ? 'Refused by the engine:' : 'Failed:'
                  }}</strong>
                  {{ r.failureReason }}</span
                >
              </p>
            }
            @if (!terminal()) {
              <p class="notice notice--info small" role="status" data-testid="pi-sr-running">
                <span
                  >The run is {{ r.status.toLowerCase() }} on the research role; this page updates
                  when it ends.</span
                >
              </p>
            }
          }
        </ng-container>

        <app-pi-state [state]="panel()" shape="kpis" (retry)="load()">
          <a routerLink="/portfolio-intelligence/stress-runs">Back to the stress laboratory</a>
        </app-pi-state>

        @if (run(); as r) {
          <div class="pi-stack">
            <p class="stream" data-testid="pi-sr-instruments">
              <strong>Stream:</strong>
              @if (r.instruments; as ins) {
                @for (i of ins; track i.symbol + i.timeframe) {
                  <span class="pill"
                    >{{ i.symbol }} {{ i.timeframe }} · {{ i.outcomeFamily }} ·
                    {{ i.opportunities }} opportunity(ies)</span
                  >
                } @empty {
                  none
                }
              } @else {
                <span class="muted">{{ notRecorded }}</span>
              }
            </p>

            @if (report(); as rep) {
              <rk-section
                title="Does anything beat Keep?"
                [count]="matrix().length"
                countNoun="scenarios"
                [hint]="answerHint()"
                [flush]="matrix().length > 0"
                testId="pi-sr-answer"
              >
                @if (matrix().length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Scenario by alternative results table"
                  >
                    <table class="rk-table matrix" data-testid="pi-sr-matrix">
                      <caption class="sr-only">
                        Stressed net versus Keep per scenario and alternative{{
                          currency() ? ', ' + currency() : ''
                        }}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Scenario</th>
                          @for (a of matrixColumns(); track a.ordinal) {
                            <th scope="col" class="num"
                              >{{ a.label }}{{ currency() ? ' (' + currency() + ')' : '' }}</th
                            >
                          }
                          <th scope="col">Answer</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (row of matrix(); track row.kind; let ri = $index) {
                          <tr [attr.data-testid]="'pi-sr-matrix-' + row.kind">
                            <th scope="row">{{ scenarioName(row.kind) }}</th>
                            @for (col of matrixColumns(); track col.ordinal) {
                              @let c = cellOf(row.cells, col.ordinal);
                              <td class="num">
                                @if (c) {
                                  <button
                                    type="button"
                                    class="cell-btn"
                                    (click)="openScenario(row.kind)"
                                    [attr.aria-label]="cellLabel(row.kind, c)"
                                  >
                                    <span
                                      aria-hidden="true"
                                      [class]="
                                        c.beatsKeepStressed === true
                                          ? 'glyph-yes'
                                          : c.beatsKeepStressed === false
                                            ? 'glyph-no'
                                            : 'glyph-unk'
                                      "
                                      >{{
                                        c.beatsKeepStressed === true
                                          ? '✓'
                                          : c.beatsKeepStressed === false
                                            ? '✗'
                                            : '?'
                                      }}</span
                                    >
                                    <span
                                      class="v"
                                      [class.pos]="(c.versusKeep ?? 0) > 0"
                                      [class.neg]="(c.versusKeep ?? 0) < 0"
                                      >{{
                                        c.versusKeep === null ? 'not recorded' : sgn(c.versusKeep)
                                      }}</span
                                    >
                                  </button>
                                } @else {
                                  <span class="muted">—</span>
                                }
                              </td>
                            }
                            <td>
                              @if (row.anyBeatsKeep === null) {
                                <rk-chip tone="neutral" label="Not recorded" size="sm" />
                              } @else if (row.anyBeatsKeep) {
                                <rk-chip
                                  tone="ok"
                                  label="An alternative still beats Keep"
                                  size="sm"
                                />
                              } @else {
                                <rk-chip tone="info" label="Keep holds" size="sm" />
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
                    title="No scenario result was recorded for this run."
                  />
                }
              </rk-section>

              @if (reExec(); as note) {
                <p class="reexec small" role="note" data-testid="pi-sr-reexec">
                  <strong>Re-executed members are stressed on their stored stream.</strong>
                  {{ note }}
                </p>
              }

              <rk-section
                title="Scenarios"
                [count]="(rep.scenarios ?? []).length"
                countNoun="scenarios"
                hint="One per stress, collapsed: open one for its simulation mode, the binding constraint with its counts, and every alternative's baseline and stressed result."
              >
                <div class="pi-stack">
                  @for (s of rep.scenarios ?? []; track $index; let si = $index) {
                    @let sb = binding(si, s);
                    @let sim = simOf(rep, s, si);
                    <details
                      class="scenario"
                      [attr.id]="'pi-sr-scen-' + s.kind"
                      [open]="opened() === s.kind"
                      (toggle)="onToggle(s.kind, $event)"
                      [attr.data-testid]="'pi-sr-scenario-' + s.kind"
                    >
                      <summary>
                        <h3 [id]="'pi-sr-s-' + si">{{ s.scenario }}</h3>
                        @if (sim) {
                          <rk-chip
                            [tone]="kitModeTone(modeLabel(sim))"
                            [label]="modeLabel(sim)"
                            size="sm"
                          />
                        }
                        @if (sb?.binds) {
                          <span class="sum-aside"
                            >binds: <code>{{ sb!.constraintKey ?? sb!.constraint }}</code></span
                          >
                        }
                        <span class="sum-aside">{{ beatsText(s.kind) }}</span>
                        @if (s.rankFlips?.length) {
                          <rk-chip
                            tone="warn"
                            [label]="countOf(s.rankFlips!.length, 'rank flip')"
                            size="sm"
                          />
                        }
                      </summary>
                      <div class="scenario__body">
                        @if (sim) {
                          <p class="small" [attr.data-testid]="'pi-sr-scenario-sim-' + s.kind">
                            <span
                              class="pill"
                              [class]="'pill tone-' + modeTone[modeLabel(sim)]"
                              [attr.data-testid]="'pi-sr-scenario-mode-' + s.kind"
                              >{{ modeLabel(sim) }}</span
                            >
                            {{ sim.reason ? sim.reason : simText(sim.mode) }}
                            @if (sim.engineChanges?.length) {
                              <span class="muted">
                                · on the engine: {{ sim.engineChanges!.join('; ') }}</span
                              >
                            }
                          </p>
                        } @else {
                          <p
                            class="small muted"
                            [attr.data-testid]="'pi-sr-scenario-sim-' + s.kind"
                          >
                            Simulation mode not recorded for this scenario.
                          </p>
                        }
                        <ul class="small">
                          @for (n of s.notes ?? []; track $index) {
                            <li>{{ n }}</li>
                          }
                          <li>
                            @if (
                              s.affectedOpportunities === undefined ||
                              s.affectedOpportunities === null
                            ) {
                              Opportunities affected: not recorded{{
                                (s.dropped?.length ?? 0) > 0
                                  ? '; ' + s.dropped!.length + ' dropped'
                                  : ''
                              }}.
                            } @else {
                              {{ s.affectedOpportunities }} opportunity(ies) affected{{
                                (s.dropped?.length ?? 0) > 0
                                  ? '; ' + s.dropped!.length + ' dropped'
                                  : ''
                              }}.
                            }
                          </li>
                        </ul>
                        @if ((s.dropped?.length ?? 0) > 0) {
                          <details class="small">
                            <summary>Dropped opportunities ({{ s.dropped!.length }})</summary>
                            <p>
                              <code>{{ s.dropped!.join(', ') }}</code>
                            </p>
                          </details>
                        }

                        <div class="binding small" [attr.data-testid]="'pi-sr-sbinding-' + s.kind">
                          @if (sb) {
                            <p>
                              <strong>Binding constraint:</strong>
                              @if (sb.binds) {
                                <code>{{ sb.constraintKey ?? sb.constraint }}</code> ({{
                                  sb.family
                                }})
                                @if (bound(sb.constraintKey); as cb) {
                                  <span
                                    class="pill tone-info"
                                    [attr.data-testid]="'pi-sr-scenario-capacity-' + s.kind"
                                    >capacity bound: {{ cb }}</span
                                  >
                                }
                                —
                                {{ of(sb.refusals, sb.offered, sb.share) }} offered entries refused
                                ({{ sb.unstressedRefusals }}
                                without the stress)
                              } @else {
                                none — nothing was refused
                              }
                            </p>
                            <p>{{ sb.why }}</p>
                            @if (event(sb.firstEvent); as fe) {
                              <p>
                                First event{{
                                  sb.firstEventAlternative
                                    ? ' (alternative ' + sb.firstEventAlternative + ')'
                                    : ''
                                }}: {{ utc(sb.firstEvent!.atUtc) }} · {{ fe }}
                              </p>
                            }
                            @if (sb.tieBreak) {
                              <p class="muted">Tie broken by {{ sb.tieBreak }}.</p>
                            }
                            @if (sb.counts.length) {
                              <div
                                class="rk-table-wrap"
                                tabindex="0"
                                role="region"
                                [attr.aria-label]="s.scenario + ' refusal counts table'"
                              >
                                <table
                                  class="rk-table"
                                  [attr.data-testid]="'pi-sr-counts-' + s.kind"
                                >
                                  <caption class="sr-only">
                                    Refusals by constraint, stressed and unstressed, with their
                                    denominators
                                  </caption>
                                  <thead>
                                    <tr>
                                      <th scope="col">Constraint</th>
                                      <th scope="col" class="num">Stressed</th>
                                      <th scope="col" class="num">Unstressed</th>
                                      <th scope="col" class="num">Change (entries)</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    @for (c of sb.counts; track c.constraintKey) {
                                      <tr>
                                        <td>
                                          <code>{{ c.constraintKey }}</code>
                                          <span class="muted">{{ c.family }}</span>
                                        </td>
                                        <td class="num">{{
                                          of(c.stressed, c.offered, c.share)
                                        }}</td>
                                        <td class="num">{{
                                          of(c.unstressed, c.unstressedOffered, c.unstressedShare)
                                        }}</td>
                                        <td class="num"
                                          >{{ c.change > 0 ? '+' : '' }}{{ c.change }}</td
                                        >
                                      </tr>
                                    }
                                  </tbody>
                                </table>
                              </div>
                            }
                            <p class="muted">{{ sb.ruleVersion }}: {{ sb.rule }}</p>
                          } @else {
                            <p class="muted">Binding constraint: {{ notRecorded }}.</p>
                          }
                        </div>

                        @if (s.rankFlips?.length) {
                          <p class="notice notice--warn small" data-testid="pi-sr-flips">
                            <span>Rank flips against Keep: {{ s.rankFlips!.join('; ') }}</span>
                          </p>
                        } @else {
                          <p class="small muted">No rank flip against Keep.</p>
                        }
                        <div
                          class="rk-table-wrap"
                          tabindex="0"
                          role="region"
                          [attr.aria-label]="s.scenario + ' results table'"
                        >
                          <table class="rk-table">
                            <caption class="sr-only">
                              {{ s.scenario }}: every alternative, baseline and stressed{{
                                currency() ? ', amounts in ' + currency() : ''
                              }}
                            </caption>
                            <thead>
                              <tr>
                                <th scope="col">Alternative</th>
                                <th scope="col" class="num"
                                  >Net{{ ccySuffix() }} base → stressed</th
                                >
                                <th scope="col" class="num">Change{{ ccySuffix() }}</th>
                                <th scope="col" class="num">Max drawdown (%)</th>
                                <th scope="col" class="num">Taken / refused</th>
                                <th scope="col">Fills · simulator</th>
                                <th scope="col">Binding constraint</th>
                                <th scope="col">vs Keep, stressed{{ ccySuffix() }}</th>
                              </tr>
                            </thead>
                            <tbody>
                              @for (a of s.alternatives ?? []; track a.ordinal) {
                                @let ab = altBinding(sb, a.ordinal);
                                <tr [attr.data-testid]="'pi-sr-alt-' + s.kind + '-' + a.ordinal">
                                  <th scope="row">
                                    {{ a.label }} <span class="small muted">{{ a.role }}</span>
                                    <span class="alt-sub">
                                      {{ a.compliance ?? 'compliance not recorded' }}
                                      @if ((a.informationViolations ?? 0) > 0) {
                                        · {{ a.informationViolations }} information violation(s)
                                      }
                                      @if ((a.unknownOutcomes ?? 0) > 0) {
                                        · {{ a.unknownOutcomes }} unknown outcome(s)
                                      }
                                    </span>
                                    <details
                                      class="small prov"
                                      [attr.data-testid]="'pi-sr-prov-' + s.kind + '-' + a.ordinal"
                                    >
                                      <summary>Provenance</summary>
                                      @if (prov(s, a); as p) {
                                        <dl>
                                          <dt>Statistic</dt>
                                          <dd>{{ p.name }}</dd>
                                          <dt>Population</dt>
                                          <dd>{{ p.population }} ({{ p.populationKind }})</dd>
                                          <dt>Denominator</dt>
                                          <dd>{{ p.denominator }}</dd>
                                          <dt>Units</dt>
                                          <dd>{{ p.units }} · {{ p.currency }}</dd>
                                          <dt>Clock</dt>
                                          <dd>{{ p.clock }}</dd>
                                          <dt>Missing data</dt>
                                          <dd>{{ p.missingTreatment }}</dd>
                                          <dt>Window (UTC)</dt>
                                          <dd
                                            >{{ utc(p.windowFromUtc) }} →
                                            {{ utc(p.windowToUtc) }}</dd
                                          >
                                        </dl>
                                        <p class="muted"
                                          >Applies to every number in this row (net, change,
                                          drawdown).</p
                                        >
                                      } @else {
                                        <p class="muted"
                                          >The engine sent no provenance for this row: its numbers
                                          are unattributed.</p
                                        >
                                      }
                                    </details>
                                  </th>
                                  <td class="num"
                                    >{{ money(a.baselineNet, currency()) }} →
                                    {{ money(a.stressedNet, currency()) }}</td
                                  >
                                  <td class="num">{{ signed(a.netChange, currency()) }}</td>
                                  <td class="num"
                                    >{{ pct(a.baselineDrawdownPct) }} →
                                    {{ pct(a.stressedDrawdownPct) }}</td
                                  >
                                  <td class="num">{{ a.taken ?? '—' }} / {{ a.refused ?? '—' }}</td>
                                  <td
                                    class="small"
                                    [attr.data-testid]="'pi-sr-fills-' + s.kind + '-' + a.ordinal"
                                  >
                                    {{ fillsText(a) ?? 'not labelled'
                                    }}{{ a.simulator ? ' · ' + a.simulator : '' }}
                                  </td>
                                  <td
                                    [attr.data-testid]="'pi-sr-binding-' + s.kind + '-' + a.ordinal"
                                  >
                                    @if (ab) {
                                      @if (ab.binds) {
                                        <code>{{ ab.constraintKey ?? ab.constraint }}</code>
                                        @if (bound(ab.constraintKey); as cb) {
                                          <span
                                            class="pill tone-info"
                                            [attr.data-testid]="
                                              'pi-sr-capacity-' + s.kind + '-' + a.ordinal
                                            "
                                            >capacity bound: {{ cb }}</span
                                          >
                                        }
                                        @if (ab.introducedByStress) {
                                          <span class="pill tone-warn"
                                            >introduced by the stress</span
                                          >
                                        }
                                        <div class="small">
                                          {{ of(ab.refusals, ab.offered, ab.share) }} refused ({{
                                            ab.unstressedRefusals
                                          }}
                                          of {{ ab.unstressedOffered }} without the stress)
                                        </div>
                                      } @else {
                                        <span class="small muted">none — nothing refused</span>
                                      }
                                      <div class="small">{{ ab.why }}</div>
                                      @if (event(ab.firstEvent); as fe) {
                                        <div class="small muted"
                                          >First: {{ utc(ab.firstEvent!.atUtc) }} · {{ fe }}</div
                                        >
                                      }
                                      @if (ab.runnerUp) {
                                        <div class="small muted">
                                          Runner-up: {{ ab.runnerUp
                                          }}{{
                                            ab.tieBreak
                                              ? ' (tie broken by ' + ab.tieBreak + ')'
                                              : ''
                                          }}
                                        </div>
                                      }
                                    } @else {
                                      <span class="small muted">{{ notRecorded }}</span>
                                    }
                                  </td>
                                  <td>
                                    @if (a.versusKeep !== undefined && a.versusKeep !== null) {
                                      {{ signed(a.versusKeep, currency()) }}
                                      <div class="small muted">
                                        unstressed
                                        {{ a.beatsKeepUnstressed ? 'beats' : 'does not beat' }}
                                        Keep; stressed
                                        {{ a.beatsKeepStressed ? 'beats' : 'does not beat' }} it
                                      </div>
                                    } @else {
                                      <span class="small muted">the reference</span>
                                    }
                                  </td>
                                </tr>
                              }
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </details>
                  }
                </div>
              </rk-section>
            } @else if (r.status === 'Completed') {
              <p class="notice notice--bad small" role="alert" data-testid="pi-sr-unreadable">
                The run completed but its result cannot be read by this console: unavailable (never
                guessed).
              </p>
            }

            <div class="pi-pair">
              <rk-section
                title="Freshness gate"
                hint="Every research look the run took at the stream, with its buckets: a refused look stops the run."
                testId="pi-sr-freshness"
                [level]="3"
              >
                @if (r.freshness; as f) {
                  <p class="audit-p">
                    <span class="pill" [class]="'pill tone-' + (f.allowed ? 'ok' : 'bad')">{{
                      f.allowed ? 'allowed' : 'refused'
                    }}</span>
                    <span class="pill" [class]="'pill tone-' + vtone(f.verdict)"
                      >worst verdict: {{ f.verdict ?? '—' }}</span
                    >
                  </p>
                  <p class="audit-p">
                    policy mode <strong>{{ f.policyMode }}</strong>{{
                      f.enforced ? ' (enforced)' : ' (report only)'
                    }}
                    · purpose {{ f.purpose }} · {{ f.plannedTrials }} planned trial(s) · judged
                    {{ utc(f.judgedAtUtc) }} ·
                    {{ f.version }}
                    @if (f.refusedBy) {
                      · refused by <strong data-testid="pi-sr-refused-by">{{ f.refusedBy }}</strong>
                    }
                  </p>
                  @for (l of f.looks; track $index) {
                    <details
                      class="small"
                      [attr.data-testid]="'pi-sr-look-' + l.symbol + '-' + l.timeframe"
                      [open]="!l.allowed"
                    >
                      <summary>
                        {{ l.symbol }} {{ l.timeframe }} ({{ l.outcomeFamily }}) —
                        {{ l.allowed ? 'allowed' : 'refused' }}, verdict {{ l.verdict ?? '—' }},
                        {{ l.policyMode
                        }}{{ l.wouldRefuse && l.allowed ? ', would refuse under Enforce' : '' }}
                      </summary>
                      <p>
                        {{ utc(l.fromUtc) }} → {{ utc(l.toUtc) }} · purpose {{ l.purpose }} ·
                        {{ l.plannedTrials }} planned trial(s) ·
                        {{ l.inheritedTrialCount }} inherited · {{ l.newlyTouchedBuckets }} newly
                        touched bucket(s)
                        @if (l.refusalCode) {
                          · <code>{{ l.refusalCode }}</code>
                        }
                        @if (l.reason) {
                          — {{ l.reason }}
                        }
                      </p>
                      <div
                        class="rk-table-wrap"
                        tabindex="0"
                        role="region"
                        [attr.aria-label]="'Buckets of ' + l.symbol + ' ' + l.timeframe + ' table'"
                      >
                        <table class="rk-table">
                          <caption class="sr-only"
                            >Freshness buckets of {{ l.symbol }} {{ l.timeframe }}</caption
                          >
                          <thead>
                            <tr>
                              <th scope="col">Period start (UTC)</th>
                              <th scope="col">Outcome family</th>
                              <th scope="col">State</th>
                              <th scope="col" class="num">Trials</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (b of l.buckets; track $index) {
                              <tr>
                                <td>{{ utc(b.periodStartUtc) }}</td>
                                <td>{{ b.outcomeFamily }}</td>
                                <td>
                                  <span class="pill" [class]="'pill tone-' + vtone(b.state)">{{
                                    b.state
                                  }}</span>
                                </td>
                                <td class="num">{{ b.trialCount }}</td>
                              </tr>
                            } @empty {
                              <tr>
                                <td colspan="4" class="muted">No bucket recorded.</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    </details>
                  }
                  @if (f.reused.length) {
                    <p class="small muted">Reused: {{ f.reused.join(', ') }}</p>
                  }
                } @else {
                  <p class="small muted" data-testid="pi-sr-freshness-none">
                    {{
                      terminal()
                        ? 'Freshness verdicts: ' + notRecorded + '.'
                        : 'Judged when the worker runs it.'
                    }}
                  </p>
                }
              </rk-section>

              <rk-section
                title="Exposure ledger charge"
                hint="The research trials this run charged, entry by entry, with each entry's ledger state."
                testId="pi-sr-exposure"
                [level]="3"
              >
                @if (r.exposure; as x) {
                  <p class="audit-p">
                    {{ x.trialCount }} trial(s) — {{ x.trialRule }} ({{ x.scenarios }} scenario(s) ×
                    {{ x.alternatives }} alternative(s)) · {{ x.producerKind }} ·
                    {{ x.staged ? x.stagedCount + ' staged' : 'not staged' }} ·
                    {{ x.version }}
                    @if (x.outboxIds.length) {
                      · outbox {{ x.outboxIds.join(', ') }}
                    }
                  </p>
                  @if (x.note) {
                    <p class="small notice notice--warn">{{ x.note }}</p>
                  }
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Ledger entries table"
                  >
                    <table class="rk-table" data-testid="pi-sr-ledger">
                      <caption class="sr-only">Exposure-ledger entries charged by this run</caption>
                      <thead>
                        <tr>
                          <th scope="col">Producer key</th>
                          <th scope="col">Instrument · window (UTC)</th>
                          <th scope="col">Trials · purpose</th>
                          <th scope="col">Ledger state</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (e of x.entries; track e.producerKey) {
                          <tr [attr.data-testid]="'pi-sr-entry-' + e.producerKey">
                            <td
                              ><code>{{ e.producerKey }}</code></td
                            >
                            <td>
                              {{ e.symbol }} {{ e.timeframe }} · {{ e.outcomeFamily }} ·
                              {{ utc(e.fromUtc) }} →
                              {{ utc(e.toUtc) }}
                            </td>
                            <td
                              >{{ e.trialCount }} · {{ e.purpose
                              }}{{ e.outcomesVisible ? ' · outcomes visible' : '' }}</td
                            >
                            <td>
                              <span class="pill" [class]="'pill tone-' + ltone(e.ledgerState)">{{
                                e.ledgerState
                              }}</span>
                              @if (e.ledgerExposureId) {
                                <span class="small">
                                  #{{ e.ledgerExposureId }} {{ utc(e.ledgerRecordedAtUtc) }}</span
                                >
                              }
                            </td>
                          </tr>
                        } @empty {
                          <tr>
                            <td colspan="4" class="muted">No entry.</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  @if (x.dropped.length) {
                    <ul class="small" data-testid="pi-sr-dropped-keys">
                      @for (d of x.dropped; track d.producerKey) {
                        <li
                          ><code>{{ d.producerKey }}</code> dropped — {{ d.problem }}</li
                        >
                      }
                    </ul>
                  }
                } @else if (r.exposureKeys) {
                  <ul class="small">
                    @for (k of r.exposureKeys; track k) {
                      <li
                        ><code>{{ k }}</code></li
                      >
                    }
                  </ul>
                  <p class="small muted">Ledger entries: {{ notRecorded }}.</p>
                } @else if (r.status === 'Refused' || r.status === 'Failed') {
                  <p class="small">None — a refused or failed run is charged nothing.</p>
                } @else if (!terminal()) {
                  <p class="small muted">Charged when it completes.</p>
                } @else {
                  <p class="small muted" data-testid="pi-sr-exposure-none"
                    >Exposure entries: {{ notRecorded }}.</p
                  >
                }
              </rk-section>
            </div>

            @if (report(); as rep) {
              <ul class="small" data-testid="pi-sr-notes">
                @for (n of rep.notes ?? []; track $index) {
                  <li>{{ n }}</li>
                }
                <li>
                  Replay {{ rep.version ?? '' }} on {{ rep.simulator ?? '—' }} from
                  <code>{{ short(rep.startStateDigest) }}</code>.
                </li>
              </ul>
            }
          </div>
        }

        <div rkRail>
          @if (run(); as r) {
            <rk-section title="Related records" [level]="3">
              <ul class="rail-list">
                <li>
                  <a [routerLink]="cmpRoute(r.comparisonId)">Comparison #{{ r.comparisonId }}</a>
                  @if (comparison(); as c) {
                    <span class="muted"> · {{ c.status }}</span>
                  }
                </li>
                @if (r.policyId) {
                  <li>
                    <a
                      [routerLink]="policyRoute(r.policyId)"
                      [queryParams]="{ version: r.policyVersion }"
                      >Policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                    >
                  </li>
                }
                @if (r.tradingAccountId) {
                  <li
                    ><a [routerLink]="accountRoute(r.tradingAccountId)"
                      >Account #{{ r.tradingAccountId }}</a
                    ></li
                  >
                }
                @if (r.portfolioBacktestRunId) {
                  <li>
                    <a [routerLink]="backtestRoute(r.portfolioBacktestRunId)"
                      >Portfolio backtest #{{ r.portfolioBacktestRunId }}</a
                    >
                  </li>
                }
                <li>
                  <a
                    routerLink="/portfolio-intelligence/stress-runs"
                    [queryParams]="{ comparisonId: r.comparisonId }"
                    data-testid="pi-sr-again"
                    >Start another run on this comparison</a
                  >
                </li>
              </ul>
            </rk-section>
            @if (hints().length) {
              <rk-section title="What this means" [level]="3">
                <ul class="rail-list" data-testid="pi-sr-hints">
                  @for (h of hints(); track $index) {
                    <li>{{ h }}</li>
                  }
                </ul>
              </rk-section>
            }
            <rk-section title="Provenance" [level]="3" testId="pi-sr-simulation">
              <p class="rail-k">Frozen start</p>
              <p class="small" data-testid="pi-sr-digest">
                <code>{{ r.startStateDigest ?? 'not reached' }}</code>
                @if (comparison(); as c) {
                  @if (r.startStateDigest && c.startStateDigest) {
                    <span
                      class="pill"
                      [class]="
                        'pill tone-' + (r.startStateDigest === c.startStateDigest ? 'ok' : 'bad')
                      "
                    >
                      {{
                        r.startStateDigest === c.startStateDigest
                          ? 'same as the comparison'
                          : 'differs from the comparison (' + short(c.startStateDigest) + ')'
                      }}
                    </span>
                  }
                }
              </p>
              <p class="rail-k">How the stressed paths were simulated</p>
              <p class="small">
                <span
                  class="pill"
                  [class]="'pill tone-' + (simTone[r.simulationMode ?? ''] ?? 'muted')"
                  data-testid="pi-sr-sim-mode"
                  >{{ r.simulationMode ?? 'not recorded' }}</span
                >
                {{ simText(r.simulationMode) }}
              </p>
              @if (r.simulationReason) {
                <p class="small" data-testid="pi-sr-sim-reason"
                  >Fallback: {{ r.simulationReason }}</p
                >
              }
              <p class="small muted"
                >Every stressed fill is hypothetical: a stress changes what the record shows.</p
              >
              <p class="small muted">Engine {{ r.engineVersion ?? 'version not recorded' }}</p>
            </rk-section>
          }
        </div>
      </rk-page-shell>
    }
  `,
})
export class PiStressRunPageComponent implements OnInit {
  readonly statusState = stressStatusState;
  readonly cmpRoute = piRoute.comparison;
  readonly policyRoute = piRoute.policy;
  readonly accountRoute = (id: number) => piAccountRoute(id);
  readonly backtestRoute = tradingRoute.portfolioBacktest;
  readonly countOf = count;
  /** When this page last read the run (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** The scenario whose detail is open (a matrix cell opens it). */
  readonly opened = signal<string | null>(null);
  private readonly api = inject(PiAuthorApiService);
  private readonly compareApi = inject(PiCompareApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly money = money;
  readonly signed = signedMoney;
  readonly pct = pct;
  readonly short = digestShort;
  readonly tone = stressStatusTone;
  readonly ltone = ledgerTone;
  readonly vtone = verdictTone;
  readonly of = ofText;
  readonly event = eventText;
  readonly altBinding = alternativeBinding;
  readonly notRecorded = NOT_RECORDED;
  raw = '';
  id: number | null = null;

  readonly state = signal<PanelState<PortfolioStressRunDto>>(LOADING);
  readonly comparison = signal<PortfolioComparisonDto | null>(null);
  readonly loading = signal(false);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly run = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly terminal = computed(() => isStressTerminal(this.run()?.status ?? 'Queued'));
  readonly report = computed(() => parseStressReport(this.run()?.result));
  readonly simTone = SIMULATION_MODE_TONE;
  readonly simText = simulationModeText;
  readonly fillsText = stressFillsText;
  readonly modeLabel = scenarioModeLabel;
  readonly modeTone = SCENARIO_MODE_TONE;
  readonly bound = capacityBound;

  simOf(rep: StressReportPayload, s: StressScenarioResultPayload, i: number) {
    return scenarioSimulation(this.run(), rep, s, i);
  }
  readonly provenance = computed(() => parseStressProvenance(this.run()?.provenance));
  readonly reExec = computed(() => reExecutionNote(this.report()));
  readonly scenarioLabels = computed(() => {
    const r = this.run();
    return r
      ? queuedScenarios(r)
          .map((s) => s.name ?? s.kind)
          .join(', ') || '—'
      : '—';
  });
  /**
   * The amounts' currency: the run's own statistic provenance, else the comparison's frozen start (`startStateJson`) —
   * never dropped when the provenance is absent, never guessed when both are.
   */
  readonly currency = computed(
    () =>
      this.provenance().find((p) => p.provenance?.currency)?.provenance?.currency ??
      parseJson<{ currency?: string }>(this.comparison()?.startStateJson)?.currency ??
      null,
  );
  answerHint(): string {
    const c = this.currency();
    return (
      "Each cell is the alternative's stressed net minus Keep's" +
      (c ? ' in ' + c : '') +
      " — ✓ still beats Keep under the stress, ✗ does not (the engine's verdict). Select a cell for the scenario's detail."
    );
  }
  ccySuffix(): string {
    const c = this.currency();
    return c ? ` (${c})` : '';
  }
  sgn(v: number): string {
    return rkSigned(v, this.currency() ?? '', 2);
  }

  /** The answer: per scenario, every non-Keep alternative against Keep (the engine's own flags). */
  readonly matrix = computed(() => stressMatrix(this.report()));
  readonly matrixColumns = computed(() => {
    const seen = new Map<number, string>();
    for (const r of this.matrix())
      for (const c of r.cells) if (!seen.has(c.ordinal)) seen.set(c.ordinal, c.label);
    return [...seen.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ordinal, label]) => ({ ordinal, label }));
  });
  readonly summary = computed(() => stressSummary(this.matrix()));

  cellOf(cells: readonly StressMatrixCell[], ordinal: number): StressMatrixCell | null {
    return cells.find((c) => c.ordinal === ordinal) ?? null;
  }
  cellLabel(kind: string, c: StressMatrixCell): string {
    // Label-in-name: the visible figure first (the ✓ / ✗ glyph is aria-hidden; its meaning follows in words).
    const v = c.versusKeep === null ? 'not recorded' : this.sgn(c.versusKeep);
    const b =
      c.beatsKeepStressed === null
        ? 'verdict not recorded'
        : c.beatsKeepStressed
          ? 'still beats Keep'
          : 'does not beat Keep';
    return `${v} versus Keep — ${this.scenarioName(kind)}, ${c.label}: ${b}. Open the scenario`;
  }
  scenarioName(kind: string): string {
    return this.report()?.scenarios?.find((s) => String(s.kind) === kind)?.scenario ?? kind;
  }
  beatsText(kind: string): string {
    const row = this.matrix().find((r) => r.kind === kind);
    if (!row || row.anyBeatsKeep === null) return 'beats Keep: not recorded';
    const n = row.cells.filter((c) => c.beatsKeepStressed).length;
    return `${n} of ${row.cells.length} alternative(s) still beat Keep`;
  }
  kitModeTone(label: string): 'ok' | 'warn' | 'bad' | 'neutral' {
    return (SCENARIO_MODE_TONE as Record<string, 'ok' | 'warn' | 'bad'>)[label] ?? 'neutral';
  }
  openScenario(kind: string): void {
    this.opened.set(kind);
    if (typeof document !== 'undefined')
      setTimeout(() =>
        document.getElementById('pi-sr-scen-' + kind)?.scrollIntoView?.({ block: 'start' }),
      );
  }
  onToggle(kind: string, e: Event): void {
    const open = (e.target as HTMLDetailsElement | null)?.open ?? false;
    if (open) this.opened.set(kind);
    else if (this.opened() === kind) this.opened.set(null);
  }

  readonly eyebrow = computed(() => {
    const r = this.run();
    return r ? `Stress run · comparison #${r.comparisonId}` : 'Stress run';
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.run();
    const t: RkCrumb[] = [
      { label: 'Stress laboratory', route: '/portfolio-intelligence/stress-runs' },
    ];
    if (!r) return t;
    if (r.tradingAccountId)
      t.push({
        kind: 'Account',
        label: `#${r.tradingAccountId}`,
        route: piAccountRoute(r.tradingAccountId)!,
      });
    t.push({
      kind: 'Comparison',
      label: `#${r.comparisonId}`,
      route: piRoute.comparison(r.comparisonId)!,
    });
    t.push({ kind: 'Stress run', label: `#${r.id}` });
    return t;
  });
  readonly facts = computed<RkFact[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      { label: 'Scenarios queued', value: this.scenarioLabels(), wide: true },
      { label: 'Queued', value: utcStamp(r.queuedAtUtc), aside: `by ${r.requestedByKind}` },
      {
        label: 'Started',
        value: r.startedAtUtc ? utcStamp(r.startedAtUtc) : null,
        empty: 'not started',
      },
      {
        label: 'Finished',
        value: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
        empty: this.terminal() ? 'not recorded' : 'not yet',
      },
      {
        label: 'Elapsed',
        value: r.elapsedMs === null ? null : duration(r.elapsedMs / 1000),
        empty: 'not recorded',
      },
      { label: 'Attempts', value: num(r.attempts) },
      { label: 'Trials charged', value: num(r.trialCount), unit: 'trials' },
      {
        label: 'Frozen start',
        value: r.startStateDigest ? shortSha(r.startStateDigest) : null,
        mono: true,
        hint: r.startStateDigest ?? undefined,
        empty: 'not reached',
      },
    ];
  });
  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.run();
    if (!r || !this.report()) return [];
    const s = this.summary();
    const ccy = this.currency() ?? undefined;
    return [
      {
        label: 'Scenarios run',
        value: num(s.scenarios),
        caption: `of ${queuedScenarios(r).length} queued`,
      },
      {
        label: 'An alternative still beats Keep',
        value: s.assessed ? `${s.beating} of ${s.assessed}` : null,
        unit: 'scenarios',
        caption: s.assessed ? "the engine's stressed verdicts" : 'no verdict recorded',
        tone: s.assessed
          ? s.beating === s.assessed
            ? 'ok'
            : s.beating === 0
              ? 'info'
              : 'warn'
          : undefined,
        testId: 'pi-sr-kpi-beats',
      },
      {
        label: 'Worst vs Keep',
        value: s.worstVersusKeep === null ? null : rkSigned(s.worstVersusKeep, '', 2),
        unit: ccy,
        caption:
          s.worstVersusKeep === null ? 'not recorded' : 'stressed net minus Keep, worst cell',
        tone: s.worstVersusKeep !== null && s.worstVersusKeep < 0 ? 'warn' : undefined,
      },
      {
        label: 'Worst stressed drawdown',
        value: s.worstDrawdownPct === null ? null : pct(s.worstDrawdownPct),
        caption:
          s.worstDrawdownPct === null
            ? 'not recorded'
            : 'deepest across scenarios and alternatives',
      },
      {
        label: 'Rank flips',
        value: num(s.rankFlips),
        unit: 'alternatives',
        caption: 'beat Keep unstressed, not stressed (or the reverse)',
        tone: s.rankFlips ? 'warn' : undefined,
      },
      {
        label: 'Elapsed',
        value: r.elapsedMs === null ? null : duration(r.elapsedMs / 1000),
        caption: r.elapsedMs === null ? 'not recorded' : `${count(r.attempts, 'attempt')}`,
      },
    ];
  });
  /** At most three derived hints, from the matrix on screen only. */
  readonly hints = computed(() => {
    const s = this.summary();
    const h: string[] = [];
    if (!this.report() || !s.assessed) return h;
    if (s.beating === s.assessed)
      h.push(
        "Under every recorded stress at least one alternative still beats Keep: the comparison's answer survives these stresses.",
      );
    else if (s.beating === 0)
      h.push(
        'Under every recorded stress Keep holds: no alternative still beats it once stressed.',
      );
    else
      h.push(
        `An alternative beats Keep in ${s.beating} of ${s.assessed} stresses: the answer depends on conditions.`,
      );
    if (s.rankFlips)
      h.push(
        `${count(s.rankFlips, 'alternative')} changed its verdict against Keep under a stress — read its scenario before acting on the comparison.`,
      );
    h.push("Nothing here is applied: a stress run is research on the comparison's frozen start.");
    return h.slice(0, 3);
  });

  private timer: ReturnType<typeof setTimeout> | null = null;
  private comparisonFor: number | null = null;

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('stress').subscribe((t) => {
        if (t.event && t.event.subjectId != null && t.event.subjectId !== this.id) return;
        if (t.cause === 'poll' && this.terminal()) return;
        this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  binding(index: number, s: StressScenarioResultPayload) {
    return scenarioBinding(this.run(), index, s);
  }

  prov(s: StressScenarioResultPayload, a: StressAlternativeResultPayload) {
    return provenanceFor(this.provenance(), s, a);
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.stressRun(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        const s = envelopeState(r, 'The engine refused the stress run.');
        this.state.set(s);
        if (s.data && s.data.comparisonId !== this.comparisonFor)
          this.loadComparison(s.data.comparisonId);
        this.schedule();
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the stress run.'));
      },
    });
  }

  /** Only for the "same frozen start as the comparison" check (both digests are the engine's). */
  private loadComparison(id: number): void {
    this.comparisonFor = id;
    this.compareApi.get(id).subscribe({
      next: (r) => this.comparison.set(r?.status && r.data ? r.data : null),
      error: () => this.comparison.set(null),
    });
  }

  private schedule(): void {
    this.clearTimer();
    if (
      this.terminal() ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    )
      return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load(true);
    }, STRESS_POLL_MS);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
