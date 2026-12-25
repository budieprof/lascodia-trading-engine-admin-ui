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
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  shortSha,
  utcStamp,
  verdictState,
  type RkCrumb,
  type RkKpi,
  type RkTimelineItem,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  RiDocFactsComponent,
  RiPagerComponent,
  RiRailComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { armProbabilities, num, pct, words } from '../../model/ri-method';
import { riState } from '../../model/ri-states';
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

const SUB_PAGE = 50;
const RATE_UNIT = 'durable resolutions per 100 research budget units';

/**
 * One Director comparison (`GET method-learning/comparisons/{id}`, intel.read; L3): leads with whether the challenger
 * beats the incumbent (the latest evaluation's improvement and 95 % CI, both rates WITH their unit, guardrails, agreement)
 * and whether the claim can be trusted (the registration re-verified against its SHA-256 — a mismatch INVALIDATES the
 * comparison: "makes no claim"); the lifecycle as a timeline with the events; every evaluation (by kind, with its document);
 * the arms and cohorts; the assignments with their logged probabilities and draw (by arm, paged with totals) and the shadow
 * cycles (both selections, agreement, unfamiliar coverage, paged). The rail holds the registration document, the volume
 * statement frozen before allocation, the conclusion and the latest evaluations the record carries. Read only.
 */
@Component({
  selector: 'app-ri-method-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRailComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .cell-sub {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      details.doc > summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .m0 {
        margin: 0;
      }
      .h4 {
        margin: 10px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .w-text {
        min-width: 200px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the comparison…" />
        <rk-skeleton shape="table" [count]="4" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell
        [eyebrow]="'Director comparison #' + id()"
        [title]="'Director comparison #' + id()"
        [trail]="baseTrail()"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          emptyText="The engine returned nothing for this comparison."
          (retry)="load()"
        />
      </rk-page-shell>
    }
    @if (state().data; as c) {
      @let s = c.summary;
      <rk-page-shell
        [eyebrow]="'Director comparison #' + s.id + ' · ' + s.key"
        [title]="s.title || s.key"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="Challenger against incumbent"
        [asOf]="readAt()"
        [source]="kpiSource()"
        [rail]="true"
        testId="ri-mc-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-mc-phase"><rk-chip [state]="chip('phase', s.phase)" /></span>
          <rk-chip [state]="chip('comparisonConclusion', s.conclusion)" />
          <rk-chip
            [tone]="c.registrationVerified ? 'ok' : 'bad'"
            [label]="c.registrationVerified ? 'Registration verified' : 'Registration NOT verified'"
          />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
          <a
            class="btn btn-sm"
            [routerLink]="[intel, 'method', 'decisions']"
            [queryParams]="{ comparisonId: s.id }"
            >Decisions of this comparison</a
          >
        </ng-container>
        <p rkLede class="lede">
          Incumbent <code>{{ s.incumbentPolicyKey }}</code> against challenger
          <code>{{ s.challengerPolicyKey }}</code> and the simple rule, on the registered protocol.
          The comparison runs and concludes on its own; nothing here waits for you.
        </p>
        <ng-container rkNotice>
          <p
            class="notice"
            [class]="c.registrationVerified ? 'notice notice--ok' : 'notice notice--bad'"
            role="status"
            data-testid="ri-mc-verified"
          >
            <span>{{
              c.registrationVerified
                ? 'The registration reproduces its digest.'
                : 'The registration does NOT reproduce its digest: ' +
                  (c.verificationProblem ?? 'mismatch') +
                  ' — the comparison makes no claim.'
            }}</span>
          </p>
        </ng-container>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />

        <rk-section
          title="Lifecycle"
          hint="Registered → shadow → volume stated → assignment → primary cohort closed → concluded, with every event."
          testId="ri-mc-events"
        >
          <rk-timeline [items]="lifecycle()" emptyText="Nothing recorded yet." />
        </rk-section>

        <rk-section
          title="Evaluations"
          [count]="evaluations().data?.pager?.totalItemCount ?? null"
          countNoun="evaluations"
          [hint]="
            'Rates are ' + rateUnit + '; the improvement carries its 95 % family-level interval.'
          "
          [flush]="!!evaluations().data?.data?.length"
        >
          <label rkToolbar class="small">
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
          @if (evaluations().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" />
          } @else {
            <rk-state
              [panel]="evaluations()"
              (retry)="loadEvaluations()"
              emptyText="No evaluation yet. The worker evaluates at each phase."
            />
          }
          @if (evaluations().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Evaluations table">
              <table class="rk-table" data-testid="ri-mc-evaluations">
                <caption class="sr-only"> Evaluations; rates are {{ rateUnit }} </caption>
                <thead>
                  <tr>
                    <th scope="col">Evaluation</th>
                    <th scope="col">Evaluated (UTC)</th>
                    <th scope="col" class="num">Families I · C</th>
                    <th scope="col" class="num">Rate I · C (per 100 units)</th>
                    <th scope="col" class="num">Improvement (95 % CI)</th>
                    <th scope="col">Guardrails</th>
                    <th scope="col" class="w-text">Verdict</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of evaluations().data!.data; track e.id) {
                    <tr [attr.data-testid]="'ri-mc-eval-' + e.id">
                      <th scope="row">{{ words(e.kind) }}</th>
                      <td class="num">{{ stamp(e.evaluatedAtUtc) }}</td>
                      <td class="num">{{ e.incumbentFamilies }} · {{ e.challengerFamilies }}</td>
                      <td class="num"
                        >{{ num(e.incumbentRate, 3) }} · {{ num(e.challengerRate, 3) }}</td
                      >
                      <td class="num">
                        {{ pct(e.improvement) }}
                        <span class="cell-sub">{{ pct(e.ciLower) }} … {{ pct(e.ciUpper) }}</span>
                      </td>
                      <td>
                        <rk-chip
                          [tone]="e.guardrailsHeld ? 'ok' : 'bad'"
                          [label]="e.guardrailsHeld ? 'held' : 'breached'"
                          size="sm"
                        />
                      </td>
                      <td>
                        <rk-chip [state]="verdict(e.verdict)" size="sm" />
                        <span class="cell-sub">{{ e.reason }}</span>
                        <details class="doc">
                          <summary
                            >Document · inputs {{ sha(e.inputsDigest) }} ·
                            {{ e.ruleVersion }}</summary
                          >
                          <app-ri-doc-facts
                            [doc]="e.document"
                            [columns]="2"
                            emptyText="No document recorded."
                            rawLabel="As recorded (evaluation document)"
                          />
                        </details>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>

        <rk-section
          title="Arms and cohorts"
          [count]="c.assignments.length"
          countNoun="arm × cohort rows"
          [flush]="c.assignments.length > 0"
        >
          @if (c.assignments.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Families per arm table"
            >
              <table class="rk-table" data-testid="ri-mc-arms">
                <caption class="sr-only"> Families per arm and cohort </caption>
                <thead>
                  <tr>
                    <th scope="col">Arm</th>
                    <th scope="col">Cohort</th>
                    <th scope="col" class="num">Eligible families</th>
                    <th scope="col" class="num">Ineligible families</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of c.assignments; track a.arm + a.cohort) {
                    <tr>
                      <th scope="row">{{ words(a.arm) }}</th>
                      <td>{{ a.cohort }}</td>
                      <td class="num">{{ a.eligible }}</td>
                      <td class="num">{{ a.ineligible }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="m0 muted">No family assigned to an arm yet.</p>
          }
        </rk-section>

        <rk-section
          title="Assignments"
          [count]="assignments().data?.pager?.totalItemCount ?? null"
          countNoun="partitions"
          hint="One row per partition: the arm drawn, its logged probability and draw, and whether it is eligible."
          [flush]="!!assignments().data?.data?.length"
        >
          <label rkToolbar class="small">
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
          @if (assignments().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" />
          } @else {
            <rk-state
              [panel]="assignments()"
              (retry)="loadAssignments()"
              emptyText="No partition assigned yet."
            />
          }
          @if (assignments().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Assignments table">
              <table class="rk-table" data-testid="ri-mc-assignments">
                <caption class="sr-only"> Assignments by partition </caption>
                <thead>
                  <tr>
                    <th scope="col">Partition</th>
                    <th scope="col">Arm · probability</th>
                    <th scope="col">Logged probabilities · draw</th>
                    <th scope="col">Eligibility</th>
                    <th scope="col">Mechanism · market</th>
                    <th scope="col" class="num">Members</th>
                    <th scope="col">Assigned (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of assignments().data!.data; track a.id) {
                    <tr [attr.data-testid]="'ri-mc-assignment-' + a.id">
                      <th scope="row">
                        {{ a.partitionKey }}
                        <span class="cell-sub">{{ a.cohort }} · {{ a.stratum }}</span>
                      </th>
                      <td>{{ words(a.arm) }} · {{ num(a.probability, 3) }}</td>
                      <td>
                        @for (p of probs(a); track p.arm) {
                          {{ p.arm }} {{ num(p.p, 3) }}{{ $last ? '' : ', ' }}
                        }
                        · draw {{ num(a.draw, 4) }}
                      </td>
                      <td>
                        <rk-chip
                          [tone]="a.eligibility === 'Eligible' ? 'ok' : 'neutral'"
                          [label]="a.eligibility"
                          size="sm"
                        />
                        @if (a.ineligibleReason) {
                          <span class="cell-sub">{{ a.ineligibleReason }}</span>
                        }
                        @if (a.heldOutMechanism || a.heldOutInstrument || a.laterPeriod) {
                          <span class="cell-sub"
                            >transfer: {{ a.heldOutMechanism ? 'held-out mechanism ' : ''
                            }}{{ a.heldOutInstrument ? 'held-out instrument ' : ''
                            }}{{ a.laterPeriod ? 'later period' : '' }}</span
                          >
                        }
                      </td>
                      <td>{{ a.mechanism }} · {{ a.market }}</td>
                      <td class="num">
                        <details class="doc">
                          <summary>{{ a.members.length }}</summary>
                          {{ a.members.join(', ') }}
                        </details>
                      </td>
                      <td class="num">{{ stamp(a.assignedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <app-ri-pager
              [page]="assignPage()"
              [size]="subPage"
              [shown]="assignments().data!.data.length"
              [total]="assignments().data!.pager.totalItemCount"
              label="Assignment pages"
              (go)="loadAssignments(false, $event)"
            />
          }
        </rk-section>

        <rk-section
          title="Shadow cycles"
          [count]="cycles().data?.pager?.totalItemCount ?? c.shadowCycles"
          countNoun="cycles"
          hint="The frozen incumbent and the challenger ranked on the same candidates and capacity."
          [flush]="!!cycles().data?.data?.length"
        >
          @if (cycles().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" />
          } @else {
            <rk-state [panel]="cycles()" (retry)="loadCycles()" emptyText="No shadow cycle yet." />
          }
          @if (cycles().data?.data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Shadow cycles table">
              <table class="rk-table" data-testid="ri-mc-cycles">
                <caption class="sr-only"> Shadow cycles </caption>
                <thead>
                  <tr>
                    <th scope="col">Cycle</th>
                    <th scope="col" class="num">Candidates</th>
                    <th scope="col">Selected I · C</th>
                    <th scope="col" class="num">Predicted value I · C</th>
                    <th scope="col" class="num">Unfamiliar funded I · C (of eligible)</th>
                    <th scope="col" class="num">Agreement</th>
                    <th scope="col">Recorded (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (y of cycles().data!.data; track y.id) {
                    <tr [attr.data-testid]="'ri-mc-cycle-' + y.id">
                      <th scope="row">
                        {{ y.cycleKey }}
                        <span class="cell-sub"
                          ><code>{{ sha(y.queueDigest) }}</code></span
                        >
                      </th>
                      <td class="num">{{ y.candidates }}</td>
                      <td>
                        <details class="doc">
                          <summary>
                            {{ y.incumbentSelected.length }} · {{ y.challengerSelected.length }}
                          </summary>
                          incumbent {{ y.incumbentSelected.join(', ') || '—' }}; challenger
                          {{ y.challengerSelected.join(', ') || '—' }}
                        </details>
                      </td>
                      <td class="num">
                        {{ num(y.incumbentPredictedValue, 3) }} ·
                        {{ num(y.challengerPredictedValue, 3) }}
                      </td>
                      <td class="num">
                        {{ y.incumbentUnfamiliarFunded }} · {{ y.challengerUnfamiliarFunded }} (of
                        {{ y.unfamiliarEligible }})
                      </td>
                      <td class="num">{{ pct(y.agreement) }}</td>
                      <td class="num">{{ stamp(y.recordedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <app-ri-pager
              [page]="cyclePage()"
              [size]="subPage"
              [shown]="cycles().data!.data.length"
              [total]="cycles().data!.pager.totalItemCount"
              label="Shadow cycle pages"
              (go)="loadCycles(false, $event)"
            />
          }
        </rk-section>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-mc"
          >
            <rk-section title="Registration">
              <p class="m0">
                Digest
                <code data-testid="ri-mc-digest" [attr.title]="s.registrationDigest">{{
                  sha(s.registrationDigest)
                }}</code>
              </p>
              <app-ri-doc-facts
                [doc]="c.registration"
                [columns]="1"
                emptyText="No registration document sent."
                rawLabel="As recorded (registration)"
              />
            </rk-section>
            <rk-section title="Volume statement" hint="Frozen before allocation.">
              <div data-testid="ri-mc-volume">
                <app-ri-doc-facts
                  [doc]="c.volumeStatement"
                  [columns]="1"
                  emptyText="Not stated yet."
                  rawLabel="As recorded (volume statement)"
                />
              </div>
            </rk-section>
            <rk-section title="Conclusion">
              <div data-testid="ri-mc-conclusion">
                <app-ri-doc-facts
                  [doc]="c.conclusion"
                  [columns]="1"
                  emptyText="Not concluded yet."
                  rawLabel="As recorded (conclusion)"
                />
              </div>
            </rk-section>
            @if (c.latestEvaluations.length) {
              <rk-section title="Latest evaluations" [count]="c.latestEvaluations.length">
                <ul class="m0" style="padding-left: 16px" data-testid="ri-mc-latest">
                  @for (e of c.latestEvaluations; track e.id) {
                    <li>
                      {{ words(e.kind) }}: {{ pct(e.improvement) }} ({{ pct(e.ciLower) }} …
                      {{ pct(e.ciUpper) }}) · {{ e.verdict }} ·
                      {{ stamp(e.evaluatedAtUtc) }}
                    </li>
                  }
                </ul>
              </rk-section>
            }
          </app-ri-rail>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiMethodComparisonPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly chip = riState;
  readonly arms = POLICY_ARMS;
  readonly evalKinds = EVALUATION_KINDS;
  readonly subPage = SUB_PAGE;
  readonly rateUnit = RATE_UNIT;
  arm = '';
  evalKind = '';
  readonly id = signal(0);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly assignPage = signal(1);
  readonly cyclePage = signal(1);
  readonly state = signal<PanelState<PolicyComparison>>(IDLE);
  readonly assignments = signal<PanelState<PagedData<PolicyAssignment>>>(LOADING);
  readonly cycles = signal<PanelState<PagedData<PolicyShadowCycle>>>(LOADING);
  readonly evaluations = signal<PanelState<PagedData<PolicyEvaluation>>>(LOADING);

  readonly baseTrail = computed<RkCrumb[]>(() =>
    riTrail([{ kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] }], {
      kind: 'comparison',
      label: `#${this.id()}`,
    }),
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const s = this.state().data?.summary;
    if (!s) return this.baseTrail();
    return riTrail(
      [
        { kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] },
        crumb('comparison', s.retryOfComparisonId, {
          label: `#${s.retryOfComparisonId} (retried)`,
        }),
      ],
      { kind: 'comparison', label: `#${s.id}` },
    );
  });

  /** The newest evaluation the record carries, else the newest listed. */
  readonly latest = computed<PolicyEvaluation | null>(() => {
    const pool = [
      ...(this.state().data?.latestEvaluations ?? []),
      ...(this.evaluations().data?.data ?? []),
    ];
    return (
      [...pool].sort(
        (a, b) => new Date(b.evaluatedAtUtc).getTime() - new Date(a.evaluatedAtUtc).getTime(),
      )[0] ?? null
    );
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.state().data;
    if (!c) return [];
    const e = this.latest();
    const cyc = this.cycles().data?.data?.[0] ?? null;
    return [
      {
        label: 'Improvement',
        value: e ? pct(e.improvement) : null,
        caption: e
          ? `95 % CI ${pct(e.ciLower)} … ${pct(e.ciUpper)} · ${words(e.kind)}`
          : 'no evaluation yet',
      },
      {
        label: 'Incumbent rate',
        value: e ? num(e.incumbentRate, 3) : null,
        unit: 'per 100 units',
        caption: 'durable resolutions per 100 budget units',
      },
      {
        label: 'Challenger rate',
        value: e ? num(e.challengerRate, 3) : null,
        unit: 'per 100 units',
        caption: 'durable resolutions per 100 budget units',
      },
      {
        label: 'Families',
        value: e ? `${e.incumbentFamilies} · ${e.challengerFamilies}` : null,
        caption: 'incumbent · challenger',
      },
      {
        label: 'Guardrails',
        value: e ? (e.guardrailsHeld ? 'held' : 'breached') : null,
        tone: e && !e.guardrailsHeld ? 'bad' : undefined,
        caption: e ? `as of the ${words(e.kind)} evaluation` : 'no evaluation yet',
      },
      { label: 'Shadow cycles', value: c.shadowCycles, caption: 'recorded' },
      {
        label: 'Agreement',
        value: cyc ? pct(cyc.agreement) : null,
        caption: cyc ? `latest cycle ${cyc.cycleKey}` : 'no cycle yet',
      },
    ];
  });

  readonly kpiSource = computed(() => {
    const e = this.latest();
    return e
      ? `latest evaluation ${utcStamp(e.evaluatedAtUtc)} · rule ${e.ruleVersion}`
      : 'engine comparison record';
  });

  readonly lifecycle = computed<RkTimelineItem[]>(() => {
    const c = this.state().data;
    if (!c) return [];
    const s = c.summary;
    const steps: [string, string | null][] = [
      ['Registered', s.registeredAtUtc],
      ['Shadow started', s.shadowStartedAtUtc],
      ['Volume stated', s.volumeStatedAtUtc],
      ['Assignment started', s.assignmentStartedAtUtc],
      ['Primary cohort closed', s.primaryCohortClosedAtUtc],
      ['Concluded', s.concludedAtUtc],
    ];
    const items: RkTimelineItem[] = steps.map(([title, at], i): RkTimelineItem => ({
      id: `step-${i}`,
      at,
      kind: 'Phase',
      title,
      tone: at ? 'ok' : 'neutral',
      detail: at ? null : 'not reached yet',
      // Engine gaps/ri: who registered it and why (null when the worker registered it).
      details:
        i === 0 && (s.registeredBy || s.registrationReason)
          ? [
              ...(s.registeredBy ? [`by ${s.registeredBy}`] : []),
              ...(s.registrationReason ? [`reason: ${s.registrationReason}`] : []),
            ]
          : undefined,
    }));
    for (const e of c.events)
      items.push({
        id: `ev-${e.id}`,
        at: e.atUtc,
        kind: words(e.kind),
        title: e.summary,
        tone: 'info',
        detail: e.eventKey,
      });
    // reached steps and events in time order; steps not reached yet stay last, in protocol order
    const reached = items.filter((x) => x.at);
    const open = items.filter((x) => !x.at);
    reached.sort((a, b) => new Date(a.at!).getTime() - new Date(b.at!).getTime());
    return [...reached, ...open];
  });

  readonly links = computed<RiRelated[]>(() => {
    const s = this.state().data?.summary;
    if (!s) return [];
    return relatedRows([
      { kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] },
      {
        kind: 'Decisions',
        label: 'Recorded decisions',
        route: [INTEL, 'method', 'decisions'],
        query: { comparisonId: s.id },
      },
      related('comparison', s.retryOfComparisonId, 'retried by this one'),
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const c = this.state().data;
    if (!c) return [];
    const out: RiHint[] = [];
    if (!c.registrationVerified)
      out.push({
        tone: 'bad',
        text: 'The registration does not reproduce its digest: the comparison makes no claim.',
      });
    const e = this.latest();
    if (e && !e.guardrailsHeld)
      out.push({ tone: 'bad', text: `Guardrails breached at the ${words(e.kind)} evaluation.` });
    if (e && e.ciLower !== null && e.ciUpper !== null && e.ciLower < 0 && e.ciUpper > 0)
      out.push({
        tone: 'warn',
        text: 'The 95 % interval spans zero: no improvement is established yet.',
      });
    if (c.summary.retryOfComparisonId && c.summary.freshEvidenceAfterUtc)
      out.push({
        tone: 'neutral',
        text: `A retry: only evidence after ${utcStamp(c.summary.freshEvidenceAfterUtc)} counts.`,
      });
    return out;
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const s = this.state().data?.summary;
    if (!s) return [];
    return [
      { key: 'record', label: `#${s.id}`, mono: true },
      { key: 'registered', label: utcStamp(s.registeredAtUtc) },
      { key: 'digest', label: shortSha(s.registrationDigest), mono: true },
    ];
  });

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

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  verdict(v: string) {
    return verdictState(v);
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
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.comparison(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The comparison could not be read.');
        if (quiet && this.state().data && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The comparison could not be read.');
          return;
        }
        this.refreshError.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
        if (s.data) {
          this.loadAssignments(quiet, this.assignPage());
          this.loadCycles(quiet, this.cyclePage());
          this.loadEvaluations(quiet);
        }
      },
      error: (e) => {
        this.loading.set(false);
        const s = failureState<PolicyComparison>(e, 'The comparison could not be read.');
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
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

  loadAssignments(quiet = false, page = 1): void {
    this.assignPage.set(page);
    if (!quiet || !this.assignments().data) this.assignments.set(LOADING);
    this.api
      .assignments(this.id(), this.arm || null, page)
      .subscribe(this.paged<PolicyAssignment>((s) => this.assignments.set(s), 'assignments'));
  }

  loadCycles(quiet = false, page = 1): void {
    this.cyclePage.set(page);
    if (!quiet || !this.cycles().data) this.cycles.set(LOADING);
    this.api
      .shadowCycles(this.id(), page)
      .subscribe(this.paged<PolicyShadowCycle>((s) => this.cycles.set(s), 'shadow cycles'));
  }

  loadEvaluations(quiet = false): void {
    if (!quiet || !this.evaluations().data) this.evaluations.set(LOADING);
    this.api
      .evaluations(this.id(), this.evalKind || null)
      .subscribe(this.paged<PolicyEvaluation>((s) => this.evaluations.set(s), 'evaluations'));
  }
}
