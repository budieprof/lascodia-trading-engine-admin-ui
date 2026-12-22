import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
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

import { SdRetirementViewComponent } from '../../components/sd-retirement-view/sd-retirement-view.component';
import { DOSSIER_AREA, withHidden } from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyRetirement } from '../../types/dossier.types';

/**
 * One retirement review (`GET retirements/{id}?asOf`, smx.read): the full diagnosis (checks, claims, negative knowledge,
 * reopen triggers with RI-10 stop links, what it affects, what the data cannot say). As of an instant before the diagnosis,
 * it reads awaiting. `smx.manage` may propose a rehabilitation from a diagnosed review.
 */
@Component({
  selector: 'app-sd-retirement',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    SdRetirementViewComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Retirement review #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Read the review as of an instant">
      <label>
        As of (UTC, optional)
        <input
          class="input"
          type="datetime-local"
          name="asof"
          [(ngModel)]="asOf"
          data-testid="sd-rv-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this review."
    />
    @if (state().data; as r) {
      <p class="small">
        <a [routerLink]="[area, 'strategies', r.strategyId]"
          >The dossier of strategy #{{ r.strategyId }}</a
        >
      </p>
      <app-sd-retirement-view [review]="r" [link]="false" [canPropose]="canManage" />
    }
  `,
})
export class SdRetirementPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  asOf = '';
  readonly id = signal('');
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyRetirement>>(IDLE);

  ngOnInit(): void {
    const snap = this.route.snapshot;
    this.id.set(snap.paramMap.get('id') ?? '');
    const a = snap.queryParamMap?.get('asOf');
    if (a) this.asOf = a.slice(0, 16);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('retirements')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such review id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.retirement(id, asOfIso(this.asOf)).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(withHidden(envelopeState(r, 'The review could not be read.'), 'review'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(withHidden(failureState(e, 'The review could not be read.'), 'review'));
      },
    });
  }
}
