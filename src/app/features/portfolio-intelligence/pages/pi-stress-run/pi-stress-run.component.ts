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
  bindingConstraint,
  digestShort,
  exposureKeys,
  freshnessGate,
  isStressTerminal,
  parseStressProvenance,
  parseStressReport,
  provenanceFor,
  queuedScenarios,
  reExecutionNote,
  stressStatusTone,
} from '../../model/pi-author';
import { freshnessOf } from '../../model/pi-compare';
import { money, pct, positiveId, signedMoney, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';
import type {
  PortfolioStressRunDto,
  StressAlternativeResultPayload,
  StressScenarioResultPayload,
} from '../../types/pi-author.types';

export const STRESS_POLL_MS = 10_000;

/**
 * One stress run (FR-P16): its status and — when refused — the engine's reason VERBATIM (a start digest that no longer
 * reproduces, a freshness refusal, a comparison without a Keep); the RI freshness gate's result; the exposure-ledger
 * charge (trials = scenarios × alternatives besides Keep, one producer key per instrument); the frozen start it ran
 * from; and per scenario every alternative's baseline and stressed result with its statistic provenance, the binding
 * constraint and why it binds, rank flips against Keep, and the engine's notes — including that re-executed members
 * are stressed on their stored stream. A queued / running run refreshes itself (push, else every 10 s).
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
      .reexec {
        border-left: 4px solid var(--warning, #b45309);
        padding: 6px 10px;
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

        <section class="panel" aria-labelledby="pi-sr-gate-h">
          <h3 id="pi-sr-gate-h">Freshness gate and exposure</h3>
          <p class="small" data-testid="pi-sr-freshness">
            <span class="pill" [class]="'pill tone-' + gateTone()"
              >freshness: {{ gate().state }}</span
            >
            @if (gate().code) {
              <code>{{ gate().code }}</code>
            }
            {{ gate().text }}
          </p>
          @if (instruments().length) {
            <p class="small muted">
              Instruments × window looked at (from the comparison):
              {{ instrumentText()
              }}{{
                comparison()
                  ? ' · ' +
                    utc(comparison()!.windowFromUtc) +
                    ' → ' +
                    utc(comparison()!.windowToUtc)
                  : ''
              }}
            </p>
          }
          <div class="small" data-testid="pi-sr-exposure">
            <strong>Exposure ledger charge:</strong>
            @if (r.status === 'Completed') {
              {{ r.trialCount }} trial(s) (scenarios × alternatives besides Keep), purpose
              Development, outcomes visible — staged in the same transaction as the result, one
              entry per instrument:
              <ul>
                @for (k of exposure(); track k) {
                  <li>
                    <code>{{ k }}</code>
                  </li>
                } @empty {
                  <li class="muted">
                    producer key
                    <code
                      >portfolio-stress:{{ r.id }}:{{ '{' }}SYMBOL{{ '}' }}:{{ '{' }}TF{{
                        '}'
                      }}</code
                    >
                    per instrument (the comparison's instruments could not be read)
                  </li>
                }
              </ul>
            } @else if (r.status === 'Refused' || r.status === 'Failed') {
              none — a refused or failed run charges nothing.
            } @else {
              charged when it completes.
            }
          </div>
        </section>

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

          @for (s of rep.scenarios ?? []; track $index) {
            <section
              class="scenario"
              [attr.aria-labelledby]="'pi-sr-s-' + $index"
              [attr.data-testid]="'pi-sr-scenario-' + s.kind"
            >
              <h3 [id]="'pi-sr-s-' + $index">{{ s.scenario }}</h3>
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
                      <th scope="col">Binding constraint</th>
                      <th scope="col">Rules / data</th>
                      <th scope="col">vs Keep (stressed)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of s.alternatives ?? []; track a.ordinal) {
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
                        <td [attr.data-testid]="'pi-sr-binding-' + s.kind + '-' + a.ordinal">
                          @if (binding(a); as b) {
                            <code>{{ b.key }}</code>
                            <div class="small">
                              Binds because {{ b.why }}: it refused {{ b.refused }} of
                              {{ b.ofEntries }} entr(ies) ({{ pct(b.share * 100, 0) }}) under this
                              scenario.
                            </div>
                          } @else {
                            <span class="small muted">no entry refused — nothing binds</span>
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
  readonly provenance = computed(() => parseStressProvenance(this.run()?.provenance));
  readonly reExec = computed(() => reExecutionNote(this.report()));
  readonly gate = computed(() => freshnessGate(this.run()!));
  readonly gateTone = computed(() => {
    const s = this.gate().state;
    return s === 'passed' ? 'ok' : s === 'refused' ? 'bad' : 'muted';
  });
  readonly instruments = computed(() => {
    const c = this.comparison();
    const looks = c ? (freshnessOf(c)?.looks ?? []) : [];
    const seen = new Set<string>();
    const out: { symbol: string; timeframe: string }[] = [];
    for (const l of looks) {
      if (!l.symbol || !l.timeframe) continue;
      const k = `${l.symbol.toUpperCase()}:${l.timeframe}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ symbol: l.symbol, timeframe: l.timeframe });
    }
    return out;
  });
  readonly instrumentText = computed(() =>
    this.instruments()
      .map((i) => `${i.symbol} ${i.timeframe}`)
      .join(', '),
  );
  readonly exposure = computed(() =>
    this.run() ? exposureKeys(this.run()!.id, this.instruments()) : [],
  );
  readonly scenarioLabels = computed(() => {
    const r = this.run();
    return r
      ? queuedScenarios(r)
          .map((s) => s.name ?? s.kind)
          .join(', ') || '—'
      : '—';
  });
  readonly currency = computed(() => {
    const p = this.provenance()[0]?.provenance?.currency;
    return p ?? null;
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

  binding(a: StressAlternativeResultPayload) {
    return bindingConstraint(a);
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
