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
  registerEntries,
  spendOf,
} from '../../model/ri-design';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchInvestigationDetail } from '../../types/ri.types';
import type {
  ResearchCriticPass,
  ResearchCriticResolution,
  ResearchDesign,
  ResearchDesignSummary,
} from '../../types/ri-design.types';

/**
 * Roadmap R1 — the investigation is inspectable: its ALTERNATIVES (the competing explanations, the latest design's rivals,
 * the decision it would change and the outcome → action table), its SPEND (the Director's forecast against what was spent,
 * and the design's own estimate), its UNRESOLVED OBJECTIONS and its NEXT DECISION, plus the Critic's passes with the
 * blind pass-1 reconstruction before the pass-2 challenge. Reads `designs/list`, `critic-passes/list` and
 * `critic-resolutions/list` for the investigation (intel.read; the engine hides a sealed or private one). The objection
 * register is COMPOSED here: the engine serves no register route, so the console cannot show the register's third source
 * (design plans with unresolved study / revision references) — the panel says so.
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
      <h3 id="ri-insp-obj">Unresolved objections</h3>
      <p class="small muted" role="note">
        Composed by the console from the open blocking critiques and the latest critique resolution.
        Design plans whose study or revision references are unresolved are not served by the engine
        and are not shown.
      </p>
      @if (register().length) {
        <ul class="plain">
          @for (r of register(); track r.source + r.id) {
            <li [attr.data-testid]="'ri-insp-register-' + r.source + '-' + r.id">
              <span class="pill tone-bad">{{ r.kind }}</span>
              @if (r.source === 'resolution') {
                <a [routerLink]="['/research-studio/intelligence/critic-resolutions', r.id]">{{
                  r.summary
                }}</a>
              } @else {
                {{ r.summary }} <span class="small muted">(critique #{{ r.id }})</span>
              }
            </li>
          }
        </ul>
      } @else if (resolutions().status === 'loading') {
        <p class="small muted" role="status">Loading…</p>
      } @else {
        <p class="small" data-testid="ri-insp-register-empty">No unresolved blocking objection.</p>
      }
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
  private readonly destroyRef = inject(DestroyRef);

  readonly detail = input.required<ResearchInvestigationDetail>();
  readonly tone = DESIGN_STATUS_TONE;

  readonly designs = signal<PanelState<PagedData<ResearchDesignSummary>>>(LOADING);
  readonly passes = signal<PanelState<PagedData<ResearchCriticPass>>>(LOADING);
  readonly resolutions = signal<PanelState<PagedData<ResearchCriticResolution>>>(LOADING);
  readonly latest = signal<ResearchDesign | null>(null);
  private lastFor: number | null = null;
  private alive = true;

  readonly competing = computed(() => entriesOf(this.detail().investigation.competingExplanations));
  readonly latestDoc = computed(() => designDocument(this.latest()));
  readonly spend = computed(() => spendOf(this.detail().forecasts));
  readonly pairs = computed(() => passPairs(this.passes().data?.data ?? []));
  readonly latestResolution = computed(
    () => [...(this.resolutions().data?.data ?? [])].sort((a, b) => b.id - a.id)[0] ?? null,
  );
  readonly register = computed(() =>
    registerEntries(this.detail().critiques, this.resolutions().data?.data ?? []),
  );
  readonly next = computed(() =>
    nextDecision(
      this.detail().investigation.decision,
      this.designs().data?.data ?? [],
      this.latestResolution(),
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
    }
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

  private loadLatest(id: number): void {
    this.api.design(id).subscribe({
      next: (r) => this.alive && this.latest.set(r?.status ? r.data : null),
      error: () => this.alive && this.latest.set(null),
    });
  }
}
