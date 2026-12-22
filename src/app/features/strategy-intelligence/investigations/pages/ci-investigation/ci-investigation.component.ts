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
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import { CiTimelineComponent } from '../../components/ci-timeline/ci-timeline.component';
import {
  CAUSE_TONE,
  INVESTIGATION_AREA,
  STATE_TONE,
  VERDICT_TONE,
  actionsOf,
  causeText,
  checksOf,
  claimsOf,
  critiqueOf,
  dataLimitsOf,
  evidenceOf,
  hiddenMessage,
  justificationOf,
  nextBudgetOf,
  recommendationOf,
  refRoute,
  reopenOf,
  stateText,
  words,
} from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { StrategyInvestigation, StrategyTimeline } from '../../types/investigation.types';

const withHidden = <T>(s: PanelState<T>, what: string): PanelState<T> =>
  s.status === 'notFound' ? { ...s, message: hiddenMessage(what) } : s;

/**
 * One cross-capability investigation (`GET investigations/{id}?asOf`, smx.read; `-14` = hidden from you or does not exist):
 * the diagnosed cause (SX-4's situation, never the question's wording), the evidence the cause REQUIRES — each present or
 * missing (an incomplete case takes no action) —, the downstream actions with their outcome within authority and the
 * keyed effects they wrote (each once), the Director's ranked next budget, the justification of a changed conclusion (a
 * different cause is justified only when a decisive check moved), the diagnosis checks and claims, the reopen conditions
 * (linked to RI-10 stops), the agent's recommendation and the Critic's deterministic check, and the stitched timeline of
 * this investigation's strategy.
 */
@Component({
  selector: 'app-ci-investigation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent, CiTimelineComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Investigation #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a [routerLink]="area">All investigations</a>
      @if (asOf) {
        · as of {{ utc(asOf) }}
      }
    </p>
    <app-rs-panel-state [state]="state()" (retry)="load()" />
    @if (state().data; as x) {
      <section class="panel" aria-labelledby="ci-d-h" data-testid="ci-d-summary">
        <h3 id="ci-d-h">
          <span
            class="pill"
            [class]="'pill tone-' + (causeTone[x.cause] ?? 'muted')"
            data-testid="ci-d-cause"
            >{{ causeText(x.cause) }}</span
          >
          <span
            class="pill"
            [class]="'pill tone-' + (stateTone[x.state] ?? 'muted')"
            data-testid="ci-d-state"
            >{{ stateText(x.state) }}</span
          >
        </h3>
        <p>{{ x.summary }}</p>
        @if (x.stateReason) {
          <p class="small" data-testid="ci-d-state-reason">{{ x.stateReason }}</p>
        }
        <dl class="kv">
          <dt>Strategy</dt>
          <dd>
            <a [routerLink]="['/strategy-intelligence/dossier/strategies', x.strategyId]"
              >dossier of strategy #{{ x.strategyId }}</a
            >
            · <a [routerLink]="['/strategies', x.strategyId]">strategy page</a>
          </dd>
          <dt>Question</dt>
          <dd>
            <q>{{ x.question }}</q>
            <div class="small muted">
              asked by {{ x.askedBy }} ({{ x.askedByKind }}). The question never decides: the cause
              comes from the frozen inputs.
            </div>
          </dd>
          <dt>Situation → response</dt>
          <dd>{{ words(x.situation) }} → {{ words(x.response) }}</dd>
          <dt>Inputs</dt>
          <dd class="small">
            digest <code>{{ x.inputDigest.slice(0, 16) }}</code> · {{ x.investigatorVersion }} · as
            of {{ utc(x.asOfUtc) }} · known {{ utc(x.knownAtUtc) }}
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ci-d-ev-h" data-testid="ci-d-evidence">
        <h3 id="ci-d-ev-h">Evidence the cause requires</h3>
        @if (!x.evidenceComplete) {
          <p class="notice notice--warn" role="note" data-testid="ci-d-incomplete">
            <span
              >Not every required piece of evidence appeared: no downstream action is taken on an
              incomplete case.</span
            >
          </p>
        }
        @if (evidence().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Required evidence">
            <table class="tbl">
              <caption class="sr-only">
                Each requirement, present or missing
              </caption>
              <thead>
                <tr>
                  <th scope="col">Requirement</th>
                  <th scope="col">Present</th>
                  <th scope="col">Detail</th>
                  <th scope="col">Records</th>
                </tr>
              </thead>
              <tbody>
                @for (e of evidence(); track e.id) {
                  <tr [attr.data-testid]="'ci-d-ev-' + e.id">
                    <th scope="row">
                      {{ e.requirement }} <span class="small muted">{{ e.id }}</span>
                    </th>
                    <td>
                      <span
                        class="pill"
                        [class.tone-ok]="e.present"
                        [class.tone-bad]="!e.present"
                        >{{ e.present ? 'present' : 'missing' }}</span
                      >
                    </td>
                    <td class="small">{{ e.detail }}</td>
                    <td class="small">
                      @for (r of e.refs; track r) {
                        @if (route(r); as link) {
                          <a [routerLink]="link">{{ r }}</a>{{ ' ' }}
                        } @else {
                          <code>{{ r }}</code>{{ ' ' }}
                        }
                      } @empty {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No evidence requirement recorded.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ci-d-ac-h" data-testid="ci-d-actions">
        <h3 id="ci-d-ac-h">Actions within authority</h3>
        <p class="small muted">
          SMX proposes, never applies: an effect is a queued research question, an RI-10 correction
          wake or a recorded proposal — never an order, a size or a strategy status. Authority is
          read again before every effect.
        </p>
        @if (actions().length) {
          <ul class="plain">
            @for (a of actions(); track $index) {
              <li [attr.data-testid]="'ci-d-action-' + $index">
                <span class="pill" [class]="'pill tone-' + a.tone">{{ a.outcomeText }}</span>
                <strong>{{ words(a.kind) }}</strong> — {{ a.description }}
                @if (a.effectRef) {
                  @if (route(a.effectRef); as link) {
                    · <a [routerLink]="link">{{ a.effectRef }}</a>
                  } @else {
                    · <code>{{ a.effectRef }}</code>
                  }
                }
                @if (a.effectKey) {
                  <span class="small muted">
                    · key <code>{{ a.effectKey }}</code></span
                  >
                }
              </li>
            }
          </ul>
        } @else {
          <p class="small">No downstream action for this cause.</p>
        }
        <h4>Effects written</h4>
        @if (x.effects?.length) {
          <ul class="plain" data-testid="ci-d-effects">
            @for (f of x.effects!; track f.id) {
              <li [attr.data-testid]="'ci-d-effect-' + f.id">
                {{ words(f.kind) }} — {{ f.detail }}
                @if (f.targetRef; as t) {
                  @if (route(t); as link) {
                    · <a [routerLink]="link">{{ t }}</a>
                  } @else {
                    · <code>{{ t }}</code>
                  }
                }
                <span class="small muted"> · {{ utc(f.atUtc) }}</span>
              </li>
            }
          </ul>
          <p class="small muted">
            An effect built on research hidden from you is left out of this list.
          </p>
        } @else {
          <p class="small">
            No effect written (or every one is built on research hidden from you).
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ci-d-nb-h" data-testid="ci-d-budget">
        <h3 id="ci-d-nb-h">The next budget</h3>
        @if (budget(); as b) {
          <p>
            @if (b.selectedKey) {
              Selected: <strong data-testid="ci-d-budget-selected">{{ b.selectedKey }}</strong>
            } @else {
              <strong data-testid="ci-d-budget-selected">Nothing deserves the budget now.</strong>
            }
          </p>
          <p class="small">{{ b.explanation }}</p>
          @if (b.ranked.length) {
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Ranked candidates">
              <table class="tbl">
                <caption class="sr-only">
                  Every candidate as the Director's deterministic ranking scored it
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Candidate</th>
                    <th scope="col">Worth (value × change)</th>
                    <th scope="col">Cost</th>
                    <th scope="col">Score</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of b.ranked; track c.key) {
                    <tr [class.selected]="c.selected" [attr.data-testid]="'ci-d-budget-' + c.key">
                      <td>{{ c.rank ?? '—' }}{{ c.selected ? ' (selected)' : '' }}</td>
                      <th scope="row">
                        {{ c.title }} <span class="small muted">{{ c.key }}</span>
                        <div class="small">addresses {{ c.addresses }} — {{ c.explanation }}</div>
                      </th>
                      <td>
                        {{ fix(c.worth) }}
                        <span class="small muted"
                          >({{ fix(c.decisionValue) }} × {{ fix(c.changeProbability) }})</span
                        >
                      </td>
                      <td>
                        {{ fix(c.cost) }}
                        <span class="small muted">({{ fix(c.computeSeconds, 0) }} s)</span>
                      </td>
                      <td>{{ fix(c.score) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        } @else {
          <p class="small">No next-budget record.</p>
        }
      </section>

      @if (justification(); as j) {
        <section class="panel" aria-labelledby="ci-d-j-h" data-testid="ci-d-justification">
          <h3 id="ci-d-j-h">Against the prior investigation</h3>
          <p>
            @if (j.priorInvestigationId) {
              <a [routerLink]="[area, j.priorInvestigationId]">#{{ j.priorInvestigationId }}</a>
            } @else {
              <span>{{ hiddenText }}</span>
            }
            concluded {{ causeText(j.priorCause) }}; this one {{ causeText(j.cause) }}.
            @if (j.changed) {
              <span
                class="pill"
                [class.tone-ok]="j.justified"
                [class.tone-bad]="!j.justified"
                data-testid="ci-d-justified"
              >
                {{ j.justified ? 'change justified' : 'change NOT justified' }}
              </span>
            } @else {
              <span class="pill tone-ok">same conclusion</span>
            }
          </p>
          <p class="small">{{ j.reason }}</p>
          @if (j.changedChecks.length) {
            <ul class="plain">
              @for (c of j.changedChecks; track c.id) {
                <li class="small">
                  <code>{{ c.id }}</code>: {{ c.before }} → {{ c.after }}
                </li>
              }
            </ul>
          }
          @if (j.changedInputs.length) {
            <p class="small">Inputs that changed: {{ j.changedInputs.join(', ') }}</p>
          }
        </section>
      }

      <section class="panel" aria-labelledby="ci-d-c-h" data-testid="ci-d-critic">
        <h3 id="ci-d-c-h">The Critic's check</h3>
        @if (critique(); as c) {
          <p>
            <span
              class="pill"
              [class]="'pill tone-' + (verdictTone[c.verdict] ?? 'muted')"
              data-testid="ci-d-verdict"
              >{{ words(c.verdict) }}</span
            >
            {{ c.summary }} <span class="small muted">({{ c.version }})</span>
          </p>
          @for (o of c.objections; track $index) {
            <p
              class="small"
              [class.bad]="o.blocking"
              [attr.data-testid]="'ci-d-objection-' + $index"
            >
              <strong>{{ o.blocking ? 'Blocking' : 'Note' }} · {{ o.check }}:</strong>
              {{ o.objection }}
              <span class="muted"> — {{ o.evidence }}</span>
            </p>
          }
        } @else {
          <p class="small">No recommendation has been checked yet.</p>
        }
        @if (recommendation(); as r) {
          <h4>The recommendation (it never triggers an action)</h4>
          <dl class="kv" data-testid="ci-d-recommendation">
            <dt>Cause</dt>
            <dd>{{ causeText(r.cause) }}</dd>
            <dt>Next investigation</dt>
            <dd>{{ r.nextBudgetKey ?? '—' }}</dd>
            <dt>Confidence</dt>
            <dd>{{ r.confidence }}</dd>
            <dt>Cited evidence</dt>
            <dd>{{ r.citedEvidence.join(', ') || '—' }}</dd>
            <dt>Rationale</dt>
            <dd class="untrusted">{{ r.rationale }}</dd>
          </dl>
        }
      </section>

      <section class="panel" aria-labelledby="ci-d-dg-h">
        <h3 id="ci-d-dg-h">Diagnosis</h3>
        @if (checks().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Diagnosis checks">
            <table class="tbl" data-testid="ci-d-checks">
              <caption class="sr-only">
                The checks the cause rests on
              </caption>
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
                  <tr>
                    <th scope="row">
                      {{ c.question }} <span class="small muted">{{ c.id }}</span>
                    </th>
                    <td>{{ words(c.outcome) }}</td>
                    <td class="small">
                      @for (n of c.numbers; track n.name) {
                        {{ n.name }} {{ n.value === null ? 'unknown' : fix(n.value)
                        }}{{ $last ? '' : ' · ' }}
                      }
                    </td>
                    <td class="small">{{ c.detail }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (claims().length) {
          <h4>Claims</h4>
          <ul class="plain">
            @for (c of claims(); track $index) {
              <li class="small">
                {{ c.claim }} — <strong>{{ words(c.status) }}</strong>
                <span class="muted">({{ c.evidence }})</span>
              </li>
            }
          </ul>
        }
        @if (reopen().length) {
          <h4>What would reopen it</h4>
          <ul class="plain" data-testid="ci-d-reopen">
            @for (r of reopen(); track $index) {
              <li class="small">
                {{ r.text }}
                @if (r.stopRecordId) {
                  ·
                  <a [routerLink]="['/research-studio/intelligence/stops', r.stopRecordId]"
                    >RI-10 stop #{{ r.stopRecordId }}</a
                  >
                }
              </li>
            }
          </ul>
        }
        @if (limits().length) {
          <h4>What the data cannot say</h4>
          <ul class="plain">
            @for (l of limits(); track $index) {
              <li class="small">{{ l }}</li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ci-d-tl-h" data-testid="ci-d-timeline">
        <h3 id="ci-d-tl-h">Timeline of strategy #{{ x.strategyId }}</h3>
        <app-rs-panel-state [state]="timeline()" (retry)="loadTimeline()" />
        @if (timeline().data; as t) {
          <app-ci-timeline [timeline]="t" [asOf]="asOf" />
        }
      </section>
    }
  `,
})
export class CiInvestigationPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route$ = inject(ActivatedRoute);
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  readonly causeTone = CAUSE_TONE;
  readonly stateTone = STATE_TONE;
  readonly verdictTone = VERDICT_TONE;
  readonly causeText = causeText;
  readonly stateText = stateText;
  readonly words = words;
  readonly utc = utc;
  readonly route = refRoute;
  readonly hiddenText = 'A prior investigation hidden from you or that does not exist';
  readonly id = signal('');
  asOf: string | null = null;
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyInvestigation>>(IDLE);
  readonly timeline = signal<PanelState<StrategyTimeline>>(IDLE);
  readonly evidence = computed(() => (this.state().data ? evidenceOf(this.state().data!) : []));
  readonly actions = computed(() => (this.state().data ? actionsOf(this.state().data!) : []));
  readonly budget = computed(() => (this.state().data ? nextBudgetOf(this.state().data!) : null));
  readonly justification = computed(() =>
    this.state().data ? justificationOf(this.state().data!) : null,
  );
  readonly critique = computed(() => (this.state().data ? critiqueOf(this.state().data!) : null));
  readonly recommendation = computed(() =>
    this.state().data ? recommendationOf(this.state().data!) : null,
  );
  readonly checks = computed(() => (this.state().data ? checksOf(this.state().data!) : []));
  readonly claims = computed(() => (this.state().data ? claimsOf(this.state().data!) : []));
  readonly reopen = computed(() => (this.state().data ? reopenOf(this.state().data!) : []));
  readonly limits = computed(() => (this.state().data ? dataLimitsOf(this.state().data!) : []));

  ngOnInit(): void {
    const snap = this.route$.snapshot;
    this.id.set(snap.paramMap.get('id') ?? '');
    this.asOf = snap.queryParamMap.get('asOf');
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('investigation')
        .subscribe(() => !this.loading() && !this.asOf && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  fix(v: number | null, digits = 3): string {
    return v === null || v === undefined ? '—' : v.toFixed(digits);
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such investigation id.' });
      return;
    }
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.loading.set(true);
    this.api.investigation(id, this.asOf).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = withHidden(
          envelopeState(r, 'The investigation could not be read.'),
          'investigation',
        );
        this.state.set(s);
        if (s.data) this.loadTimeline(quiet);
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(
          withHidden(failureState(e, 'The investigation could not be read.'), 'investigation'),
        );
      },
    });
  }

  loadTimeline(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) return;
    if (!quiet || this.timeline().status !== 'ready') this.timeline.set(LOADING);
    this.api.investigationTimeline(id, this.asOf).subscribe({
      next: (r) =>
        this.timeline.set(
          withHidden(
            envelopeState(r, 'The timeline could not be read.', () => false),
            'timeline',
          ),
        ),
      error: (e) =>
        this.timeline.set(
          withHidden(failureState(e, 'The timeline could not be read.'), 'timeline'),
        ),
    });
  }
}
