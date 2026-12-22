import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { CiTimelineComponent } from '../../components/ci-timeline/ci-timeline.component';
import { INVESTIGATION_AREA, hiddenMessage } from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { StrategyTimeline } from '../../types/investigation.types';

/**
 * One strategy's stitched timeline (`GET strategies/{strategyId}/timeline?asOf`, smx.read): Studio, memory, Designer, Critic,
 * portfolio (with portfolio.read), risk, execution and market in one place, each record at its own time. A strategy created
 * by hidden research reads `-14` — "hidden from you or does not exist"; a hidden item inside it is counted as missing.
 */
@Component({
  selector: 'app-ci-strategy-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    CiTimelineComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Strategy timeline{{ strategyId() ? ' · strategy #' + strategyId() : '' }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="open()" aria-label="Choose a strategy">
      <label>
        Strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategyText"
          data-testid="ci-st-strategy"
        />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asof"
          [(ngModel)]="asOf"
          data-testid="ci-st-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm" data-testid="ci-st-open">Open</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    @if (strategyId()) {
      <p class="small">
        <a [routerLink]="['/strategy-intelligence/dossier/strategies', strategyId()]">Dossier</a> ·
        <a
          [routerLink]="area"
          [queryParams]="{ strategyId: strategyId() }"
          data-testid="ci-st-investigations"
          >Investigations of this strategy</a
        >
      </p>
    }
    @if (state().status !== 'idle') {
      <app-rs-panel-state [state]="state()" (retry)="load()" />
    } @else {
      <p class="small muted">Give a strategy id to read its timeline.</p>
    }
    @if (state().data; as t) {
      <app-ci-timeline [timeline]="t" />
    }
  `,
})
export class CiStrategyTimelinePageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  strategyText = '';
  asOf = '';
  readonly strategyId = signal<number | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyTimeline>>(IDLE);

  ngOnInit(): void {
    const id = positiveId(this.route.snapshot.paramMap.get('strategyId'));
    if (id) {
      this.strategyId.set(id);
      this.strategyText = String(id);
      this.load();
    }
    if (this.activity) {
      const sub = this.activity
        .changes('timeline')
        .subscribe(() => !this.loading() && !this.asOf && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  open(): void {
    const id = positiveId(this.strategyText.trim());
    if (id === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    if (this.asOf && !asOfIso(this.asOf)) {
      this.problem.set('"As of" is not a valid date and time.');
      return;
    }
    this.problem.set(null);
    if (id !== this.strategyId()) {
      void this.router.navigate([this.area, 'strategies', id]);
      return;
    }
    this.load();
  }

  load(quiet = false): void {
    const id = this.strategyId();
    if (id === null) return;
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.loading.set(true);
    this.api.strategyTimeline(id, asOfIso(this.asOf)).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The timeline could not be read.', () => false);
        this.state.set(s.status === 'notFound' ? { ...s, message: hiddenMessage('strategy') } : s);
      },
      error: (e) => {
        this.loading.set(false);
        const s = failureState<StrategyTimeline>(e, 'The timeline could not be read.');
        this.state.set(s.status === 'notFound' ? { ...s, message: hiddenMessage('strategy') } : s);
      },
    });
  }
}
