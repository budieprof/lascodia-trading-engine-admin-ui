import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  CONCLUSION_TONE,
  PHASE_TONE,
  armProbabilities,
  num,
  pct,
  rowsOf,
  words,
} from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import {
  EVALUATION_KINDS,
  POLICY_ARMS,
  type PolicyAssignment,
  type PolicyComparison,
  type PolicyEvaluation,
  type PolicyShadowCycle,
} from '../../types/ri-method.types';

/**
 * One Director comparison (`GET method-learning/comparisons/{id}`, intel.read; L3): the registration re-verified against its
 * SHA-256 (a mismatch INVALIDATES the comparison), the volume statement frozen before allocation, the arm counts, the lifecycle
 * events, the latest evaluations; then the assignments with their logged probabilities and draw (by arm), the shadow cycles
 * (both selections, agreement, unfamiliar coverage) and every evaluation (primary with its 95 % family-level interval,
 * guardrails, interim harm, replication, transfer, memory ablation).
 */
@Component({
  selector: 'app-ri-method-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Director comparison #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a routerLink="/research-studio/intelligence/method">Method learning</a></p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this comparison."
    />
    @if (state().data; as c) {
      @let s = c.summary;
      <section class="panel" aria-labelledby="ri-mc-h" data-testid="ri-mc-summary">
        <h3 id="ri-mc-h">
          {{ s.title || s.key }}
          <span
            class="pill"
            [class]="'pill tone-' + (phaseTone[s.phase] ?? 'muted')"
            data-testid="ri-mc-phase"
            >{{ words(s.phase) }}</span
          >
          @if (s.conclusion !== 'None') {
            <span class="pill" [class]="'pill tone-' + (conclusionTone[s.conclusion] ?? 'muted')">{{
              words(s.conclusion)
            }}</span>
          }
        </h3>
        <p
          [class]="c.registrationVerified ? 'small ok' : 'small bad'"
          role="status"
          data-testid="ri-mc-verified"
        >
          {{
            c.registrationVerified
              ? 'The registration reproduces its digest.'
              : 'The registration does NOT reproduce its digest: ' +
                (c.verificationProblem ?? 'mismatch') +
                ' — the comparison makes no claim.'
          }}
        </p>
        <dl class="kv">
          <dt>Arms</dt>
          <dd>
            incumbent {{ s.incumbentPolicyKey }} · challenger {{ s.challengerPolicyKey }} · simple
            rule
          </dd>
          <dt>Registration digest</dt>
          <dd>
            <code data-testid="ri-mc-digest">{{ s.registrationDigest }}</code>
          </dd>
          <dt>Lifecycle (UTC)</dt>
          <dd class="small">
            registered {{ s.registeredAtUtc }} · shadow {{ s.shadowStartedAtUtc ?? '—' }} · volume
            stated {{ s.volumeStatedAtUtc ?? '—' }} · assignment
            {{ s.assignmentStartedAtUtc ?? '—' }} · primary closed
            {{ s.primaryCohortClosedAtUtc ?? '—' }} · concluded
            {{ s.concludedAtUtc ?? '—' }}
          </dd>
          @if (s.retryOfComparisonId) {
            <dt>Retry of</dt>
            <dd>
              <a
                [routerLink]="[
                  '/research-studio/intelligence/method/comparisons',
                  s.retryOfComparisonId,
                ]"
                >comparison #{{ s.retryOfComparisonId }}</a
              >
              · fresh evidence after {{ s.freshEvidenceAfterUtc ?? '—' }} UTC
            </dd>
          }
          <dt>Shadow cycles</dt>
          <dd>{{ c.shadowCycles }}</dd>
          <dt>Decisions</dt>
          <dd>
            <a
              [routerLink]="['/research-studio/intelligence/method/decisions']"
              [queryParams]="{ comparisonId: s.id }"
              >decisions of this comparison</a
            >
          </dd>
        </dl>
        @if (c.assignments.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Families per arm">
            <table class="tbl" data-testid="ri-mc-arms">
              <caption>
                Families per arm and cohort
              </caption>
              <thead>
                <tr>
                  <th scope="col">Arm</th>
                  <th scope="col">Cohort</th>
                  <th scope="col">Eligible</th>
                  <th scope="col">Ineligible</th>
                </tr>
              </thead>
              <tbody>
                @for (a of c.assignments; track a.arm + a.cohort) {
                  <tr>
                    <th scope="row">{{ words(a.arm) }}</th>
                    <td>{{ a.cohort }}</td>
                    <td>{{ a.eligible }}</td>
                    <td>{{ a.ineligible }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (volume().length) {
          <details>
            <summary>Volume statement (frozen before allocation)</summary>
            <dl class="kv" data-testid="ri-mc-volume">
              @for (v of volume(); track v.key) {
                <dt>{{ v.key }}</dt>
                <dd>
                  <code class="clip">{{ v.value }}</code>
                </dd>
              }
            </dl>
          </details>
        }
        @if (conclusion().length) {
          <dl class="kv" data-testid="ri-mc-conclusion">
            @for (v of conclusion(); track v.key) {
              <dt>{{ v.key }}</dt>
              <dd>
                <code class="clip">{{ v.value }}</code>
              </dd>
            }
          </dl>
        }
        @if (c.events.length) {
          <h4>Events</h4>
          <ol class="plain" data-testid="ri-mc-events">
            @for (e of c.events; track e.id) {
              <li class="small">
                <span class="pill">{{ e.kind }}</span> {{ e.summary }}
                <span class="muted">{{ e.atUtc }} UTC</span>
              </li>
            }
          </ol>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mc-ev-h">
        <h3 id="ri-mc-ev-h">Evaluations</h3>
        <label class="small">
          Kind
          <select
            class="input"
            [(ngModel)]="evalKind"
            (ngModelChange)="loadEvaluations()"
            aria-label="Evaluation kind"
            data-testid="ri-mc-eval-kind"
          >
            <option value="">Any</option>
            @for (k of evalKinds; track k) {
              <option [value]="k">{{ words(k) }}</option>
            }
          </select>
        </label>
        <app-rs-panel-state
          [state]="evaluations()"
          (retry)="loadEvaluations()"
          emptyText="No evaluation yet."
        />
        @if (evaluations().data?.data?.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Evaluations">
            <table class="tbl" data-testid="ri-mc-evaluations">
              <caption class="sr-only">
                Evaluations · rates are durable resolutions per 100 research budget units
              </caption>
              <thead>
                <tr>
                  <th scope="col">Evaluation</th>
                  <th scope="col">Families (incumbent · challenger)</th>
                  <th scope="col">Rate (incumbent · challenger)</th>
                  <th scope="col">Improvement (95 % CI)</th>
                  <th scope="col">Guardrails</th>
                  <th scope="col">Verdict</th>
                </tr>
              </thead>
              <tbody>
                @for (e of evaluations().data!.data; track e.id) {
                  <tr [attr.data-testid]="'ri-mc-eval-' + e.id">
                    <th scope="row">
                      {{ words(e.kind) }}
                      <span class="small muted">{{ e.evaluatedAtUtc }} UTC</span>
                    </th>
                    <td>{{ e.incumbentFamilies }} · {{ e.challengerFamilies }}</td>
                    <td>{{ num(e.incumbentRate, 3) }} · {{ num(e.challengerRate, 3) }}</td>
                    <td>{{ pct(e.improvement) }} ({{ pct(e.ciLower) }} … {{ pct(e.ciUpper) }})</td>
                    <td>
                      <span
                        class="pill"
                        [class.tone-ok]="e.guardrailsHeld"
                        [class.tone-bad]="!e.guardrailsHeld"
                        >{{ e.guardrailsHeld ? 'held' : 'breached' }}</span
                      >
                    </td>
                    <td class="small">{{ e.verdict }} — {{ e.reason }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mc-as-h">
        <h3 id="ri-mc-as-h">Assignments</h3>
        <label class="small">
          Arm
          <select
            class="input"
            [(ngModel)]="arm"
            (ngModelChange)="loadAssignments()"
            aria-label="Arm"
            data-testid="ri-mc-arm"
          >
            <option value="">Every arm</option>
            @for (a of arms; track a) {
              <option [value]="a">{{ words(a) }}</option>
            }
          </select>
        </label>
        <app-rs-panel-state
          [state]="assignments()"
          (retry)="loadAssignments()"
          emptyText="No partition assigned yet."
        />
        @if (assignments().data?.data?.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Assignments">
            <table class="tbl" data-testid="ri-mc-assignments">
              <caption class="sr-only">
                One row per partition: the arm drawn, its logged probability, and whether it is
                eligible
              </caption>
              <thead>
                <tr>
                  <th scope="col">Partition</th>
                  <th scope="col">Arm · probability</th>
                  <th scope="col">Logged probabilities · draw</th>
                  <th scope="col">Eligibility</th>
                  <th scope="col">Members</th>
                </tr>
              </thead>
              <tbody>
                @for (a of assignments().data!.data; track a.id) {
                  <tr [attr.data-testid]="'ri-mc-assignment-' + a.id">
                    <th scope="row">
                      {{ a.partitionKey }}
                      <span class="small muted">{{ a.cohort }} · {{ a.stratum }}</span>
                    </th>
                    <td>{{ words(a.arm) }} · {{ num(a.probability, 3) }}</td>
                    <td class="small">
                      @for (p of probs(a); track p.arm) {
                        {{ p.arm }} {{ num(p.p, 3) }}{{ $last ? '' : ', ' }}
                      }
                      · draw {{ num(a.draw, 4) }}
                    </td>
                    <td>
                      {{ a.eligibility }}{{ a.ineligibleReason ? ' — ' + a.ineligibleReason : '' }}
                      @if (a.heldOutMechanism || a.heldOutInstrument || a.laterPeriod) {
                        <div class="small">
                          transfer: {{ a.heldOutMechanism ? 'held-out mechanism ' : ''
                          }}{{ a.heldOutInstrument ? 'held-out instrument ' : ''
                          }}{{ a.laterPeriod ? 'later period' : '' }}
                        </div>
                      }
                    </td>
                    <td class="small">{{ a.members.join(', ') }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="panel" aria-labelledby="ri-mc-sh-h">
        <h3 id="ri-mc-sh-h">Shadow cycles</h3>
        <app-rs-panel-state
          [state]="cycles()"
          (retry)="loadCycles()"
          emptyText="No shadow cycle yet."
        />
        @if (cycles().data?.data?.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Shadow cycles">
            <table class="tbl" data-testid="ri-mc-cycles">
              <caption class="sr-only">
                The frozen incumbent and the challenger ranked on the same candidates and capacity
              </caption>
              <thead>
                <tr>
                  <th scope="col">Cycle</th>
                  <th scope="col">Candidates</th>
                  <th scope="col">Selected (incumbent · challenger)</th>
                  <th scope="col">Predicted value</th>
                  <th scope="col">Unfamiliar funded (of eligible)</th>
                  <th scope="col">Agreement</th>
                </tr>
              </thead>
              <tbody>
                @for (y of cycles().data!.data; track y.id) {
                  <tr [attr.data-testid]="'ri-mc-cycle-' + y.id">
                    <th scope="row">
                      {{ y.cycleKey }} <code class="small">{{ y.queueDigest.slice(0, 10) }}</code>
                    </th>
                    <td>{{ y.candidates }}</td>
                    <td class="small">
                      {{ y.incumbentSelected.join(', ') || '—' }} ·
                      {{ y.challengerSelected.join(', ') || '—' }}
                    </td>
                    <td>
                      {{ num(y.incumbentPredictedValue, 3) }} ·
                      {{ num(y.challengerPredictedValue, 3) }}
                    </td>
                    <td>
                      {{ y.incumbentUnfamiliarFunded }} · {{ y.challengerUnfamiliarFunded }} (of
                      {{ y.unfamiliarEligible }})
                    </td>
                    <td>{{ pct(y.agreement) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
})
export class RiMethodComparisonPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly phaseTone = PHASE_TONE;
  readonly conclusionTone = CONCLUSION_TONE;
  readonly arms = POLICY_ARMS;
  readonly evalKinds = EVALUATION_KINDS;
  arm = '';
  evalKind = '';
  readonly id = signal(0);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PolicyComparison>>(IDLE);
  readonly assignments = signal<PanelState<PagedData<PolicyAssignment>>>(LOADING);
  readonly cycles = signal<PanelState<PagedData<PolicyShadowCycle>>>(LOADING);
  readonly evaluations = signal<PanelState<PagedData<PolicyEvaluation>>>(LOADING);
  readonly volume = computed(() => rowsOf(this.state().data?.volumeStatement));
  readonly conclusion = computed(() => rowsOf(this.state().data?.conclusion));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('method').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  probs(a: PolicyAssignment) {
    return armProbabilities(a.probabilities);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such comparison id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.comparison(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The comparison could not be read.');
        this.state.set(s);
        if (s.data) {
          this.loadAssignments(quiet);
          this.loadCycles(quiet);
          this.loadEvaluations(quiet);
        }
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The comparison could not be read.'));
      },
    });
  }

  private paged<T>(set: (s: PanelState<PagedData<T>>) => void, what: string) {
    return {
      next: (r: ResponseData<PagedData<T>>) =>
        set(envelopeState(r, `The engine refused the ${what}.`, (d) => !d?.data?.length)),
      error: (e: unknown) => set(failureState(e, `Could not load the ${what}.`)),
    };
  }

  loadAssignments(quiet = false): void {
    if (!quiet) this.assignments.set(LOADING);
    this.api
      .assignments(this.id(), this.arm || null)
      .subscribe(this.paged<PolicyAssignment>((s) => this.assignments.set(s), 'assignments'));
  }

  loadCycles(quiet = false): void {
    if (!quiet) this.cycles.set(LOADING);
    this.api
      .shadowCycles(this.id())
      .subscribe(this.paged<PolicyShadowCycle>((s) => this.cycles.set(s), 'shadow cycles'));
  }

  loadEvaluations(quiet = false): void {
    if (!quiet) this.evaluations.set(LOADING);
    this.api
      .evaluations(this.id(), this.evalKind || null)
      .subscribe(this.paged<PolicyEvaluation>((s) => this.evaluations.set(s), 'evaluations'));
  }
}
