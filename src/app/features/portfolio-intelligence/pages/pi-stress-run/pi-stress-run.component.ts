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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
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
  stressStatusTone,
  verdictTone,
} from '../../model/pi-author';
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
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scenario {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin: 8px 0;
      }
      .prov dt {
        font-weight: 600;
      }
      .reexec,
      .binding {
        border-left: 4px solid var(--warning, #b45309);
        padding: 6px 10px;
        margin: 6px 0;
      }
      .binding {
        border-left-color: var(--accent, #2563eb);
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-sr-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a stress run id.
        <a routerLink="/portfolio-intelligence/stress-runs">Stress laboratory</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Stress run #{{ id }}</h2>
        <span class="row">
          <a class="small" routerLink="/portfolio-intelligence/stress-runs">Stress laboratory</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </span>
      </div>
      <app-rs-panel-state [state]="panel()" (retry)="load()" />

      @if (run(); as r) {
        <section class="panel" aria-labelledby="pi-sr-facts-h">
          <h3 id="pi-sr-facts-h">
            Run
            <span class="pill" [class]="'pill tone-' + tone(r.status)" data-testid="pi-sr-status">{{
              r.status
            }}</span>
          </h3>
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
            <p class="small muted" role="status" data-testid="pi-sr-running">
              The run is {{ r.status.toLowerCase() }} on the research role; this page updates when
              it ends.
            </p>
          }
          <dl class="kv" data-testid="pi-sr-facts">
            <dt>Comparison</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/comparisons', r.comparisonId]"
                >#{{ r.comparisonId }}</a
              >
              @if (r.policyId) {
                ·
                <a [routerLink]="['/portfolio-intelligence/policies', r.policyId]"
                  >policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                >
              }
              @if (r.tradingAccountId) {
                ·
                <a
                  [routerLink]="[
                    '/portfolio-intelligence/accounts',
                    r.tradingAccountId,
                    'timeline',
                  ]"
                  >Account #{{ r.tradingAccountId }}</a
                >
              }
            </dd>
            <dt>Frozen start</dt>
            <dd data-testid="pi-sr-digest">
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
            </dd>
            <dt>Scenarios queued</dt>
            <dd>{{ scenarioLabels() }}</dd>
            <dt>Instruments</dt>
            <dd data-testid="pi-sr-instruments">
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
            </dd>
            <dt>Queued</dt>
            <dd>
              {{ utc(r.queuedAtUtc) }} by {{ r.requestedByKind }}
              @if (r.completedAtUtc) {
                · finished {{ utc(r.completedAtUtc)
                }}{{ r.elapsedMs !== null ? ' (' + r.elapsedMs + ' ms)' : '' }}
              }
              · attempt(s) {{ r.attempts }} · {{ r.engineVersion ?? '' }}
            </dd>
          </dl>
        </section>

        <section class="panel" aria-labelledby="pi-sr-fresh-h" data-testid="pi-sr-freshness">
          <h3 id="pi-sr-fresh-h">Freshness gate</h3>
          @if (r.freshness; as f) {
            <p class="small">
              <span class="pill" [class]="'pill tone-' + (f.allowed ? 'ok' : 'bad')">{{
                f.allowed ? 'allowed' : 'refused'
              }}</span>
              <span class="pill" [class]="'pill tone-' + vtone(f.verdict)"
                >worst verdict: {{ f.verdict ?? '—' }}</span
              >
              policy mode <strong>{{ f.policyMode }}</strong>{{
                f.enforced ? ' (enforced)' : ' (report only)'
              }}
              · purpose {{ f.purpose }} · {{ f.plannedTrials }} planned trial(s) · judged
              {{ utc(f.judgedAtUtc) }} · {{ f.version }}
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
                  {{ l.plannedTrials }} planned trial(s) · {{ l.inheritedTrialCount }} inherited ·
                  {{ l.newlyTouchedBuckets }} newly touched bucket(s)
                  @if (l.refusalCode) {
                    · <code>{{ l.refusalCode }}</code>
                  }
                  @if (l.reason) {
                    — {{ l.reason }}
                  }
                </p>
                <div
                  class="tbl-wrap"
                  tabindex="0"
                  [attr.aria-label]="'Buckets of ' + l.symbol + ' ' + l.timeframe"
                >
                  <table class="tbl">
                    <caption class="sr-only">
                      Freshness buckets of
                      {{
                        l.symbol
                      }}
                      {{
                        l.timeframe
                      }}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Period start (UTC)</th>
                        <th scope="col">Outcome family</th>
                        <th scope="col">State</th>
                        <th scope="col">Trials</th>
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
                          <td>{{ b.trialCount }}</td>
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
        </section>

        <section class="panel" aria-labelledby="pi-sr-exp-h" data-testid="pi-sr-exposure">
          <h3 id="pi-sr-exp-h">Exposure ledger charge</h3>
          @if (r.exposure; as x) {
            <p class="small">
              {{ x.trialCount }} trial(s) — {{ x.trialRule }} ({{ x.scenarios }} scenario(s) ×
              {{ x.alternatives }} alternative(s)) · {{ x.producerKind }} ·
              {{ x.staged ? x.stagedCount + ' staged' : 'not staged' }} · {{ x.version }}
              @if (x.outboxIds.length) {
                · outbox {{ x.outboxIds.join(', ') }}
              }
            </p>
            @if (x.note) {
              <p class="small notice notice--warn">{{ x.note }}</p>
            }
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Ledger entries">
              <table class="tbl" data-testid="pi-sr-ledger">
                <caption class="sr-only">
                  Exposure-ledger entries charged by this run
                </caption>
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
                      <td>
                        <code>{{ e.producerKey }}</code>
                      </td>
                      <td>
                        {{ e.symbol }} {{ e.timeframe }} · {{ e.outcomeFamily }} ·
                        {{ utc(e.fromUtc) }} → {{ utc(e.toUtc) }}
                      </td>
                      <td>
                        {{ e.trialCount }} · {{ e.purpose
                        }}{{ e.outcomesVisible ? ' · outcomes visible' : '' }}
                      </td>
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
                  <li>
                    <code>{{ d.producerKey }}</code> dropped — {{ d.problem }}
                  </li>
                }
              </ul>
            }
          } @else if (r.exposureKeys) {
            <ul class="small">
              @for (k of r.exposureKeys; track k) {
                <li>
                  <code>{{ k }}</code>
                </li>
              }
            </ul>
            <p class="small muted">Ledger entries: {{ notRecorded }}.</p>
          } @else if (r.status === 'Refused' || r.status === 'Failed') {
            <p class="small">None — a refused or failed run is charged nothing.</p>
          } @else if (!terminal()) {
            <p class="small muted">Charged when it completes.</p>
          } @else {
            <p class="small muted" data-testid="pi-sr-exposure-none">
              Exposure entries: {{ notRecorded }}.
            </p>
          }
        </section>

        @if (run(); as rr) {
          <section class="panel" aria-labelledby="pi-sr-sim-h" data-testid="pi-sr-simulation">
            <h3 id="pi-sr-sim-h">How the stressed paths were simulated</h3>
            <p>
              <span
                class="pill"
                [class]="'pill tone-' + (simTone[rr.simulationMode ?? ''] ?? 'muted')"
                data-testid="pi-sr-sim-mode"
                >{{ rr.simulationMode ?? 'not recorded' }}</span
              >
              {{ simText(rr.simulationMode) }}
            </p>
            @if (rr.simulationReason) {
              <p class="small" data-testid="pi-sr-sim-reason">
                Fallback: {{ rr.simulationReason }}
              </p>
            }
            <p class="small muted">
              Every stressed fill is hypothetical: a stress changes what the record shows.
            </p>
          </section>
        }
        @if (report(); as rep) {
          @if (reExec(); as note) {
            <p class="reexec small" role="note" data-testid="pi-sr-reexec">
              <strong>Re-executed members are stressed on their stored stream.</strong> {{ note }}
            </p>
          }
          <ul class="small" data-testid="pi-sr-notes">
            @for (n of rep.notes ?? []; track $index) {
              <li>{{ n }}</li>
            }
            <li>
              Replay {{ rep.version ?? '' }} on {{ rep.simulator ?? '—' }} from
              <code>{{ short(rep.startStateDigest) }}</code>.
            </li>
          </ul>

          @for (s of rep.scenarios ?? []; track $index; let si = $index) {
            @let sb = binding(si, s);
            <section
              class="scenario"
              [attr.aria-labelledby]="'pi-sr-s-' + si"
              [attr.data-testid]="'pi-sr-scenario-' + s.kind"
            >
              <h3 [id]="'pi-sr-s-' + si">{{ s.scenario }}</h3>
              @if (simOf(rep, s, si); as sim) {
                @let ml = modeLabel(sim);
                <p class="small" [attr.data-testid]="'pi-sr-scenario-sim-' + s.kind">
                  <span
                    class="pill"
                    [class]="'pill tone-' + modeTone[ml]"
                    [attr.data-testid]="'pi-sr-scenario-mode-' + s.kind"
                    >{{ ml }}</span
                  >
                  {{ sim.reason ? sim.reason : simText(sim.mode) }}
                  @if (sim.engineChanges?.length) {
                    <span class="muted"> · on the engine: {{ sim.engineChanges!.join('; ') }}</span>
                  }
                </p>
              } @else {
                <p class="small muted" [attr.data-testid]="'pi-sr-scenario-sim-' + s.kind">
                  Simulation mode not recorded for this scenario.
                </p>
              }
              <ul class="small">
                @for (n of s.notes ?? []; track $index) {
                  <li>{{ n }}</li>
                }
                <li>
                  {{ s.affectedOpportunities ?? 0 }} opportunity(ies) affected{{
                    (s.dropped?.length ?? 0) > 0 ? '; ' + s.dropped!.length + ' dropped' : ''
                  }}.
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
                      <code>{{ sb.constraintKey ?? sb.constraint }}</code> ({{ sb.family }})
                      @if (bound(sb.constraintKey); as cb) {
                        <span
                          class="pill tone-info"
                          [attr.data-testid]="'pi-sr-scenario-capacity-' + s.kind"
                          >capacity bound: {{ cb }}</span
                        >
                      }
                      —
                      {{ of(sb.refusals, sb.offered, sb.share) }} offered entries refused ({{
                        sb.unstressedRefusals
                      }}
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
                      class="tbl-wrap"
                      tabindex="0"
                      [attr.aria-label]="s.scenario + ' refusal counts'"
                    >
                      <table class="tbl" [attr.data-testid]="'pi-sr-counts-' + s.kind">
                        <caption class="sr-only">
                          Refusals by constraint, stressed and unstressed, with their denominators
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Constraint</th>
                            <th scope="col">Stressed</th>
                            <th scope="col">Unstressed</th>
                            <th scope="col">Change</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (c of sb.counts; track c.constraintKey) {
                            <tr>
                              <td>
                                <code>{{ c.constraintKey }}</code>
                                <span class="muted">{{ c.family }}</span>
                              </td>
                              <td>{{ of(c.stressed, c.offered, c.share) }}</td>
                              <td>
                                {{ of(c.unstressed, c.unstressedOffered, c.unstressedShare) }}
                              </td>
                              <td>{{ c.change > 0 ? '+' : '' }}{{ c.change }}</td>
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
              <div class="tbl-wrap" tabindex="0" [attr.aria-label]="s.scenario + ' results'">
                <table class="tbl">
                  <caption class="sr-only">
                    {{
                      s.scenario
                    }}: every alternative, baseline and stressed
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Alternative</th>
                      <th scope="col">Net (baseline → stressed)</th>
                      <th scope="col">Change</th>
                      <th scope="col">Max drawdown</th>
                      <th scope="col">Taken / refused</th>
                      <th scope="col">Fills (recorded · hypothetical) · simulator</th>
                      <th scope="col">Binding constraint</th>
                      <th scope="col">Rules / data</th>
                      <th scope="col">vs Keep (stressed)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of s.alternatives ?? []; track a.ordinal) {
                      @let ab = altBinding(sb, a.ordinal);
                      <tr [attr.data-testid]="'pi-sr-alt-' + s.kind + '-' + a.ordinal">
                        <th scope="row">
                          {{ a.label }} <span class="small muted">{{ a.role }}</span>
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
                                <dd>{{ utc(p.windowFromUtc) }} → {{ utc(p.windowToUtc) }}</dd>
                              </dl>
                              <p class="muted">
                                Applies to every number in this row (net, change, drawdown).
                              </p>
                            } @else {
                              <p class="muted">
                                The engine sent no provenance for this row: its numbers are
                                unattributed.
                              </p>
                            }
                          </details>
                        </th>
                        <td>
                          {{ money(a.baselineNet, currency()) }} →
                          {{ money(a.stressedNet, currency()) }}
                        </td>
                        <td>{{ signed(a.netChange, currency()) }}</td>
                        <td>{{ pct(a.baselineDrawdownPct) }} → {{ pct(a.stressedDrawdownPct) }}</td>
                        <td>{{ a.taken ?? '—' }} / {{ a.refused ?? '—' }}</td>
                        <td
                          class="small"
                          [attr.data-testid]="'pi-sr-fills-' + s.kind + '-' + a.ordinal"
                        >
                          {{ fillsText(a) ?? 'not labelled'
                          }}{{ a.simulator ? ' · ' + a.simulator : '' }}
                        </td>
                        <td [attr.data-testid]="'pi-sr-binding-' + s.kind + '-' + a.ordinal">
                          @if (ab) {
                            @if (ab.binds) {
                              <code>{{ ab.constraintKey ?? ab.constraint }}</code>
                              @if (bound(ab.constraintKey); as cb) {
                                <span
                                  class="pill tone-info"
                                  [attr.data-testid]="'pi-sr-capacity-' + s.kind + '-' + a.ordinal"
                                  >capacity bound: {{ cb }}</span
                                >
                              }
                              @if (ab.introducedByStress) {
                                <span class="pill tone-warn">introduced by the stress</span>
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
                              <div class="small muted">
                                First: {{ utc(ab.firstEvent!.atUtc) }} · {{ fe }}
                              </div>
                            }
                            @if (ab.runnerUp) {
                              <div class="small muted">
                                Runner-up: {{ ab.runnerUp
                                }}{{ ab.tieBreak ? ' (tie broken by ' + ab.tieBreak + ')' : '' }}
                              </div>
                            }
                          } @else {
                            <span class="small muted">{{ notRecorded }}</span>
                          }
                        </td>
                        <td class="small">
                          {{ a.compliance ?? '—' }}
                          @if ((a.informationViolations ?? 0) > 0) {
                            · {{ a.informationViolations }} information violation(s)
                          }
                          @if ((a.unknownOutcomes ?? 0) > 0) {
                            · {{ a.unknownOutcomes }} unknown outcome(s)
                          }
                        </td>
                        <td>
                          @if (a.versusKeep !== undefined && a.versusKeep !== null) {
                            {{ signed(a.versusKeep, currency()) }}
                            <div class="small muted">
                              unstressed
                              {{ a.beatsKeepUnstressed ? 'beats' : 'does not beat' }} Keep; stressed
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
            </section>
          }
        } @else if (r.status === 'Completed') {
          <p class="notice notice--bad small" role="alert" data-testid="pi-sr-unreadable">
            The run completed but its result cannot be read by this console: unavailable (never
            guessed).
          </p>
        }
      }
    }
  `,
})
export class PiStressRunPageComponent implements OnInit {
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
  readonly currency = computed(() => this.provenance()[0]?.provenance?.currency ?? null);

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
