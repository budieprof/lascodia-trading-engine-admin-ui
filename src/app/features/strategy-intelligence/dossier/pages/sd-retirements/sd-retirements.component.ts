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
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  DOSSIER_AREA,
  SITUATION_TONE,
  isAwaiting,
  situationText,
  words,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import {
  RETIREMENT_SITUATIONS,
  RETIREMENT_STATES,
  RETIREMENT_TRIGGERS,
  type StrategyRetirement,
} from '../../types/dossier.types';

/** Retirement reviews (`GET retirements/list`, smx.read): trigger, mandatory response, diagnosis — filterable, as of an instant. */
@Component({
  selector: 'app-sd-retirements',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Retirement reviews</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter retirement reviews">
      <label>
        Strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="sd-r-strategy"
        />
      </label>
      <label>
        Situation
        <select class="input" name="sit" [(ngModel)]="situation" data-testid="sd-r-situation">
          <option value="">Any</option>
          @for (s of situations; track s) {
            <option [value]="s">{{ situationText(s) }}</option>
          }
        </select>
      </label>
      <label>
        State
        <select class="input" name="state" [(ngModel)]="stateFilter">
          <option value="">Any</option>
          @for (s of states; track s) {
            <option [value]="s">{{ words(s) }}</option>
          }
        </select>
      </label>
      <label>
        Trigger
        <select class="input" name="trig" [(ngModel)]="trigger">
          <option value="">Any</option>
          @for (t of triggers; track t) {
            <option [value]="t">{{ words(t) }}</option>
          }
        </select>
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asof" [(ngModel)]="asOf" />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No retirement review matches."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Retirement reviews">
        <table class="tbl" data-testid="sd-r-table">
          <caption class="sr-only">
            Retirement reviews, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Review</th>
              <th scope="col">Strategy</th>
              <th scope="col">Trigger</th>
              <th scope="col">Mandatory response</th>
              <th scope="col">Diagnosis</th>
              <th scope="col">Negative knowledge</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr [attr.data-testid]="'sd-r-row-' + r.id">
                <td>
                  <a [routerLink]="[area, 'retirements', r.id]">#{{ r.id }}</a>
                </td>
                <td>
                  <a [routerLink]="[area, 'strategies', r.strategyId]">#{{ r.strategyId }}</a>
                </td>
                <td>
                  {{ words(r.trigger) }}
                  <div class="small muted">{{ utc(r.triggeredAtUtc) }}</div>
                </td>
                <td>{{ words(r.mandatoryResponse) }}</td>
                <td>
                  @if (awaiting(r)) {
                    <span class="pill tone-warn">awaiting</span>
                  } @else {
                    <span
                      class="pill"
                      [class]="'pill tone-' + (tone[r.situation ?? ''] ?? 'muted')"
                      >{{ situationText(r.situation) }}</span
                    >
                  }
                </td>
                <td class="small">{{ r.negativeKnowledge ?? '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="small muted">{{ total() }} review(s).</p>
    }
  `,
})
export class SdRetirementsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly situationText = situationText;
  readonly awaiting = isAwaiting;
  readonly tone = SITUATION_TONE;
  readonly situations = RETIREMENT_SITUATIONS;
  readonly states = RETIREMENT_STATES;
  readonly triggers = RETIREMENT_TRIGGERS;
  strategy = '';
  situation = '';
  stateFilter = '';
  trigger = '';
  asOf = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<StrategyRetirement>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.situation = q?.get('situation') ?? '';
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('retirements')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const s = this.strategy.trim();
    if (s && !/^[1-9]\d*$/.test(s)) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet) this.state.set(LOADING);
    this.api
      .retirements({
        strategyId: s ? Number(s) : null,
        situation: this.situation || null,
        state: this.stateFilter || null,
        trigger: this.trigger || null,
        asOf: asOfIso(this.asOf),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the retirement reviews.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the retirement reviews.'));
        },
      });
  }
}
