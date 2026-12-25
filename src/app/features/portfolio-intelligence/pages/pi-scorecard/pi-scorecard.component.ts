import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { RkPageShellComponent } from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiScorecardViewComponent } from '../../components/pi-scorecard-view/pi-scorecard-view.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import type { ScorecardReport } from '../../types/pi-observe.types';

/**
 * The organisation's PI-5 scorecard (FR-P24, `GET scorecard`, portfolio.read): prospective scores only, with denominators.
 * Research kit v2: page shell, the population first, every measure next to its label with its unit and n.
 */
@Component({
  selector: 'app-pi-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    PiScorecardViewComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <rk-page-shell
      title="Scorecard"
      eyebrow="Portfolio Intelligence · Observe · the organisation"
      lede="Are the portfolio's decisions helping, and are its predictions calibrated? Every decision scored at its horizon, overall, by objective and by market environment — the engine scores on its own; nothing waits for you."
      testId="pi-scorecard"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        <a class="btn btn-sm" routerLink="/portfolio-intelligence/decisions">All decisions</a>
      </ng-container>
      <app-pi-state
        [state]="state()"
        shape="kpis"
        unavailableTestId="pi-sc-unavailable"
        loadingLabel="Loading the scorecard…"
        (retry)="load()"
      />
      @if (report(); as r) {
        <app-pi-scorecard-view
          [report]="r"
          [asOf]="readAt()"
          source="the organisation's accounts"
        />
      }
    </rk-page-shell>
  `,
})
export class PiScorecardPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<ScorecardReport>>(LOADING);
  readonly report = computed(() => (this.state().status === 'ready' ? this.state().data : null));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('scorecard').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.scorecard().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the scorecard.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the scorecard.'));
      },
    });
  }
}
