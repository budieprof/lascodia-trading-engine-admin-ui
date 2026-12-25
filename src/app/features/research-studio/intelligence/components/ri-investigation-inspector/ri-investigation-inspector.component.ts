import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  RkChipComponent,
  RkSectionComponent,
  duration,
  num,
  utcStamp,
  type RkTone,
} from '@shared/components/research-kit';

import type { PagedData } from '@core/api/api.types';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { RiPassViewComponent } from '../ri-pass-view/ri-pass-view.component';
import {
  DESIGN_STATUS_TONE,
  designDocument,
  entriesOf,
  nextDecision,
  passPairs,
  registerRow,
  registerVerdict,
  spendOf,
} from '../../model/ri-design';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import { BOUNDARY_OUTCOME_TONE, boundaryVerdict } from '../../model/ri-method';
import type { BoundaryCheck } from '../../types/ri-method.types';
import type { ResearchInvestigationDetail } from '../../types/ri.types';
import type {
  ResearchCriticPass,
  ResearchCriticResolution,
  ResearchDesign,
  ResearchDesignSummary,
  ResearchObjectionRegister,
} from '../../types/ri-design.types';

/**
 * Roadmap R1 — the investigation is inspectable: its ALTERNATIVES (the competing explanations, the latest design's rivals,
 * the decision it would change and the outcome → action table), its SPEND (the Director's forecast against what was spent,
 * and the design's own estimate), its UNRESOLVED OBJECTIONS and its NEXT DECISION, plus the Critic's passes with the
 * blind pass-1 reconstruction before the pass-2 challenge. Reads `designs/list`, `critic-passes/list` and
 * `critic-resolutions/list` for the investigation (intel.read; the engine hides a sealed or private one) and the engine's
 * objection register (`investigations/{id}/objections`, b7b089312): critiques, resolutions, design plans (with their
 * reference state) and a failed lookup (explicitly unresolved and blocking). The engine removes what the viewer may not
 * see BEFORE computing blocking / unresolved, so the panel is "objections visible to you" and never says "unblocked".
 */
@Component({
  selector: 'app-ri-investigation-inspector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PanelStateComponent,
    RiPassViewComponent,
    RkChipComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .next {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .next li {
        display: grid;
        grid-template-columns: 14px minmax(0, 1fr);
        gap: 6px;
        line-height: 1.45;
      }
      .next li::before {
        content: '›';
        color: var(--accent);
        font-weight: 700;
      }
      .rows {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .rows > li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline, var(--border));
      }
      .rows > li:first-child {
        border-top: 0;
        padding-top: 0;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        margin: 8px 0 4px;
      }
      .k:first-child {
        margin-top: 0;
      }
      .foot {
        margin: 8px 0 0;
        font-size: 12px;
      }
      .verdict {
        margin: 10px 14px;
      }
      .pad {
        padding: 0 14px;
      }
      .pad:empty {
        display: none;
      }
      details.pass {
        border-top: 1px solid var(--rk-hairline, var(--border));
        padding: 6px 0;
      }
      details.pass > summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        font-size: 13px;
        color: var(--text-primary);
        list-style: none;
      }
      details.pass > summary::-webkit-details-marker {
        display: none;
      }
      details.pass > summary::before {
        content: '▸';
        color: var(--text-secondary);
        font-size: 11px;
        width: 10px;
      }
      details.pass[open] > summary::before {
        content: '▾';
      }
      details.pass > :not(summary) {
        margin-top: 6px;
      }
      .iter {
        margin-bottom: 4px;
      }
      .estimate {
        margin: 0;
      }
    `,
  ],
  template: `
    <div class="pair">
      <rk-section
        title="Next decision"
        testId="ri-insp-next"
        hint="In the engine's words, from what is open now."
      >
        <ul class="next">
          @for (n of next(); track $index) {
            <li>{{ n }}</li>
          }
        </ul>
      </rk-section>
      <rk-section
        title="Decision boundary"
        testId="ri-insp-boundary"
        [count]="boundaryRows().length"
        countNoun="checks"
        hint="The rechecks before each irreversible step of this question (a holdout confirmation, a candidate handoff)."
      >
        <a rkToolbar class="small" routerLink="/research-studio/intelligence/boundary-checks"
          >Every boundary check</a
        >
        <app-rs-panel-state
          [state]="boundary()"
          (retry)="loadBoundary()"
          emptyText="No boundary check for this question."
        />
        @if (boundaryRows().length) {
          <ul class="rows">
            @for (b of boundaryRows(); track b.id) {
              <li [attr.data-testid]="'ri-insp-boundary-' + b.id">
                <span class="pill" [class]="'pill tone-' + (boundaryTone[b.outcome] ?? 'muted')">{{
                  b.outcome
                }}</span>
                <a [routerLink]="['/research-studio/intelligence/boundary-checks', b.id]"
                  >{{ b.boundary }} #{{ b.id }}</a
                >
                <span class="small muted">{{ boundaryVerdict(b) }}</span>
              </li>
            }
          </ul>
        } @else if (boundary().status === 'ready') {
          <p class="small muted" data-testid="ri-insp-boundary-none">
            No boundary check for this question yet.
          </p>
        }
      </rk-section>
    </div>

    <rk-section
      title="Objections visible to you"
      testId="ri-insp-register"
      [count]="rows().length"
      countNoun="entries"
      [tone]="registerState().data?.blocking ? 'bad' : null"
      hint="The engine's objection register, limited to the research you may see: objections on sealed or private research are left out of the list and of the verdict."
      [flush]="rows().length > 0"
    >
      <div [class.pad]="rows().length > 0">
        <app-rs-panel-state [state]="registerState()" (retry)="loadRegister()" />
      </div>
      @if (registerState().data; as reg) {
        @if (verdict(); as v) {
          <p
            class="notice verdict"
            [class]="'notice verdict notice--' + v.tone"
            role="status"
            data-testid="ri-insp-register-verdict"
          >
            <span>{{ v.text }}</span>
            <span class="small muted">evaluated {{ reg.evaluatedAtUtc }} (UTC)</span>
          </p>
        }
        @if (rows().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Objection register">
            <table class="tbl" data-testid="ri-insp-register-table">
              <caption class="sr-only"> Objection register entries visible to you </caption>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">State</th>
                  <th scope="col">Objection</th>
                  <th scope="col">Settled by</th>
                  <th scope="col">Cheapest check</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.key) {
                  <tr [attr.data-testid]="'ri-insp-register-' + r.key">
                    <td>
                      @if (r.route) {
                        <a [routerLink]="r.route">{{ r.source }}</a>
                      } @else {
                        {{ r.source }}
                      }
                      <div class="small muted">{{ r.kind }}</div>
                      @if (r.severity) {
                        <div
                          class="small"
                          [attr.data-testid]="'ri-insp-register-severity-' + r.key"
                        >
                          severity {{ r.severity }}
                        </div>
                      }
                    </td>
                    <td>
                      <span class="pill" [class]="'pill tone-' + r.tone">{{ r.state }}</span>
                      @if (r.blocking) {
                        <span class="pill tone-bad">blocking</span>
                      }
                      @if (r.referenceState) {
                        <div class="small" [attr.data-testid]="'ri-insp-register-ref-' + r.key">
                          references {{ r.referenceState }}
                        </div>
                      }
                    </td>
                    <td>
                      @if (r.lookupFailed) {
                        <strong>The register could not be evaluated:</strong>
                      }
                      {{ r.summary }}
                      @if (r.claim) {
                        <div class="small muted">Disputes: {{ r.claim }}</div>
                      }
                    </td>
                    <td class="small">{{ r.settlingEvidence ?? '—' }}</td>
                    <td class="small">{{ r.cheapestCheck ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (registerState().data?.severityScale?.length) {
            <p class="small muted" data-testid="ri-insp-severity-scale">
              Severity ({{ registerState().data!.severityScaleVersion }}):
              @for (l of registerState().data!.severityScale!; track l.value; let last = $last) {
                <span [title]="l.meaning">{{ l.value }} {{ l.label }}</span
                >{{ last ? '' : ' · ' }}
              }
              — severity orders objections; blocking and reversing decide.
            </p>
          }
        }
      }
    </rk-section>

    <div class="pair">
      <rk-section
        title="Alternatives"
        testId="ri-insp-alternatives"
        hint="Competing explanations, the latest design's rivals and what each outcome does."
      >
        @if (competing().length) {
          <p class="k">Competing explanations</p>
          <ul class="rows">
            @for (c of competing(); track c.key) {
              <li class="small">{{ c.value }}</li>
            }
          </ul>
        }
        <app-rs-panel-state
          [state]="designs()"
          (retry)="load()"
          emptyText="No design record for this investigation."
        />
        @if (designs().data?.data?.length) {
          <p class="k">Designs</p>
          <ul class="rows">
            @for (d of designs().data!.data; track d.id) {
              <li [attr.data-testid]="'ri-insp-design-' + d.id">
                <a [routerLink]="['/research-studio/intelligence/designs', d.id]"
                  >Design #{{ d.id }} {{ d.title }}</a
                >
                <span class="pill" [class]="'pill tone-' + (tone[d.status] ?? 'muted')">{{
                  d.status
                }}</span>
                <span class="small muted"
                  >{{ d.rivalCount }} rival(s) · {{ d.distinctActions }} distinct action(s)</span
                >
              </li>
            }
          </ul>
        }
        @if (latestDoc(); as doc) {
          @if (doc.rivals?.length) {
            <p class="k">Latest design: rivals</p>
            <ul class="rows" data-testid="ri-insp-rivals">
              @for (r of doc.rivals!; track $index) {
                <li class="small">
                  {{ r.explanation
                  }}{{
                    r.predictionIfMechanismAbsent
                      ? ' — predicts: ' + r.predictionIfMechanismAbsent
                      : ''
                  }}
                </li>
              }
            </ul>
          }
          @if (doc.rule?.outcomes?.length) {
            <p class="k">What each outcome does</p>
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Outcome to action">
              <table class="tbl" data-testid="ri-insp-outcomes">
                <caption class="sr-only"> Outcome to action </caption>
                <thead>
                  <tr>
                    <th scope="col">If</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of doc.rule!.outcomes!; track $index) {
                    <tr>
                      <td>{{ o.if }}</td>
                      <td>{{ o.action }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </rk-section>

      <rk-section
        title="Spend"
        testId="ri-insp-spend"
        hint="The design's own estimate. The Director's forecast against what was spent, per ranking, is under Director's forecasts."
      >
        @if (latest(); as l) {
          <p class="estimate" data-testid="ri-insp-design-estimate">
            Design #{{ l.summary.id }} estimate:
            <strong>{{ l.computeSecondsEstimate }} s</strong> compute ({{
              dur(l.computeSecondsEstimate)
            }}) · <strong>{{ num(l.tokensEstimate) }}</strong> LLM tokens ·
            <strong>{{ l.exposureBucketsEstimate }}</strong> exposure bucket(s).
          </p>
        } @else {
          <p class="small muted estimate">No design estimate on record.</p>
        }
        @if (spend().length) {
          <p class="k">Settled so far</p>
          <ul class="rows">
            @for (s of spend(); track s.forecastId) {
              <li class="small" [attr.data-testid]="'ri-insp-spend-' + s.forecastId">
                <span>Forecast #{{ s.forecastId }}</span>
                <rk-chip
                  [tone]="s.actual.computeSeconds === null ? 'neutral' : 'info'"
                  size="sm"
                  [label]="
                    s.actual.computeSeconds === null
                      ? 'not settled'
                      : dur(s.actual.computeSeconds) + ' of ' + dur(s.forecast.computeSeconds)
                  "
                />
              </li>
            }
          </ul>
        } @else {
          <p class="small muted"
            >No Director forecast yet: nothing forecast, nothing spent on record.</p
          >
        }
      </rk-section>
    </div>

    <rk-section
      title="Critic passes"
      testId="ri-insp-critic"
      [count]="passes().data?.data?.length ?? null"
      countNoun="passes"
      hint="Per iteration the blind reconstruction (pass 1) comes first, then the challenge (pass 2). Open a pass for what it was shown, withheld and concluded."
    >
      <a
        rkToolbar
        class="small"
        routerLink="/research-studio/intelligence/design"
        [queryParams]="{ investigationId: detail().investigation.id }"
        >All design and critique records</a
      >
      <app-rs-panel-state
        [state]="passes()"
        (retry)="load()"
        emptyText="No Critic pass for this investigation."
      />
      @for (pair of pairs(); track pair.iteration) {
        <div class="iter" [attr.data-testid]="'ri-insp-iteration-' + pair.iteration">
          <p class="k">Iteration {{ pair.iteration }}</p>
          @if (pair.blind; as b) {
            <details class="pass">
              <summary>
                <strong>Pass 1 — blind reconstruction #{{ b.id }}</strong>
                <rk-chip [tone]="passTone(b.status)" [label]="b.status" size="sm" />
                <span class="small muted">{{ stamp(b.recordedAtUtc ?? b.createdAtUtc) }}</span>
              </summary>
              <app-ri-pass-view [pass]="b" />
            </details>
          } @else {
            <p class="small warn">No blind pass recorded for this iteration.</p>
          }
          @if (pair.challenge; as c) {
            <details class="pass">
              <summary>
                <strong>Pass 2 — challenge #{{ c.id }}</strong>
                <rk-chip [tone]="passTone(c.status)" [label]="c.status" size="sm" />
                <span class="small muted">{{
                  c.agreesWithRecommendation === false
                    ? 'disagrees with the recommendation'
                    : c.agreesWithRecommendation
                      ? 'agrees with the recommendation'
                      : ''
                }}</span>
              </summary>
              <app-ri-pass-view [pass]="c" />
            </details>
          }
        </div>
      }
    </rk-section>
  `,
})
export class RiInvestigationInspectorComponent implements OnChanges {
  private readonly api = inject(RiDesignApiService);
  private readonly methodApi = inject(RiMethodApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly detail = input.required<ResearchInvestigationDetail>();
  readonly tone = DESIGN_STATUS_TONE;
  readonly dur = duration;
  readonly num = num;
  readonly stamp = utcStamp;
  passTone(status: string): RkTone {
    return status === 'Recorded' ? 'ok' : status === 'Failed' ? 'bad' : 'neutral';
  }

  readonly designs = signal<PanelState<PagedData<ResearchDesignSummary>>>(LOADING);
  readonly passes = signal<PanelState<PagedData<ResearchCriticPass>>>(LOADING);
  readonly resolutions = signal<PanelState<PagedData<ResearchCriticResolution>>>(LOADING);
  readonly latest = signal<ResearchDesign | null>(null);
  readonly registerState = signal<PanelState<ResearchObjectionRegister>>(LOADING);
  readonly boundary = signal<PanelState<PagedData<BoundaryCheck>>>(LOADING);
  readonly boundaryTone = BOUNDARY_OUTCOME_TONE;
  readonly boundaryVerdict = boundaryVerdict;
  /**
   * The boundary checks of THIS investigation's question, filtered by the engine (`boundary-checks/list?investigationId=`,
   * feat/ri 16180fd31); checks the viewer may not see are removed by the engine before counting.
   */
  readonly boundaryRows = computed(() => this.boundary().data?.data ?? []);
  private lastFor: number | null = null;
  private alive = true;

  readonly competing = computed(() => entriesOf(this.detail().investigation.competingExplanations));
  readonly latestDoc = computed(() => designDocument(this.latest()));
  readonly spend = computed(() => spendOf(this.detail().forecasts));
  readonly pairs = computed(() => passPairs(this.passes().data?.data ?? []));
  readonly latestResolution = computed(
    () => [...(this.resolutions().data?.data ?? [])].sort((a, b) => b.id - a.id)[0] ?? null,
  );
  readonly rows = computed(() =>
    (Array.isArray(this.registerState().data?.entries)
      ? this.registerState().data!.entries
      : []
    ).map((e, i) => registerRow(e, i)),
  );
  readonly verdict = computed(() => {
    const r = this.registerState().data;
    return r ? registerVerdict(r) : null;
  });
  readonly next = computed(() =>
    nextDecision(
      this.detail().investigation.decision,
      this.designs().data?.data ?? [],
      this.latestResolution(),
      this.registerState().data,
    ),
  );

  constructor() {
    this.destroyRef.onDestroy(() => (this.alive = false));
  }

  ngOnChanges(): void {
    // The page hands a new detail object on every re-read (push, poll, refresh): re-read the RI-9 records with it.
    this.load(this.lastFor === this.detail().investigation.id);
  }

  load(quiet = false): void {
    const investigationId = this.detail().investigation.id;
    this.lastFor = investigationId;
    if (!quiet) {
      this.designs.set(LOADING);
      this.passes.set(LOADING);
      this.resolutions.set(LOADING);
      this.registerState.set(LOADING);
    }
    this.loadRegister();
    this.loadBoundary();
    const empty = (d: PagedData<unknown>) => !d?.data?.length;
    this.api.designs({ investigationId, itemCountPerPage: 20 }).subscribe({
      next: (r) => {
        if (!this.alive) return;
        const s = envelopeState(r, 'The engine refused the designs.', empty);
        this.designs.set(s);
        const top = s.data?.data?.[0];
        if (top) this.loadLatest(top.id);
        else this.latest.set(null);
      },
      error: (e) => this.alive && this.designs.set(failureState(e, 'Could not load the designs.')),
    });
    this.api.criticPasses({ investigationId, itemCountPerPage: 50 }).subscribe({
      next: (r) =>
        this.alive &&
        this.passes.set(envelopeState(r, 'The engine refused the Critic passes.', empty)),
      error: (e) =>
        this.alive && this.passes.set(failureState(e, 'Could not load the Critic passes.')),
    });
    this.api.criticResolutions({ investigationId, itemCountPerPage: 20 }).subscribe({
      next: (r) =>
        this.alive &&
        this.resolutions.set(envelopeState(r, 'The engine refused the resolutions.', empty)),
      error: (e) =>
        this.alive && this.resolutions.set(failureState(e, 'Could not load the resolutions.')),
    });
  }

  loadBoundary(): void {
    this.methodApi
      .boundaryChecks({ investigationId: this.detail().investigation.id, itemCountPerPage: 50 })
      .subscribe({
        next: (r) =>
          this.alive &&
          this.boundary.set(
            envelopeState(r, 'The engine refused the boundary checks.', () => false),
          ),
        error: (e) =>
          this.alive && this.boundary.set(failureState(e, 'Could not load the boundary checks.')),
      });
  }

  loadRegister(): void {
    const id = this.detail().investigation.id;
    const hidden = 'This investigation is hidden from you or does not exist.';
    this.api.objections(id).subscribe({
      next: (r) => {
        if (!this.alive) return;
        const s = envelopeState(r, 'The engine refused the objection register.', () => false);
        this.registerState.set(s.status === 'notFound' ? { ...s, message: hidden } : s);
      },
      error: (e) => {
        if (!this.alive) return;
        const s = failureState<ResearchObjectionRegister>(
          e,
          'Could not load the objection register.',
        );
        this.registerState.set(s.status === 'notFound' ? { ...s, message: hidden } : s);
      },
    });
  }

  private loadLatest(id: number): void {
    this.api.design(id).subscribe({
      next: (r) => this.alive && this.latest.set(r?.status ? r.data : null),
      error: () => this.alive && this.latest.set(null),
    });
  }
}
