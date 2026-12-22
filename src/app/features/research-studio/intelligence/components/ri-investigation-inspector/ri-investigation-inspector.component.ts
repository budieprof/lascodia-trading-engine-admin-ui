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
  imports: [RouterLink, PanelStateComponent, RiPassViewComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <section class="panel" aria-labelledby="ri-insp-next" data-testid="ri-insp-next">
      <h3 id="ri-insp-next">Next decision</h3>
      <ul class="plain">
        @for (n of next(); track $index) {
          <li>{{ n }}</li>
        }
      </ul>
    </section>

    <section class="panel" aria-labelledby="ri-insp-obj" data-testid="ri-insp-register">
      <h3 id="ri-insp-obj">Objections visible to you</h3>
      <p class="small muted" role="note">
        The engine's objection register, as its gates evaluate it, limited to the research you may
        see. Objections on sealed or private research are left out of the list and of the verdict.
      </p>
      <app-rs-panel-state [state]="registerState()" (retry)="loadRegister()" />
      @if (registerState().data; as reg) {
        @if (verdict(); as v) {
          <p
            class="notice"
            [class]="'notice notice--' + v.tone"
            role="status"
            data-testid="ri-insp-register-verdict"
          >
            <span>{{ v.text }}</span>
          </p>
        }
        @if (rows().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Objection register">
            <table class="tbl" data-testid="ri-insp-register-table">
              <caption class="sr-only">
                Objection register entries visible to you
              </caption>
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
                        <div class="small">Disputes: {{ r.claim }}</div>
                      }
                    </td>
                    <td class="small">{{ r.settlingEvidence ?? '—' }}</td>
                    <td class="small">{{ r.cheapestCheck ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <p class="small muted">Evaluated {{ reg.evaluatedAtUtc }} (UTC).</p>
      }
    </section>

    <section class="panel" aria-labelledby="ri-insp-bnd" data-testid="ri-insp-boundary">
      <h3 id="ri-insp-bnd">Decision boundary</h3>
      <p class="small muted">
        The rechecks before each irreversible step of this question (a holdout confirmation, a
        candidate handoff).
      </p>
      <app-rs-panel-state
        [state]="boundary()"
        (retry)="loadBoundary()"
        emptyText="No boundary check for this question."
      />
      @if (boundaryRows().length) {
        <ul class="plain">
          @for (b of boundaryRows(); track b.id) {
            <li [attr.data-testid]="'ri-insp-boundary-' + b.id">
              <span class="pill" [class]="'pill tone-' + (boundaryTone[b.outcome] ?? 'muted')">{{
                b.outcome
              }}</span>
              <a [routerLink]="['/research-studio/intelligence/boundary-checks', b.id]"
                >{{ b.boundary }} #{{ b.id }}</a
              >
              <span class="small">{{ boundaryVerdict(b) }}</span>
            </li>
          }
        </ul>
      } @else if (boundary().status === 'ready') {
        <p class="small" data-testid="ri-insp-boundary-none">
          No boundary check for this question yet.
        </p>
      }
      <p class="small">
        <a routerLink="/research-studio/intelligence/boundary-checks">Every boundary check</a>
      </p>
    </section>

    <section class="panel" aria-labelledby="ri-insp-alt" data-testid="ri-insp-alternatives">
      <h3 id="ri-insp-alt">Alternatives</h3>
      @if (competing().length) {
        <h4>Competing explanations</h4>
        <ul class="plain">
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
        <ul class="plain">
          @for (d of designs().data!.data; track d.id) {
            <li [attr.data-testid]="'ri-insp-design-' + d.id">
              <a [routerLink]="['/research-studio/intelligence/designs', d.id]"
                >Design #{{ d.id }} {{ d.title }}</a
              >
              <span class="pill" [class]="'pill tone-' + (tone[d.status] ?? 'muted')">{{
                d.status
              }}</span>
              <span class="small"
                >{{ d.rivalCount }} rival(s) · {{ d.distinctActions }} distinct action(s)</span
              >
            </li>
          }
        </ul>
      }
      @if (latestDoc(); as doc) {
        <h4>Latest design: rivals and what each outcome does</h4>
        @if (doc.rivals?.length) {
          <ul class="plain" data-testid="ri-insp-rivals">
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
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Outcome to action">
            <table class="tbl" data-testid="ri-insp-outcomes">
              <caption class="sr-only">
                Outcome to action
              </caption>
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
    </section>

    <section class="panel" aria-labelledby="ri-insp-spend" data-testid="ri-insp-spend">
      <h3 id="ri-insp-spend">Spend</h3>
      @if (spend().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Forecast against actual spend">
          <table class="tbl">
            <caption class="sr-only">
              The Director's forecast against what was spent
            </caption>
            <thead>
              <tr>
                <th scope="col">Forecast</th>
                <th scope="col">Compute (s)</th>
                <th scope="col">LLM tokens</th>
                <th scope="col">Exposure buckets</th>
              </tr>
            </thead>
            <tbody>
              @for (s of spend(); track s.forecastId) {
                <tr [attr.data-testid]="'ri-insp-spend-' + s.forecastId">
                  <td>#{{ s.forecastId }}</td>
                  <td>
                    {{ s.actual.computeSeconds ?? 'not settled' }} of
                    {{ s.forecast.computeSeconds }}
                  </td>
                  <td>{{ s.actual.llmTokens ?? 'not settled' }} of {{ s.forecast.llmTokens }}</td>
                  <td>
                    {{ s.actual.exposureBuckets ?? 'not settled' }} of
                    {{ s.forecast.exposureBuckets }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="small">No Director forecast yet: nothing forecast, nothing spent on record.</p>
      }
      @if (latest(); as l) {
        <p class="small" data-testid="ri-insp-design-estimate">
          Design #{{ l.summary.id }} estimate: {{ l.computeSecondsEstimate }} s compute ·
          {{ l.tokensEstimate }} tokens · {{ l.exposureBucketsEstimate }} exposure bucket(s).
        </p>
      }
    </section>

    <section class="panel" aria-labelledby="ri-insp-critic" data-testid="ri-insp-critic">
      <h3 id="ri-insp-critic">Critic passes</h3>
      <p class="small muted" role="note">
        Per iteration the blind reconstruction (pass 1) comes first, then the challenge (pass 2).
      </p>
      <app-rs-panel-state
        [state]="passes()"
        (retry)="load()"
        emptyText="No Critic pass for this investigation."
      />
      @for (pair of pairs(); track pair.iteration) {
        <div [attr.data-testid]="'ri-insp-iteration-' + pair.iteration">
          <h4>Iteration {{ pair.iteration }}</h4>
          @if (pair.blind) {
            <app-ri-pass-view [pass]="pair.blind" />
          } @else {
            <p class="small warn">No blind pass recorded for this iteration.</p>
          }
          @if (pair.challenge) {
            <app-ri-pass-view [pass]="pair.challenge" />
          }
        </div>
      }
      <p class="small">
        <a
          routerLink="/research-studio/intelligence/design"
          [queryParams]="{ investigationId: detail().investigation.id }"
          >All design and critique records of this investigation</a
        >
      </p>
    </section>
  `,
})
export class RiInvestigationInspectorComponent implements OnChanges {
  private readonly api = inject(RiDesignApiService);
  private readonly methodApi = inject(RiMethodApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly detail = input.required<ResearchInvestigationDetail>();
  readonly tone = DESIGN_STATUS_TONE;

  readonly designs = signal<PanelState<PagedData<ResearchDesignSummary>>>(LOADING);
  readonly passes = signal<PanelState<PagedData<ResearchCriticPass>>>(LOADING);
  readonly resolutions = signal<PanelState<PagedData<ResearchCriticResolution>>>(LOADING);
  readonly latest = signal<ResearchDesign | null>(null);
  readonly registerState = signal<PanelState<ResearchObjectionRegister>>(LOADING);
  readonly boundary = signal<PanelState<PagedData<BoundaryCheck>>>(LOADING);
  readonly boundaryTone = BOUNDARY_OUTCOME_TONE;
  readonly boundaryVerdict = boundaryVerdict;
  /**
   * The boundary checks of THIS question. The engine's list filters by registration / confirmation / agent run only (no
   * question or investigation filter), so the newest page is read and narrowed by `questionId` here — only rows it sent.
   */
  readonly boundaryRows = computed(() => {
    const q = this.detail().investigation.questionId;
    return q == null ? [] : (this.boundary().data?.data ?? []).filter((b) => b.questionId === q);
  });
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
    this.methodApi.boundaryChecks({ itemCountPerPage: 100 }).subscribe({
      next: (r) =>
        this.alive &&
        this.boundary.set(envelopeState(r, 'The engine refused the boundary checks.', () => false)),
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
