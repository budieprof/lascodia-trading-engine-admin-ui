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

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { FC_AREA, STATUS_TONE, VERDICT_TONE } from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FEATURE_EVALUATION_STATUSES, type FeatureEvaluation } from '../../types/feature.types';

const PAGE = 50;

/**
 * Add/remove evaluations (`evaluations/list`): each candidate fitted without and with the feature on identical, purged,
 * time-ordered windows of a Studio revision's development data. A refused evaluation (a diagnostic candidate) keeps the
 * engine's reason; "forecast only" is its own outcome (forecasts improve, no decision changes). Evaluations of a private
 * study are not listed for anyone who cannot open it.
 */
@Component({
  selector: 'app-feature-evaluations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Evaluations</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter evaluations">
      <label>
        Feature key
        <input
          class="input"
          name="key"
          maxlength="300"
          [(ngModel)]="featureKey"
          data-testid="fc-evs-key"
        />
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="fc-evs-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No evaluation for this filter."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Evaluations">
        <table class="tbl" data-testid="fc-evs-table">
          <caption class="sr-only">
            Add/remove evaluations, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Evaluation</th>
              <th scope="col">Candidate</th>
              <th scope="col">Status · verdict</th>
              <th scope="col">Study revision · market</th>
              <th scope="col">Windows · horizon</th>
              <th scope="col">Requested (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (e of rows(); track e.id) {
              <tr [attr.data-testid]="'fc-evs-row-' + e.id">
                <td>
                  <a [routerLink]="[area, 'evaluations', e.id]">#{{ e.id }}</a> {{ e.direction }}
                </td>
                <td>
                  <a [routerLink]="[area, 'entries', e.candidateEntryId]"
                    ><code>{{ e.candidateFeatureKey }}</code></a
                  >
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (statusTone[e.status] ?? 'muted')">{{
                    e.status
                  }}</span>
                  @if (e.verdict !== 'None') {
                    <span
                      class="pill"
                      [class]="'pill tone-' + (verdictTone[e.verdict] ?? 'muted')"
                      >{{ e.verdict === 'ForecastOnly' ? 'forecast only' : e.verdict }}</span
                    >
                  }
                  @if (e.refusalReason) {
                    <div class="small warn">{{ e.refusalReason }}</div>
                  }
                </td>
                <td class="small">
                  study #{{ e.researchStudyId }} rev {{ e.researchStudyRevisionId }} ·
                  {{ e.symbol }} {{ e.timeframe }}
                </td>
                <td>{{ e.windows }} · {{ e.horizonBars }} bars</td>
                <td class="small">{{ utc(e.requestedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} evaluation(s)</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() * size >= total()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class FeatureEvaluationsPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly utc = utc;
  readonly statuses = FEATURE_EVALUATION_STATUSES;
  readonly statusTone = STATUS_TONE;
  readonly verdictTone = VERDICT_TONE;
  readonly size = PAGE;
  featureKey = '';
  status = '';
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<FeatureEvaluation>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const k = this.route?.snapshot.queryParamMap.get('featureKey');
    if (k) this.featureKey = k.slice(0, 300);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .evaluations({
        featureKey: this.featureKey.trim() || null,
        status: this.status || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the filter.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the evaluations.'));
        },
      });
  }
}
