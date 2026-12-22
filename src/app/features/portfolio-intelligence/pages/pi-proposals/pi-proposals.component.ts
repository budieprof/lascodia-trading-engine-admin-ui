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
import { LOADING } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { proposalTone } from '../../model/pi-investigate';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import { PROPOSAL_STATUSES, type PortfolioProposalDto } from '../../types/pi-investigate.types';

/**
 * PI-4 proposals: the PortfolioAnalyst's selection of ONE alternative of a completed comparison, its verdict and
 * disposition from the decision rule, and the Critic's coverage (AwaitingCritique → Cleared / Held / Lapsed). A blocking
 * objection holds a proposal at Keep / Defer. NOTHING here is ever shown as applied: the effective disposition is a
 * recommendation recorded for the decision, never an action on an account.
 */
@Component({
  selector: 'app-pi-proposals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Proposals</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">Nothing in this list is applied to an account.</p>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter proposals">
      <label>
        Commission id
        <input
          class="input"
          name="cm"
          inputmode="numeric"
          [(ngModel)]="commissionText"
          data-testid="pi-props-commission"
        />
      </label>
      <label>
        Comparison id
        <input class="input" name="cmp" inputmode="numeric" [(ngModel)]="comparisonText" />
      </label>
      <label>
        Investigation id
        <input class="input" name="inv" inputmode="numeric" [(ngModel)]="investigationText" />
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="pi-props-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-props-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        investigations (PI-4) yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" emptyText="No proposal recorded." />
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Proposals">
        <table class="tbl" data-testid="pi-props-table">
          <caption class="sr-only">
            Proposals, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Proposal</th>
              <th scope="col">Status</th>
              <th scope="col">Verdict → disposition</th>
              <th scope="col">Effective (not applied)</th>
              <th scope="col">From</th>
              <th scope="col">Updated (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (p of rows(); track p.id) {
              <tr [attr.data-testid]="'pi-props-row-' + p.id">
                <td>
                  <a [routerLink]="['/portfolio-intelligence/proposals', p.id]"
                    >#{{ p.id }} {{ p.alternativeLabel }}</a
                  >
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + tone(p.status)">{{ p.status }}</span>
                </td>
                <td class="small">{{ p.computedVerdict }} → {{ p.computedDisposition }}</td>
                <td>{{ p.effectiveDisposition }}</td>
                <td class="small">
                  <a [routerLink]="['/portfolio-intelligence/comparisons', p.comparisonId]"
                    >comparison #{{ p.comparisonId }}</a
                  >
                  @if (p.commissionId) {
                    ·
                    <a [routerLink]="['/portfolio-intelligence/commissions', p.commissionId]"
                      >commission #{{ p.commissionId }}</a
                    >
                  }
                </td>
                <td>{{ utc(p.updatedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class PiProposalsPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = PROPOSAL_STATUSES;
  readonly utc = utc;
  readonly tone = proposalTone;
  commissionText = '';
  comparisonText = '';
  investigationText = '';
  status = '';
  readonly loading = signal(false);
  readonly state = signal<PiState<PagedData<PortfolioProposalDto>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const c = positiveId(q?.get('commissionId'));
    if (c) this.commissionText = String(c);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('proposals').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .proposals({
        commissionId: positiveId(this.commissionText.trim()),
        comparisonId: positiveId(this.comparisonText.trim()),
        investigationId: positiveId(this.investigationText.trim()),
        status: this.status || null,
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            piEnvelope(r, 'The engine refused the proposals.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the proposals.'));
        },
      });
  }
}
