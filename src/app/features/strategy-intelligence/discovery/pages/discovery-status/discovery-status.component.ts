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
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  asOfIso,
  exhausted,
  isMonth,
  monthKey,
  pctText,
  resourceText,
} from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryQueueBudget, DiscoveryStatus } from '../../types/discovery.types';

/**
 * The month's queues: switches and mode, the policy version and its shares, the monthly budget, and per queue the
 * allotment, charges, open reservations and headroom (headroom is computed by the engine: allotment − charges − the
 * unspent part of open reservations). Below, the stored budget rows per month × queue × policy version, as known at an
 * optional `asOf` (a policy change writes new rows; the old allotment stays readable as of its time).
 */
@Component({
  selector: 'app-discovery-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Status</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state [state]="statusPanel()" (retry)="load()" />
    @if (s(); as s) {
      <section class="panel" aria-labelledby="dq-st-h" data-testid="dq-status">
        <h3 id="dq-st-h">{{ month(s.periodStartUtc) }} · policy v{{ s.policyVersion }}</h3>
        <p class="small">
          <span
            class="pill"
            [class]="'pill tone-' + (s.enabled && s.platformEnabled ? 'ok' : 'warn')"
            data-testid="dq-switch"
          >
            {{ s.enabled && s.platformEnabled ? 'on' : 'off' }}
          </span>
          platform {{ s.platformEnabled ? 'on' : 'off' }} · organisation
          {{ s.enabled ? 'on' : 'off' }} · mode
          <strong data-testid="dq-mode">{{ s.mode }}</strong>{{
            s.mode === 'Report' ? ' (records what Enforce would refuse; nothing is refused)' : ''
          }}
          · source {{ s.source }}
        </p>
        <p class="small" data-testid="dq-shares">
          Shares: Explore {{ pct(s.shares.explore) }} · Challenge {{ pct(s.shares.challenge) }} ·
          Revisit {{ pct(s.shares.revisit) }} —
          <a routerLink="/research-studio/intelligence/programmes">change on the research policy</a>
        </p>
        <p class="small" data-testid="dq-monthly">Monthly budget: {{ res(s.monthlyBudget) }}</p>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Queues this month">
          <table class="tbl" data-testid="dq-queues">
            <caption class="sr-only">
              Per queue: allotted, charged, open reserved and headroom
            </caption>
            <thead>
              <tr>
                <th scope="col">Queue</th>
                <th scope="col">Allotted</th>
                <th scope="col">Charged</th>
                <th scope="col">Open reserved</th>
                <th scope="col">Headroom</th>
                <th scope="col">Open investigations</th>
              </tr>
            </thead>
            <tbody>
              @for (q of s.queues; track q.queue) {
                <tr [attr.data-testid]="'dq-queue-' + q.queue">
                  <th scope="row">
                    {{ q.queue }}
                    <span class="small muted">{{ pct(q.share) }} · v{{ q.policyVersion }}</span>
                    @if (!q.stored) {
                      <div class="small muted">computed now (not stored yet)</div>
                    }
                  </th>
                  <td class="small">{{ res(q.allotted) }}</td>
                  <td class="small">{{ res(q.charged) }}</td>
                  <td class="small">{{ res(q.openReserved) }}</td>
                  <td class="small">
                    {{ res(q.headroom) }}
                    @if (exhausted(q.headroom)) {
                      <span class="pill tone-warn">exhausted for at least one resource</span>
                    }
                  </td>
                  <td>{{ q.openInvestigations }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }

    <section class="panel" aria-labelledby="dq-bud-h">
      <h3 id="dq-bud-h">Budget rows</h3>
      <form class="filters" (ngSubmit)="loadBudgets()" aria-label="Filter budget rows">
        <label>
          Month (yyyy-MM)
          <input
            class="input"
            name="period"
            placeholder="2026-12"
            [(ngModel)]="period"
            data-testid="dq-bud-period"
          />
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-bud-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="small bad" role="alert">{{ problem() }}</span>
        }
      </form>
      <app-rs-panel-state
        [state]="budgets()"
        (retry)="loadBudgets()"
        emptyText="No budget row stored for this filter."
      />
      @if (budgets().data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Budget rows">
          <table class="tbl" data-testid="dq-budgets">
            <caption class="sr-only">
              Budget rows by month, queue and policy version
            </caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Queue</th>
                <th scope="col">Policy</th>
                <th scope="col">Share</th>
                <th scope="col">Allotted</th>
                <th scope="col">Known (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (b of budgets().data!; track b.id) {
                <tr [attr.data-testid]="'dq-budget-' + b.id">
                  <td>{{ month(b.periodStartUtc) }}</td>
                  <td>{{ b.queue }}</td>
                  <td>v{{ b.policyVersion }}</td>
                  <td>{{ pct(b.share) }}</td>
                  <td class="small">{{ res(b.allotted) }}</td>
                  <td>{{ utc(b.knownAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class DiscoveryStatusPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly pct = pctText;
  readonly res = resourceText;
  readonly exhausted = exhausted;
  readonly month = monthKey;
  readonly utc = utc;
  period = '';
  asOf = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly status = signal<PanelState<DiscoveryStatus>>(LOADING);
  readonly budgets = signal<PanelState<DiscoveryQueueBudget[]>>(LOADING);
  readonly statusPanel = computed(() =>
    this.status().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.status(),
  );
  readonly s = computed(() => (this.status().status === 'ready' ? this.status().data : null));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.status().status !== 'ready') this.status.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.status.set(envelopeState(r, 'The engine refused the discovery status.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.status.set(failureState(e, 'Could not load the discovery status.'));
      },
    });
    this.loadBudgets();
  }

  loadBudgets(): void {
    const p = this.period.trim();
    if (p && !isMonth(p)) {
      this.problem.set('The month is yyyy-MM.');
      return;
    }
    this.problem.set(null);
    this.api.budgets({ period: p || null, asOf: asOfIso(this.asOf) }).subscribe({
      next: (r) => this.budgets.set(envelopeState(r, 'The engine refused the budget rows.')),
      error: (e) => this.budgets.set(failureState(e, 'Could not load the budget rows.')),
    });
  }
}
