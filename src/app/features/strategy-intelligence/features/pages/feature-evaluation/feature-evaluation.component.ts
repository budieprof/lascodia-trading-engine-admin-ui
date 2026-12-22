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
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  FC_AREA,
  STATUS_TONE,
  TRADING_CLAIM_TEXT,
  VERDICT_TEXT,
  VERDICT_TONE,
  baselineOf,
  evaluationResultOf,
  show,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureEvaluation } from '../../types/feature.types';

/**
 * One add/remove evaluation (`evaluations/{id}`): the verdict and its reason; "forecast only" (forecasts improve, no decision
 * changes at the study's registered threshold — the trading claim stays unresolved) is its own outcome; the paired Brier
 * delta with its moving-block interval; and EVERY window — fit and test ranges, rows, Brier without / with (an undefined
 * metric is "—", never 0) and the decision comparison (decisions changed, trades and mean net R without / with). A refused
 * evaluation shows the engine's reason.
 */
@Component({
  selector: 'app-feature-evaluation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Evaluation #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a [routerLink]="[area, 'evaluations']">All evaluations</a></p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this evaluation."
    />
    @if (state().data; as e) {
      <section class="panel" aria-labelledby="fc-ev-h" data-testid="fc-ev-summary">
        <h3 id="fc-ev-h">
          {{ e.direction }}
          <a [routerLink]="[area, 'entries', e.candidateEntryId]"
            ><code>{{ e.candidateFeatureKey }}</code></a
          >
          <span
            class="pill"
            [class]="'pill tone-' + (statusTone[e.status] ?? 'muted')"
            data-testid="fc-ev-status"
            >{{ e.status }}</span
          >
        </h3>
        @if (e.refusalReason) {
          <p class="notice notice--warn" role="status" data-testid="fc-ev-refusal">
            <span>Refused: {{ e.refusalReason }}</span>
          </p>
        }
        @if (e.verdict !== 'None' || e.status === 'Completed') {
          <p
            class="notice"
            [class]="
              'notice notice--' +
              (verdictTone[e.verdict] === 'ok'
                ? 'ok'
                : verdictTone[e.verdict] === 'warn'
                  ? 'warn'
                  : 'info')
            "
            role="status"
            data-testid="fc-ev-verdict"
          >
            <span
              ><strong>{{ e.verdict === 'ForecastOnly' ? 'Forecast only' : e.verdict }}.</strong>
              {{ verdictText[e.verdict] ?? '' }}</span
            >
          </p>
        }
        <dl class="kv">
          <dt>Population</dt>
          <dd>
            study #{{ e.researchStudyId }} revision {{ e.researchStudyRevisionId }} · {{ e.symbol }}
            {{ e.timeframe }} (development data; holdout never loaded)
          </dd>
          <dt>Baseline</dt>
          <dd>{{ baseline().join(', ') || 'the study’s first feature set' }}</dd>
          <dt>Windows · horizon</dt>
          <dd>{{ e.windows }} expanding fit windows, purged by {{ e.horizonBars }} bars</dd>
          <dt>Decision threshold</dt>
          <dd>{{ e.decisionThreshold }} (the study’s registered threshold)</dd>
          <dt>Trials charged</dt>
          <dd>
            {{ e.trials }}{{ e.exposureProducerKey ? ' · ledger ' + e.exposureProducerKey : '' }}
          </dd>
          <dt>Requested</dt>
          <dd>{{ utc(e.requestedAtUtc) }} by {{ e.requestedBy }}</dd>
          <dt>Completed</dt>
          <dd>{{ e.completedAtUtc ? utc(e.completedAtUtc) : 'not yet' }}</dd>
        </dl>
      </section>

      @if (result(); as r) {
        <section class="panel" aria-labelledby="fc-ev-res" data-testid="fc-ev-result">
          <h3 id="fc-ev-res">Result</h3>
          <p>{{ r.reason }}</p>
          <dl class="kv">
            <dt>Paired Brier Δ (with − without)</dt>
            <dd data-testid="fc-ev-delta">
              @if (r.delta; as d) {
                {{ show(d.pooledDelta) }}, 95 % interval [{{ show(d.ciLow) }}, {{ show(d.ciHigh) }}]
                · {{ d.foldsImproved }}/{{ d.folds }} windows improved · block
                {{ d.blockBars }} bars, {{ d.resamples }} resamples
              } @else {
                not computed
              }
            </dd>
            <dt>Decisions changed</dt>
            <dd data-testid="fc-ev-decisions">{{ r.decisionsChanged }}</dd>
            <dt>Trading claim</dt>
            <dd data-testid="fc-ev-claim">{{ claimText[r.tradingClaim] ?? r.tradingClaim }}</dd>
            <dt>Rows</dt>
            <dd>
              {{ r.rows }}{{ r.fromUtc ? ' · ' + utc(r.fromUtc) + ' → ' + utc(r.toUtc) : '' }}
            </dd>
          </dl>
        </section>

        <section class="panel" aria-labelledby="fc-ev-win" data-testid="fc-ev-windows">
          <h3 id="fc-ev-win">Windows (identical for both variants)</h3>
          @if (r.windows.length) {
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Evaluation windows">
              <table class="tbl">
                <caption class="sr-only">
                  Each window: fit and test range, Brier without and with the feature, and the
                  decision comparison
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Window</th>
                    <th scope="col">Fit</th>
                    <th scope="col">Test</th>
                    <th scope="col">Brier without</th>
                    <th scope="col">Brier with</th>
                    <th scope="col">Δ</th>
                    <th scope="col">Decisions changed</th>
                    <th scope="col">Trades without → with</th>
                    <th scope="col">Mean net R without → with</th>
                  </tr>
                </thead>
                <tbody>
                  @for (w of r.windows; track w.index) {
                    <tr [attr.data-testid]="'fc-ev-win-' + w.index">
                      <td>{{ w.index + 1 }}</td>
                      <td class="small">{{ w.fit }} ({{ w.fitRows }} rows)</td>
                      <td class="small">{{ w.test }} ({{ w.testRows }} rows)</td>
                      <td>{{ show(w.brierWithout) }}</td>
                      <td>{{ show(w.brierWith) }}</td>
                      <td>
                        {{ show(w.brierDelta) }}
                        @if (w.improved === true) {
                          <span class="pill tone-ok">improves</span>
                        } @else if (w.improved === false) {
                          <span class="pill tone-muted">no gain</span>
                        }
                      </td>
                      <td>{{ w.decisionsChanged }}</td>
                      <td>{{ w.tradesWithout }} → {{ w.tradesWith }}</td>
                      <td>{{ show(w.netWithout, 3) }} → {{ show(w.netWith, 3) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="small">No window was scored.</p>
          }
        </section>
      } @else if (e.status === 'Queued' || e.status === 'Running') {
        <p class="small" role="status" data-testid="fc-ev-pending">
          {{ e.status }}: the worker scores it on its next pass.
        </p>
      }
    }
  `,
})
export class FeatureEvaluationPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly utc = utc;
  readonly show = show;
  readonly statusTone = STATUS_TONE;
  readonly verdictTone = VERDICT_TONE;
  readonly verdictText = VERDICT_TEXT;
  readonly claimText = TRADING_CLAIM_TEXT;
  readonly id = signal(0);
  readonly state = signal<PanelState<FeatureEvaluation>>(IDLE);
  readonly loading = signal(false);
  readonly result = computed(() => {
    const r = evaluationResultOf(this.state().data);
    return r && (r.windows.length || r.delta || this.state().data?.status === 'Completed')
      ? r
      : null;
  });
  readonly baseline = computed(() => (this.state().data ? baselineOf(this.state().data!) : []));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes().subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such evaluation id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.evaluation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The evaluation could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The evaluation could not be read.'));
      },
    });
  }
}
