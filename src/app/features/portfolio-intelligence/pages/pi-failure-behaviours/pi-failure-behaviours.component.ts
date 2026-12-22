import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { ATTEMPT_OUTCOME_TONE } from '../../model/pi-govern';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type { FailureResponse } from '../../types/pi-govern.types';

/** FR-P22 (`GET govern/failure-behaviours`, portfolio.read): one defined, tested response per failure of governed application. */
@Component({
  selector: 'app-pi-failure-behaviours',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Failure behaviours</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      What happens when something goes wrong while a change is applied to a live account. Common to
      all: at most one effective change per decision, no excess capacity, no order, a complete audit
      trail; protective management and exits are untouched.
    </p>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-fb-unavailable">
        <strong>Not available yet.</strong> This engine does not serve governed application (PI-6)
        yet.
      </p>
    } @else {
      <app-rs-panel-state
        [state]="panel()"
        (retry)="load()"
        emptyText="No failure behaviour listed."
      />
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Failure behaviours">
        <table class="tbl" data-testid="pi-fb-table">
          <caption class="sr-only">
            Each failure kind with its defined response
          </caption>
          <thead>
            <tr>
              <th scope="col">Failure</th>
              <th scope="col">What should happen</th>
              <th scope="col">Response</th>
              <th scope="col">Outcome · status</th>
              <th scope="col">Protective management</th>
            </tr>
          </thead>
          <tbody>
            @for (f of rows(); track f.kind) {
              <tr [attr.data-testid]="'pi-fb-' + f.kind">
                <th scope="row">{{ f.kind }}</th>
                <td class="small">{{ f.vision }}</td>
                <td class="small">{{ f.response }}</td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[f.outcome] ?? 'muted')">{{
                    f.outcome
                  }}</span>
                  {{ f.status ?? '' }}
                </td>
                <td>{{ f.protectiveUnaffected ? 'unaffected' : 'AFFECTED' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class PiFailureBehavioursPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  readonly tone = ATTEMPT_OUTCOME_TONE;
  readonly loading = signal(false);
  readonly state = signal<PiState<FailureResponse[]>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data ?? []) : [],
  );

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.state.set(LOADING);
    this.api.failureBehaviours().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the failure behaviours.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the failure behaviours.'));
      },
    });
  }
}
