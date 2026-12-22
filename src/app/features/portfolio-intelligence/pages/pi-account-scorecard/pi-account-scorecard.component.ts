import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiScorecardViewComponent } from '../../components/pi-scorecard-view/pi-scorecard-view.component';
import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import type { ScorecardReport } from '../../types/pi-observe.types';

/** The account’s PI-5 scorecard (FR-P24, `GET accounts/{id}/scorecard`; another organisation’s account is `-14`, portfolio.read): prospective scores only, with denominators. */
@Component({
  selector: 'app-pi-account-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent, RefreshButtonComponent, PiScorecardViewComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Scorecard — this account</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-sc-unavailable">
        <strong>Not available yet.</strong> This engine does not serve the PI-5 scorecard yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
    }
    @if (state().status === 'ready' && state().data; as r) {
      <app-pi-scorecard-view [report]="r" />
    }
  `,
})
export class PiAccountScorecardPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly loading = signal(false);
  readonly state = signal<PiState<ScorecardReport>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('scorecard').subscribe((t) => {
        if (t.event?.tradingAccountId == null || t.event.tradingAccountId === this.ctx.accountId())
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.scorecard(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the scorecard.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the scorecard.'));
      },
    });
  }
}
