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

import { asOfIso, isPolicyChange } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReopen } from '../../types/discovery.types';

/**
 * Reopen decisions: a correction raised on a finding of an ENDED investigation after it ended reopens it ONCE as a Revisit
 * when material; not material, already open and already revisited are recorded with the engine's reason.
 */
@Component({
  selector: 'app-discovery-reopens',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Reopens</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter reopen decisions">
      <label>
        Decision
        <select class="input" name="decision" [(ngModel)]="decision" data-testid="dq-ro-decision">
          <option value="">Any</option>
          <option value="Reopened">Reopened</option>
          <option value="NotMaterial">Not material</option>
          <option value="AlreadyOpen">Already open</option>
          <option value="AlreadyRevisited">Already revisited</option>
        </select>
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="dq-ro-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No correction has reached an ended investigation."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Reopen decisions">
        <table class="tbl" data-testid="dq-ro-table">
          <caption class="sr-only">
            Reopen decisions
          </caption>
          <thead>
            <tr>
              <th scope="col">Prior investigation</th>
              <th scope="col">Correction</th>
              <th scope="col">Decision</th>
              <th scope="col">Reason</th>
              <th scope="col">Raised (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr [attr.data-testid]="'dq-ro-row-' + r.id">
                <td>
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/investigations',
                      r.priorInvestigationId,
                    ]"
                    >#{{ r.priorInvestigationId }}</a
                  >
                </td>
                <td class="small">
                  <code>{{ r.correctionKey }}</code>
                  @if (r.findingId) {
                    ·
                    <a [routerLink]="['/research-studio/intelligence/findings', r.findingId]"
                      >finding #{{ r.findingId }}</a
                    >
                  }
                </td>
                <td>
                  <span
                    class="pill"
                    [class]="'pill tone-' + (r.decision === 'Reopened' ? 'ok' : 'muted')"
                    >{{ r.decision }}</span
                  >
                  @if (r.reopenedInvestigationId) {
                    →
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        r.reopenedInvestigationId,
                      ]"
                      >#{{ r.reopenedInvestigationId }}</a
                    >
                  }
                </td>
                <td class="small">{{ r.reason }}</td>
                <td>{{ utc(r.correctionRaisedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class DiscoveryReopensPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly utc = utc;
  decision = '';
  asOf = '';
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<DiscoveryReopen>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe((t) => {
        // A policy change moves budgets only (the status view): this queue did not change.
        if (!isPolicyChange(t.kind)) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .reopens({ decision: this.decision || null, asOf: asOfIso(this.asOf), itemCountPerPage: 100 })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the reopen decisions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the reopen decisions.'));
        },
      });
  }
}
