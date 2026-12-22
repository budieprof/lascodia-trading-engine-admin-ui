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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  asPanel,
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
  probabilityText,
  recorded,
  commissionView,
  outcomeOfCommission,
  proposalTone,
  preRegistrationView,
  ri10Note,
  statusTone,
} from '../../model/pi-investigate';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type {
  PortfolioCommissionDto,
  PortfolioProposalDto,
} from '../../types/pi-investigate.types';

/**
 * One commission (FR-P17): the bounded question as the engine planned it — the observation and its evidence, the rival
 * explanations, the alternatives (Keep and the reduce-only control always), the cheapest test, the stopping rule, where
 * the answer returns, the Director's forecast and the decision fixed in advance (the RI question's pre-registered decision
 * rule, projected by the commission under portfolio.read: available / none / unavailable) — the outcome kind, the links to the RI investigation, finding and the
 * returned comparison with its deterministic verdict (`applied: false`), the stopping outcome with the engine's "RI-10
 * pending" note, and the proposals recorded on it. Every number is the engine's; nothing is applied.
 */
@Component({
  selector: 'app-pi-commission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .ri10 {
        border-left: 4px solid var(--warning, #b45309);
        padding: 6px 10px;
        margin: 6px 0;
      }
      .alts li {
        margin: 4px 0;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-cm-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a commission id.
        <a routerLink="/portfolio-intelligence/commissions">All commissions</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Commission #{{ id }}</h2>
        <span class="row">
          <a class="small" routerLink="/portfolio-intelligence/commissions">All commissions</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </span>
      </div>
      @if (state().status === 'unavailable') {
        <p class="unavailable" role="status" data-testid="pi-cm-unavailable">
          <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
          investigations (PI-4) yet.
        </p>
      } @else if (state().status !== 'ready') {
        <app-rs-panel-state [state]="panel()" (retry)="load()" />
      }
      @if (c(); as c) {
        @let v = view()!;
        <section class="panel" aria-labelledby="pi-cm-q">
          <h3 id="pi-cm-q" data-testid="pi-cm-question">{{ c.question }}</h3>
          <p>
            <span class="pill" [class]="'pill tone-' + tone(c.status)" data-testid="pi-cm-status">{{
              c.status
            }}</span>
            <span class="pill" data-testid="pi-cm-outcome">{{ outcome() }}</span>
            @if (c.replayCount > 0) {
              <span class="small muted"
                >replayed {{ c.replayCount }}× (last {{ utc(c.lastReplayAtUtc) }})</span
              >
            }
            <span class="small">conclusion {{ c.conclusion }}</span>
          </p>
          @if (c.statusReason) {
            <p class="small" data-testid="pi-cm-reason">{{ c.statusReason }}</p>
          }
          @if (ri10(); as note) {
            <p class="ri10 small" role="note" data-testid="pi-cm-ri10">{{ note }}</p>
          }
          <dl class="kv small" data-testid="pi-cm-links">
            <dt>Scope</dt>
            <dd>
              @if (c.tradingAccountId) {
                <a
                  [routerLink]="[
                    '/portfolio-intelligence/accounts',
                    c.tradingAccountId,
                    'timeline',
                  ]"
                  >Account #{{ c.tradingAccountId }}</a
                >
              }
              @if (c.portfolioBacktestRunId) {
                <a [routerLink]="['/portfolio-backtests', c.portfolioBacktestRunId]"
                  >Portfolio backtest #{{ c.portfolioBacktestRunId }}</a
                >
              }
              · subjects
              @for (s of v.subjects; track s) {
                <a [routerLink]="['/strategies', s]">#{{ s }}</a
                >{{ $last ? '' : ', ' }}
              }
            </dd>
            <dt>RI research</dt>
            <dd>
              @if (c.researchQuestionId) {
                <a
                  [routerLink]="['/research-studio/intelligence/questions', c.researchQuestionId]"
                  data-testid="pi-cm-question-link"
                  >question #{{ c.researchQuestionId }}</a
                >
              }
              @if (c.investigationId) {
                ·
                <a
                  [routerLink]="['/research-studio/intelligence/investigations', c.investigationId]"
                  data-testid="pi-cm-investigation-link"
                  >investigation #{{ c.investigationId }}</a
                >
              }
              @if (c.findingId) {
                ·
                <a [routerLink]="['/research-studio/intelligence/findings', c.findingId]"
                  >finding #{{ c.findingId }}</a
                >
              }
              @switch (link(c.duplicateOfInvestigationId, c.duplicateOfInvestigationLink)) {
                @case ('linked') {
                  · duplicate of
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/investigations',
                      c.duplicateOfInvestigationId,
                    ]"
                    >investigation #{{ c.duplicateOfInvestigationId }}</a
                  >
                }
                @case ('withheld') {
                  · duplicate of an investigation
                  <span class="muted" data-testid="pi-cm-duplicate-hidden">{{ withheld }}</span>
                }
                @case ('unknown') {
                  @if (c.status === 'RefusedDuplicate') {
                    · duplicate of an investigation
                    <span class="muted" data-testid="pi-cm-duplicate-hidden">{{ hidden }}</span>
                  }
                }
              }
              @switch (link(c.relatedCommissionId, c.relatedCommissionLink)) {
                @case ('linked') {
                  · related
                  <a [routerLink]="['/portfolio-intelligence/commissions', c.relatedCommissionId]"
                    >commission #{{ c.relatedCommissionId }}</a
                  >
                }
                @case ('withheld') {
                  · related commission
                  <span class="muted" data-testid="pi-cm-related-hidden">{{ withheld }}</span>
                }
                @case ('unknown') {
                  @if (c.replayCount > 0 || c.status === 'RefusedLoop') {
                    · related commission
                    <span class="muted" data-testid="pi-cm-related-hidden">{{ hidden }}</span>
                  }
                }
              }
              @if (!c.researchQuestionId && !c.investigationId) {
                none — no research was commissioned for this outcome
              }
            </dd>
            <dt>Fingerprint</dt>
            <dd>
              <code>{{ c.observationFingerprint }}</code>
              <span class="muted">{{ c.observationClassKey }}</span>
            </dd>
            <dt>Created</dt>
            <dd>
              {{ utc(c.createdAtUtc) }}{{ c.closedAtUtc ? ' · closed ' + utc(c.closedAtUtc) : '' }}
            </dd>
          </dl>
        </section>

        <section class="panel" aria-labelledby="pi-cm-obs">
          <h3 id="pi-cm-obs">Observation and evidence</h3>
          @if (v.observation; as o) {
            <p data-testid="pi-cm-observation">{{ o.text ?? o.summary }}</p>
            <p class="small">
              {{ o.kind }} · evidence volume {{ o.evidenceVolume ?? c.evidenceVolume }} · supported:
              {{ o.supported ?? 'inconclusive'
              }}{{ o.blocksReallocation ? ' · blocks reallocation' : '' }}
            </p>
          } @else {
            <p class="small muted">The observation record is unavailable.</p>
          }
          <p class="small">
            Evidence:
            @for (r of v.evidenceRefs; track r) {
              <code>{{ r }}</code>{{ $last ? '' : ', ' }}
            } @empty {
              —
            }
          </p>
          <h4>Rival explanations</h4>
          <ul class="small" data-testid="pi-cm-rivals">
            @for (r of v.rivals; track r) {
              <li>{{ r }}</li>
            } @empty {
              <li class="muted">none recorded</li>
            }
          </ul>
        </section>

        <section class="panel" aria-labelledby="pi-cm-alts">
          <h3 id="pi-cm-alts">Alternatives</h3>
          <ul class="alts small" data-testid="pi-cm-alternatives">
            @for (a of v.alternatives; track a.key) {
              <li [attr.data-testid]="'pi-cm-alt-' + a.key">
                <span class="pill">{{ roleLabel(a.role) }}</span> <strong>{{ a.label }}</strong>
                <span class="muted"> {{ a.key }}</span>
                @if (a.rationale) {
                  — {{ a.rationale }}
                }
              </li>
            } @empty {
              <li class="muted">The alternatives record is unavailable.</li>
            }
          </ul>
        </section>

        <section class="panel" aria-labelledby="pi-cm-plan">
          <h3 id="pi-cm-plan">Test, stopping rule, return and forecast</h3>
          <dl class="kv small">
            <dt>Cheapest test</dt>
            <dd data-testid="pi-cm-first-test">
              @if (v.firstTest; as t) {
                {{ t.description }} — {{ t.method }} · history: {{ t.history }} ·
                <span data-testid="pi-cm-first-test-compute">{{
                  recorded(t.computeSeconds, 's compute')
                }}</span>
                ·
                <span data-testid="pi-cm-first-test-buckets">{{
                  recorded(t.exposureBuckets, 'new freshness bucket(s)')
                }}</span>
              } @else {
                unavailable
              }
            </dd>
            <dt>Stopping rule</dt>
            <dd data-testid="pi-cm-stopping-rule">
              @if (v.stoppingRule; as s) {
                {{ s.criterion }} · at most {{ recorded(s.maxIterations, 'iteration(s)') }},
                {{ recorded(s.maxComputeSeconds, 's') }}
                <ul>
                  @for (x of s.closeIf ?? []; track $index) {
                    <li>close if: {{ x }}</li>
                  }
                  @for (x of s.waitIf ?? []; track $index) {
                    <li>wait if: {{ x }}</li>
                  }
                </ul>
              } @else {
                unavailable
              }
            </dd>
            <dt>Returns to</dt>
            <dd data-testid="pi-cm-return-path">
              @if (v.returnPath; as p) {
                {{ p.destination }} — {{ p.comparison }} against {{ p.incumbent }} ({{ p.scope }},
                {{ p.purpose }}{{ p.objectiveVersion ? ', objective v' + p.objectiveVersion : '' }})
                · alternatives {{ (p.alternativeKeys ?? []).join(', ') }}
              } @else {
                unavailable
              }
            </dd>
            <dt>Director's forecast</dt>
            <dd data-testid="pi-cm-forecast">
              @if (v.forecast; as f) {
                decision value {{ f.decisionValue ?? notRecorded }} · change probability
                {{ probabilityText(f.decisionChangeProbability) }} · resolution probability
                {{ probabilityText(f.resolutionProbability) }} · familiarity
                {{ f.familiarity ?? notRecorded }} · {{ recorded(f.computeSeconds, 's') }} ·
                {{ recorded(f.llmTokens, 'tokens') }} ·
                {{ recorded(f.exposureBuckets, 'bucket(s)') }} ·
                {{ recorded(f.horizonDays, 'day(s)') }} · difficulty
                {{ f.difficulty ?? notRecorded }}
              } @else {
                unavailable
              }
            </dd>
            <dt>Decision fixed in advance</dt>
            <dd data-testid="pi-cm-decision-rule">
              @let pr = preReg()!;
              <span
                class="pill"
                [class]="
                  'pill tone-' +
                  (pr.state === 'available' ? 'ok' : pr.state === 'none' ? 'muted' : 'warn')
                "
                data-testid="pi-cm-prereg-state"
                >{{ pr.state }}</span
              >
              @if (pr.state === 'available') {
                {{ pr.decision }}
                @if (pr.sealed) {
                  <span class="pill tone-warn">sealed (shown to you as intel.admin)</span>
                }
                <ul>
                  @for (cr of pr.criteria; track $index) {
                    <li>
                      <code>{{ cr.metric }} {{ cr.op }} {{ cr.threshold }}</code
                      >{{ cr.description ? ' — ' + cr.description : '' }}
                    </li>
                  }
                </ul>
                <span class="muted">
                  {{ pr.combine ? 'combine ' + pr.combine + ' · ' : '' }}declared
                  {{ pr.declaredBeforeResults === false ? 'after' : 'before' }} results{{
                    pr.declaredAtUtc ? ' · ' + utc(pr.declaredAtUtc) : ''
                  }}{{ pr.source ? ' · ' + pr.source : '' }}
                  @if (pr.researchQuestionId) {
                    · RI question #{{ pr.researchQuestionId }}
                  }
                </span>
              } @else {
                {{ pr.text }}
                @if (pr.state === 'unavailable' && pr.researchQuestionId) {
                  <span class="muted"> (RI question #{{ pr.researchQuestionId }})</span>
                }
              }
            </dd>
            <dt>Memory check</dt>
            <dd data-testid="pi-cm-memory">
              @if (v.memoryCheck; as m) {
                retrieval {{ m.retrieval
                }}{{ m.noRelevantPrecedent ? ' · no relevant precedent' : ''
                }}{{ m.reason ? ' — ' + m.reason : '' }}
                @if (m.results?.length) {
                  <ul>
                    @for (r of m.results; track $index) {
                      <li>
                        #{{ r.rank }} <code>{{ r.key }}</code> {{ r.kind }} · {{ r.classification }}
                      </li>
                    }
                  </ul>
                }
              } @else {
                not recorded
              }
            </dd>
          </dl>
        </section>

        <section class="panel" aria-labelledby="pi-cm-ret">
          <h3 id="pi-cm-ret">Return and stopping outcome</h3>
          @if (v.returnVerdict; as rv) {
            <div data-testid="pi-cm-verdict">
              <p>
                <strong>Verdict: {{ rv.disposition ?? '—' }}</strong>
                @if (rv.comparisonId) {
                  —
                  <a
                    [routerLink]="['/portfolio-intelligence/comparisons', rv.comparisonId]"
                    data-testid="pi-cm-comparison-link"
                    >returned comparison #{{ rv.comparisonId }}</a
                  >
                  ({{ rv.comparisonStatus }})
                }
                @if (rv.shadowCandidate) {
                  · shadow candidate {{ rv.shadowCandidate }}
                }
              </p>
              <p class="small">{{ rv.summary ?? rv.reason }}</p>
              <p class="small" data-testid="pi-cm-applied">
                <strong>{{ applied(rv) }}</strong>
              </p>
              @if (rv.alternatives?.length) {
                <ul class="small">
                  @for (a of rv.alternatives; track $index) {
                    <li>{{ a.label }} — {{ a.verdict }} ({{ a.role }})</li>
                  }
                </ul>
              }
            </div>
          } @else {
            <p class="small muted">No answer has returned yet.</p>
          }
          @if (v.stoppingOutcome; as so) {
            <dl class="kv small" data-testid="pi-cm-stopping">
              @if (so.scientificConclusion) {
                <dt>Scientific conclusion</dt>
                <dd>{{ so.scientificConclusion }}</dd>
              }
              @if (so.operationalReason) {
                <dt>Operational end</dt>
                <dd>{{ so.operationalReason }}</dd>
              }
              <dt>Narrowest conclusion</dt>
              <dd>{{ so.narrowestConclusion ?? 'none (RI-10 pending)' }}</dd>
              @if (so.reopenRule) {
                <dt>Reopening rule</dt>
                <dd>
                  {{ so.reopenRule
                  }}{{
                    so.evidenceGrowth !== undefined ? ' · evidence growth ' + so.evidenceGrowth : ''
                  }}
                </dd>
              }
              @if (so.investigationOutcome) {
                <dt>Investigation</dt>
                <dd>{{ so.investigationStage }} · {{ so.investigationOutcome }}</dd>
              }
            </dl>
          }
        </section>

        <section class="panel" aria-labelledby="pi-cm-props">
          <h3 id="pi-cm-props">Proposals on this commission</h3>
          <app-rs-panel-state
            [state]="proposals()"
            (retry)="loadProposals()"
            emptyText="No proposal recorded."
          />
          @if (proposals().data?.data?.length) {
            <ul class="small" data-testid="pi-cm-proposals">
              @for (p of proposals().data!.data; track p.id) {
                <li>
                  <a [routerLink]="['/portfolio-intelligence/proposals', p.id]"
                    >#{{ p.id }} {{ p.alternativeLabel }}</a
                  >
                  <span class="pill" [class]="'pill tone-' + ptone(p.status)">{{ p.status }}</span>
                  effective {{ p.effectiveDisposition }}
                </li>
              }
            </ul>
          }
        </section>
      }
    }
  `,
})
export class PiCommissionPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one. */
  readonly hidden = HIDDEN_OR_MISSING;
  readonly withheld = WITHHELD;
  readonly link = linkStateOf;
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly tone = statusTone;
  readonly ptone = proposalTone;
  readonly applied = appliedText;
  readonly recorded = recorded;
  readonly probabilityText = probabilityText;
  readonly notRecorded = NOT_RECORDED_TEXT;
  raw = '';
  id: number | null = null;

  readonly state = signal<PiState<PortfolioCommissionDto>>(LOADING);
  readonly proposals = signal<PanelState<PagedData<PortfolioProposalDto>>>(LOADING);
  readonly loading = signal(false);
  readonly panel = computed(() => asPanel(this.state()));
  readonly c = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly view = computed(() => (this.c() ? commissionView(this.c()!) : null));
  readonly outcome = computed(() =>
    this.c() ? OUTCOME_LABEL[outcomeOfCommission(this.c()!)] : '',
  );
  readonly preReg = computed(() => (this.c() ? preRegistrationView(this.c()!) : null));
  readonly ri10 = computed(() => (this.view() ? ri10Note(this.view()!) : null));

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

  roleLabel(role: string): string {
    return ROLE_LABEL[role] ?? role;
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.commissionDetail(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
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
