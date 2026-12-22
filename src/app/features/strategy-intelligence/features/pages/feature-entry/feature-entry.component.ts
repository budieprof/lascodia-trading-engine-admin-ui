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

import { AuthService } from '@core/auth/auth.service';
import type { PagedData } from '@core/api/api.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  FC_AREA,
  PARITY_TEXT,
  PARITY_TONE,
  PREDICTOR_STATUS_TEXT,
  STATUS_TONE,
  TIMING_TEXT,
  TIMING_TONE,
  VERDICT_TONE,
  emptyEvaluation,
  entriesOf,
  equivalenceText,
  evaluationBody,
  evaluationIntent,
  evaluationOutcome,
  evaluationProblems,
  lineageOf,
  noveltyOf,
  searchOf,
  timingReasonsOf,
  trialsText,
  type EvaluationDraft,
  type EvaluationIntent,
  type EvaluationOutcome,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureCatalogEntry, FeatureEvaluableRevision } from '../../types/feature.types';

/**
 * One catalogue entry (`entries/{id}`): the five facts (meaning, what would falsify it, lineage, timing with every reason,
 * search accounting), every version, the equivalents — REPORTED, never merged —, its add/remove evaluations and its
 * operational history (usage, serving parity, what happens when the source disappears). `smx.manage` may queue an
 * add/remove evaluation; a DIAGNOSTIC feature is refused at once and the engine's words are shown. A private study's
 * feature reads "not found" to anyone who cannot open the study.
 */
@Component({
  selector: 'app-feature-entry',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Feature #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a [routerLink]="[area, 'entries']">All features</a></p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this feature."
    />
    @if (state().data; as d) {
      @let s = d.summary;
      <section class="panel" aria-labelledby="fc-e-h" data-testid="fc-e-summary">
        <h3 id="fc-e-h">
          {{ s.displayName }}
          <span
            class="pill"
            [class]="'pill tone-' + (timingTone[s.timingClass] ?? 'muted')"
            data-testid="fc-e-timing"
            >{{ s.timingClass }}</span
          >
        </h3>
        <p class="small" data-testid="fc-e-timing-text">
          {{ timingText[s.timingClass] ?? s.timingClass }}
        </p>
        @if (!s.isCurrent) {
          <p class="notice notice--warn" role="status" data-testid="fc-e-superseded">
            <span>
              Version {{ s.version }} is superseded.
              @if (d.supersededByEntryId) {
                <a [routerLink]="[area, 'entries', d.supersededByEntryId]">Open the next version</a>
              }
            </span>
          </p>
        }
        <dl class="kv">
          <dt>Key</dt>
          <dd>
            <code>{{ s.featureKey }}</code>
          </dd>
          <dt>Kind · version</dt>
          <dd>{{ s.kind }} · v{{ s.version }}</dd>
          <dt>Predictor status</dt>
          <dd data-testid="fc-e-predictor">
            {{ predictorText[s.predictorStatus] ?? s.predictorStatus }}
          </dd>
          <dt>Serving</dt>
          <dd>
            <span class="pill" [class]="'pill tone-' + (parityTone[s.servingParity] ?? 'muted')">{{
              parityText[s.servingParity] ?? s.servingParity
            }}</span>
          </dd>
          <dt>Scope</dt>
          <dd>{{ s.symbol ?? 'any symbol' }} {{ s.timeframe ?? '' }}</dd>
          <dt>Source</dt>
          <dd>
            <code>{{ d.sourceRef }}</code> · definition
            <code>{{ d.definitionDigest.slice(0, 12) }}</code>
          </dd>
          <dt>Known</dt>
          <dd>{{ utc(s.knownAtUtc) }}</dd>
          @if (d.counterpartFeatureKey) {
            <dt>Counterpart</dt>
            <dd>
              <a
                [routerLink]="[area, 'entries']"
                [queryParams]="{ search: d.counterpartFeatureKey }"
                ><code>{{ d.counterpartFeatureKey }}</code></a
              >
            </dd>
          }
          @if (d.implementationFeatureKey) {
            <dt>Implemented by</dt>
            <dd>
              <a
                [routerLink]="[area, 'entries']"
                [queryParams]="{ search: d.implementationFeatureKey }"
                ><code>{{ d.implementationFeatureKey }}</code></a
              >
            </dd>
          }
        </dl>
      </section>

      <section class="panel" aria-labelledby="fc-e-facts" data-testid="fc-e-facts">
        <h3 id="fc-e-facts">Meaning and falsifier</h3>
        <dl class="kv">
          <dt>Meaning</dt>
          <dd data-testid="fc-e-meaning">{{ d.meaning }}</dd>
          <dt>Falsified by</dt>
          <dd>{{ d.falsifiedBy ?? 'not stated' }}</dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="fc-e-tim" data-testid="fc-e-reasons">
        <h3 id="fc-e-tim">
          Why it is a {{ s.timingClass === 'Diagnostic' ? 'diagnostic' : 'predictor' }}
        </h3>
        <ul class="plain">
          @for (r of reasons(); track $index) {
            <li class="small">{{ r }}</li>
          } @empty {
            <li class="small">No reason recorded.</li>
          }
        </ul>
        <p class="small">
          Latest availability:
          {{
            d.latestAvailabilityMinutes === null
              ? 'unknown'
              : d.latestAvailabilityMinutes + ' min relative to the decision'
          }}
        </p>
      </section>

      <section class="panel" aria-labelledby="fc-e-lin" data-testid="fc-e-lineage">
        <h3 id="fc-e-lin">Lineage</h3>
        @if (lineage(); as l) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Lineage inputs">
            <table class="tbl">
              <caption class="sr-only">
                Inputs with their availability anchor, offset and publication delay
              </caption>
              <thead>
                <tr>
                  <th scope="col">Input</th>
                  <th scope="col">Anchor</th>
                  <th scope="col">Offset (min)</th>
                  <th scope="col">Publication delay</th>
                  <th scope="col">Lookback</th>
                  <th scope="col">Revision</th>
                </tr>
              </thead>
              <tbody>
                @for (i of l.inputs; track $index) {
                  <tr>
                    <td>
                      {{ i.source }}.{{ i.field }}{{ i.symbol ? ' [' + i.symbol + ']' : ''
                      }}{{ i.note ? ' — ' + i.note : '' }}
                    </td>
                    <td>{{ i.anchor }}</td>
                    <td>{{ i.offsetMinutes }}</td>
                    <td>
                      {{
                        i.publicationDelayMinutes === null ||
                        i.publicationDelayMinutes === undefined
                          ? 'none stated'
                          : i.publicationDelayMinutes + ' min'
                      }}
                    </td>
                    <td>{{ i.lookbackBars ?? '—' }}</td>
                    <td>{{ i.revision ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <dl class="kv">
            <dt>Transforms</dt>
            <dd>{{ l.transforms.join(' → ') || 'none' }}</dd>
            <dt>Fitted on</dt>
            <dd>{{ l.fittedOn ?? 'nothing fitted' }}</dd>
            <dt>If the source disappears</dt>
            <dd>{{ l.sourceLoss }}</dd>
            @if (l.versions.length) {
              <dt>Component versions</dt>
              <dd>
                @for (v of l.versions; track v.key) {
                  <span class="small">{{ v.key }} {{ v.value }}&nbsp; </span>
                }
              </dd>
            }
            @if (l.caveats.length) {
              <dt>Caveats</dt>
              <dd>{{ l.caveats.join(' · ') }}</dd>
            }
          </dl>
        } @else {
          <p class="small">No lineage recorded.</p>
        }
      </section>

      <section class="panel" aria-labelledby="fc-e-search" data-testid="fc-e-search">
        <h3 id="fc-e-search">Search accounting</h3>
        @if (search(); as a) {
          <dl class="kv">
            <dt>Trials</dt>
            <dd data-testid="fc-e-trials">{{ trials(a.trials, a.lowerBound, a.unknownReason) }}</dd>
            <dt>How counted</dt>
            <dd>{{ a.how }}{{ a.backfilled ? ' (backfilled)' : '' }}</dd>
            <dt>Trial family</dt>
            <dd>{{ a.trialFamily ?? '—' }}</dd>
            @if (a.windowFromUtc) {
              <dt>Search window</dt>
              <dd>{{ utc(a.windowFromUtc) }} → {{ utc(a.windowToUtc) }}</dd>
            }
            <dt>Ledger key</dt>
            <dd>
              {{ d.searchProducerKey ?? a.producerKey ?? 'none'
              }}{{ d.searchExposureId ? ' · exposure #' + d.searchExposureId : '' }}
            </dd>
          </dl>
        } @else {
          <p class="small">Search trials: {{ trials(s.searchTrials) }}.</p>
        }
      </section>

      <section class="panel" aria-labelledby="fc-e-eq" data-testid="fc-e-equivalents">
        <h3 id="fc-e-eq">Equivalents (reported, never merged)</h3>
        @if (!novelty().scanned) {
          <p class="small">Not scanned for equivalents yet.</p>
        } @else if (novelty().novel) {
          <p class="small" data-testid="fc-e-novel">
            Novel: no equivalent found on the populations scanned.
          </p>
        } @else {
          <ul class="plain">
            @for (n of novelty().items; track n.featureKey + n.population) {
              <li [attr.data-testid]="'fc-e-eq-' + n.featureKey">
                <code>{{ n.featureKey }}</code>{{ n.name ? ' (' + n.name + ')' : '' }} —
                {{ eqText(n.method, n.statistic, n.inverse)
                }}{{ n.renamed ? ', a renamed copy' : '' }} · {{ n.rows }} rows · {{ n.population }}
              </li>
            }
          </ul>
        }
        <p class="small muted">
          Both features stay in the catalogue with their own history; equivalence is evidence, not a
          merge.
        </p>
      </section>

      <section class="panel" aria-labelledby="fc-e-ver" data-testid="fc-e-versions">
        <h3 id="fc-e-ver">Versions</h3>
        <ul class="plain">
          @for (v of d.versions; track v.id) {
            <li>
              @if (v.id === s.id) {
                <strong>v{{ v.version }}</strong>
              } @else {
                <a [routerLink]="[area, 'entries', v.id]">v{{ v.version }}</a>
              }
              · {{ v.timingClass }} · {{ v.isCurrent ? 'current' : 'superseded' }} · known
              {{ utc(v.knownAtUtc) }}
            </li>
          }
        </ul>
      </section>

      <section class="panel" aria-labelledby="fc-e-evs" data-testid="fc-e-evaluations">
        <h3 id="fc-e-evs">Add/remove evaluations</h3>
        @if (d.evaluations.length) {
          <ul class="plain">
            @for (e of d.evaluations; track e.id) {
              <li [attr.data-testid]="'fc-e-ev-' + e.id">
                <a [routerLink]="[area, 'evaluations', e.id]">Evaluation #{{ e.id }}</a>
                <span class="pill" [class]="'pill tone-' + (statusTone[e.status] ?? 'muted')">{{
                  e.status
                }}</span>
                @if (e.verdict !== 'None') {
                  <span class="pill" [class]="'pill tone-' + (verdictTone[e.verdict] ?? 'muted')">{{
                    e.verdict
                  }}</span>
                }
                <span class="small"
                  >study #{{ e.researchStudyId }} rev {{ e.researchStudyRevisionId }} ·
                  {{ e.symbol }} {{ e.timeframe }}</span
                >
                @if (e.refusalReason) {
                  <div class="small warn">{{ e.refusalReason }}</div>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="small">No evaluation yet.</p>
        }
        @if (canManage) {
          @if (s.timingClass === 'Diagnostic') {
            <p class="notice notice--warn" role="note" data-testid="fc-e-diagnostic-note">
              <span>
                No evaluation can be queued: this feature is a diagnostic and the engine refuses to
                evaluate it as a predictor (FR-X12). Evaluate its predictor variant instead{{
                  d.counterpartFeatureKey ? ' (' + d.counterpartFeatureKey + ')' : ''
                }}.
              </span>
            </p>
          } @else {
            <form
              class="filters"
              (ngSubmit)="review()"
              aria-label="Queue an add/remove evaluation"
              data-testid="fc-e-eval-form"
            >
              <label>
                Find a revision
                <input
                  class="input"
                  name="revsearch"
                  type="search"
                  maxlength="120"
                  [(ngModel)]="revisionSearch"
                  (keydown.enter)="$event.preventDefault(); loadRevisions()"
                  (change)="loadRevisions()"
                  data-testid="fc-e-eval-rev-search"
                />
              </label>
              <label>
                Studio revision
                <select
                  class="input"
                  name="rev"
                  [(ngModel)]="draft.revisionId"
                  data-testid="fc-e-eval-rev"
                >
                  <option value="">
                    {{
                      revisions().status === 'loading'
                        ? 'Loading…'
                        : revisions().data?.data?.length
                          ? 'Pick a frozen revision'
                          : 'No frozen revision with a feature manifest'
                    }}
                  </option>
                  @for (r of revisions().data?.data ?? []; track r.revisionId) {
                    <option [value]="'' + r.revisionId">
                      {{ r.label }} · {{ r.symbol ?? 'any symbol' }} {{ r.timeframe ?? '' }} ·
                      frozen
                      {{ utc(r.frozenAtUtc) }}
                    </option>
                  }
                </select>
              </label>
              <label>
                Symbol (optional)
                <input class="input" name="sym" maxlength="20" [(ngModel)]="draft.symbol" />
              </label>
              <label>
                Windows (2–20)
                <input
                  class="input"
                  type="number"
                  name="win"
                  min="2"
                  max="20"
                  [(ngModel)]="draft.windows"
                  data-testid="fc-e-eval-windows"
                />
              </label>
              <label>
                Baseline outputs (comma separated, optional)
                <input class="input" name="base" [(ngModel)]="draft.baseline" />
              </label>
              <button type="submit" class="btn btn-sm btn-primary" data-testid="fc-e-eval-start">
                Queue evaluation…
              </button>
            </form>
            @if (pickedRevision(); as r) {
              <p class="small" data-testid="fc-e-eval-rev-detail">
                {{ r.label }} — feature sets: {{ r.featureSets.join(', ') || 'none' }} · outputs:
                {{ r.outputs.join(', ') || 'none' }}
              </p>
            }
            @if (revisions().status === 'error' || revisions().status === 'forbidden') {
              <p class="small bad" role="alert">{{ revisions().message }}</p>
            }
            @for (p of evalProblems(); track p) {
              <p class="small bad" role="alert">{{ p }}</p>
            }
            @if (notice(); as n) {
              <p
                class="notice"
                [class]="'notice notice--' + n.tone"
                role="status"
                data-testid="fc-e-eval-notice"
              >
                <span>{{ n.text }}</span>
                @if (n.evaluationId) {
                  <a [routerLink]="[area, 'evaluations', n.evaluationId]"
                    >evaluation #{{ n.evaluationId }}</a
                  >
                }
              </p>
            }
          }
        }
      </section>

      <section class="panel" aria-labelledby="fc-e-ops" data-testid="fc-e-operational">
        <h3 id="fc-e-ops">Operational history</h3>
        @if (d.operational.length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Operational history">
            <table class="tbl">
              <caption class="sr-only">
                Usage, serving parity and source-loss behaviour, newest first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Observed (UTC)</th>
                  <th scope="col">Serving</th>
                  <th scope="col">Usage</th>
                  <th scope="col">Parity</th>
                  <th scope="col">If the source disappears</th>
                </tr>
              </thead>
              <tbody>
                @for (o of d.operational; track o.id) {
                  <tr [attr.data-testid]="'fc-e-op-' + o.id">
                    <td>{{ utc(o.observedAtUtc) }}</td>
                    <td>{{ parityText[o.servingParity] ?? o.servingParity }}</td>
                    <td class="small">
                      @for (u of kv(o.usage); track u.key) {
                        <div>{{ u.key }}: {{ u.value }}</div>
                      } @empty {
                        —
                      }
                    </td>
                    <td class="small">
                      @for (u of kv(o.parity); track u.key) {
                        <div>{{ u.key }}: {{ u.value }}</div>
                      } @empty {
                        —
                      }
                    </td>
                    <td class="small">{{ o.sourceLossBehaviour }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">
            No operational record: the feature is not used by a model or release yet.
          </p>
        }
      </section>
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Queue an add/remove evaluation?"
      message="Fits the baseline without and with this feature on identical time-ordered windows of the Studio revision’s development data (holdout never loaded). Charged to the research ledger as 2 trials."
      confirmLabel="Queue evaluation"
      [loading]="busy()"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    />
  `,
})
export class FeatureEntryPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = FC_AREA;
  readonly utc = utc;
  readonly timingTone = TIMING_TONE;
  readonly timingText = TIMING_TEXT;
  readonly parityTone = PARITY_TONE;
  readonly parityText = PARITY_TEXT;
  readonly predictorText = PREDICTOR_STATUS_TEXT;
  readonly statusTone = STATUS_TONE;
  readonly verdictTone = VERDICT_TONE;
  readonly id = signal(0);
  readonly state = signal<PanelState<FeatureCatalogEntry>>(IDLE);
  readonly loading = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly evalProblems = signal<string[]>([]);
  readonly notice = signal<EvaluationOutcome | null>(null);
  draft: EvaluationDraft = emptyEvaluation();
  /** The queueing intent in flight or last refused/failed: its key is reused until the body changes or it succeeds. */
  private intent: EvaluationIntent | null = null;
  revisionSearch = '';
  readonly revisions = signal<PanelState<PagedData<FeatureEvaluableRevision>>>(LOADING);
  /** The picked revision's facts (a method: the draft is a plain ngModel object). */
  pickedRevision(): FeatureEvaluableRevision | null {
    const id = Number(this.draft.revisionId);
    return (this.revisions().data?.data ?? []).find((r) => r.revisionId === id) ?? null;
  }

  readonly reasons = computed(() => timingReasonsOf(this.state().data?.timingReasons));
  readonly lineage = computed(() => lineageOf(this.state().data?.lineage));
  readonly search = computed(() => searchOf(this.state().data?.search));
  readonly novelty = computed(() => noveltyOf(this.state().data?.novelty));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    if (this.canManage) this.loadRevisions();
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes().subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  trials(n: number | null, lowerBound = false, why: string | null = null): string {
    return trialsText(n, lowerBound, why);
  }

  eqText(method: string, statistic: number | null, inverse: boolean): string {
    return equivalenceText(method, statistic, inverse);
  }

  kv(v: unknown) {
    return entriesOf(v);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such feature id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.entry(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The feature could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The feature could not be read.'));
      },
    });
  }

  loadRevisions(): void {
    this.revisions.set(LOADING);
    this.api
      .revisions({ search: this.revisionSearch.trim() || null, itemCountPerPage: 200 })
      .subscribe({
        next: (r) =>
          this.revisions.set(envelopeState(r, 'The engine refused the revisions.', () => false)),
        error: (e) => this.revisions.set(failureState(e, 'Could not load the Studio revisions.')),
      });
  }

  review(): void {
    const p = evaluationProblems(this.id(), this.draft);
    this.evalProblems.set(p);
    if (!p.length) this.confirming.set(true);
  }

  start(): void {
    if (this.busy()) return;
    const body = evaluationBody(this.id(), this.draft);
    // one key per intent: a double click or a retry charges once; an edit is a new intent
    this.intent = evaluationIntent(this.intent, body);
    this.busy.set(true);
    this.api.requestEvaluation({ ...body, idempotencyKey: this.intent.key }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        const outcome = evaluationOutcome(r);
        this.notice.set(outcome);
        if (r?.status) {
          this.draft = emptyEvaluation();
          this.intent = null;
        }
        // queued, or refused and stored as Refused: either way the evaluations list changed
        if (outcome.evaluationId) this.load(true);
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the evaluation.').message,
          refusal: null,
          evaluationId: null,
        });
      },
    });
  }
}
