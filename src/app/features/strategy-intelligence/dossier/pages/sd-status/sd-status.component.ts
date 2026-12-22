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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SITUATION_TONE, situationText } from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import { RETIREMENT_SITUATIONS, type StrategyIntelligenceStatus } from '../../types/dossier.types';

/**
 * Status (`GET lifecycle/status`, smx.read): the platform / worker / organisation switches, admission-record coverage (and how
 * many were backfilled), reviews awaiting their mandatory response, diagnoses by situation (all five plus insufficient
 * evidence, zero shown as zero) and open rehabilitations.
 */
@Component({
  selector: 'app-sd-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Status</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state [state]="state()" (retry)="load()" />
    @if (state().data; as s) {
      <section class="panel" aria-labelledby="sd-st-sw-h" data-testid="sd-st-switches">
        <h3 id="sd-st-sw-h">Switches</h3>
        <dl class="kv">
          <dt>Platform</dt>
          <dd>{{ s.platformEnabled ? 'on' : 'off' }}</dd>
          <dt>Worker</dt>
          <dd>{{ s.workerEnabled ? 'on' : 'off' }}</dd>
          <dt>This organisation</dt>
          <dd data-testid="sd-st-enabled">
            {{ s.organisationEnabled ? 'on' : 'off' }}
            <span class="small muted">({{ s.source }})</span>
          </dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="sd-st-c-h" data-testid="sd-st-coverage">
        <h3 id="sd-st-c-h">Records</h3>
        <dl class="kv">
          <dt>Strategies with an admission record</dt>
          <dd data-testid="sd-st-covered">
            {{ s.strategiesWithAdmissionRecord }} of {{ s.strategies }}
          </dd>
          <dt>Backfilled records</dt>
          <dd>
            {{ s.backfilledRecords }}
            <span class="small muted">(reconstructed from what was recorded then)</span>
          </dd>
          <dt>Reviews awaiting their mandatory response</dt>
          <dd data-testid="sd-st-awaiting">{{ s.reviewsAwaitingMandatoryResponse }}</dd>
          <dt>Reviews diagnosed</dt>
          <dd>{{ s.reviewsDiagnosed }}</dd>
          <dt>Open rehabilitations</dt>
          <dd>
            <a routerLink="rehabilitations">{{ s.openRehabilitations }}</a>
          </dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="sd-st-d-h" data-testid="sd-st-situations">
        <h3 id="sd-st-d-h">Diagnoses by situation</h3>
        <ul class="plain">
          @for (k of situations; track k) {
            <li [attr.data-testid]="'sd-st-sit-' + k">
              <span class="pill" [class]="'pill tone-' + (tone[k] ?? 'muted')">{{
                situationText(k)
              }}</span>
              {{ s.diagnosesBySituation[k] ?? 0 }}
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class SdStatusPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly situations = RETIREMENT_SITUATIONS;
  readonly tone = SITUATION_TONE;
  readonly situationText = situationText;
  readonly state = signal<PanelState<StrategyIntelligenceStatus>>(LOADING);
  readonly loading = signal(false);
  readonly ready = computed(() => this.state().status === 'ready');

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('status')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.ready()) this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the status.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the status.'));
      },
    });
  }
}
