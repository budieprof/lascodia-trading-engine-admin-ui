import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { PortfolioIntelligenceStatusDto } from '../../types/pi.types';

/**
 * Portfolio Intelligence admin (`portfolio.admin`): the organisation's switch (`PortfolioIntelligence:Enabled`), the
 * opportunity-capture switch and breaker of this API process, the stream backlog and the timelines. The engine exposes
 * no pause / resume yet (plan §9 `POST admin/pause|resume` belongs to later phases): the page says so rather than offer
 * a control that would answer 404. Capture never blocks an order — a breaker fails closed to "no capture".
 */
@Component({
  selector: 'app-pi-admin',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-admin-title">
      <div class="panel__head">
        <h2 id="pi-admin-title">Admin — capture, stream and timelines</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <p class="muted small">
        Runbook: <code>docs/runbooks/portfolio-intelligence-operations.md</code> (engine
        repository). Pause / resume and the level ceilings are not exposed by this engine yet (plan
        §9, later phases); the organisation switch is the layered setting
        <code>PortfolioIntelligence:Enabled</code> (Organisation → Settings).
      </p>
      <app-rs-panel-state
        [state]="state()"
        emptyText="The engine returned no status."
        (retry)="load()"
      />
      @if (state().data; as s) {
        <dl class="kv" data-testid="pi-admin-status">
          <dt>This organisation</dt>
          <dd [class.warn]="!s.enabled" data-testid="pi-admin-enabled">
            {{
              s.enabled
                ? 'Enabled (timelines and reconciliations are built)'
                : 'Off — capture continues; timelines are not built'
            }}
          </dd>
          <dt>Opportunity capture</dt>
          <dd
            [class.bad]="!s.captureEnabled || s.captureBreakerOpen"
            data-testid="pi-admin-capture"
          >
            {{ s.captureEnabled ? 'On' : 'Off' }} · breaker
            {{ s.captureBreakerOpen ? 'OPEN (capture paused, orders unaffected)' : 'closed' }} ·
            budget {{ s.captureBudgetMs }} ms per decision
          </dd>
          <dt>Capture first seen</dt>
          <dd>{{ s.captureFirstSeenUtc ? utc(s.captureFirstSeenUtc) : 'never' }}</dd>
          <dt>Outbox backlog</dt>
          <dd [class.warn]="s.outboxPending > 0" data-testid="pi-admin-backlog">
            {{ s.outboxPending }} pending, {{ s.outboxParked }} parked
            @if (s.oldestPendingStagedUtc) {
              · oldest staged {{ utc(s.oldestPendingStagedUtc) }}
            }
          </dd>
          <dt>Records</dt>
          <dd>{{ s.records }}</dd>
          <dt>Timelines</dt>
          <dd>
            {{ s.accountsWithTimeline }} account(s) · last build
            {{ s.lastTimelineBuildUtc ? utc(s.lastTimelineBuildUtc) : 'never' }}
          </dd>
        </dl>
        <p class="muted small">Process switches are those of the API process that answered.</p>
      }
    </section>
  `,
})
export class PiAdminPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly state = signal<PanelState<PortfolioIntelligenceStatusDto>>(LOADING);
  readonly loading = signal(false);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('admin').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The engine refused the status.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'Could not load the status.'));
      },
    });
  }
}
