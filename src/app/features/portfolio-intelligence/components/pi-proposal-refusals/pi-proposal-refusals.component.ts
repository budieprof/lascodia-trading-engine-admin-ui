import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { proposalRefusalCause } from '../../model/pi-govern';
import { utc } from '../../model/pi-logic';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type { PortfolioApplicationRefusal } from '../../types/pi-govern.types';

/**
 * Decisions refused at PROPOSAL time because of their source comparison (`GET applications/refusals`, portfolio.read, feat/ri
 * 16180fd31): the comparison was not Completed, or the proposal's verdict was not ShadowCandidate. Recorded as history rows —
 * there is NO application for them, so nothing was ever queued against a live account. Narrowed to an account and / or a
 * decision when the host passes them.
 */
@Component({
  selector: 'app-pi-proposal-refusals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-pr-h" data-testid="pi-proposal-refusals">
      <h3 id="pi-pr-h">Refused at proposal</h3>
      <p class="small muted">
        Only a Completed comparison whose proposal is a ShadowCandidate can become an application;
        anything else is a recorded refusal, never a change to an account.
      </p>
      @if (state().status === 'unavailable') {
        <p class="small" role="status">This engine does not record propose-time refusals.</p>
      } @else {
        <app-rs-panel-state
          [state]="panel()"
          (retry)="load()"
          emptyText="No proposal refused by its source comparison."
        />
      }
      @if (rows().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Refused proposals">
          <table class="tbl">
            <caption class="sr-only">
              Proposals refused by their source comparison, newest first · times in UTC
            </caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Decision · account</th>
                <th scope="col">Why</th>
                <th scope="col">Reason (engine)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr [attr.data-testid]="'pi-pr-' + r.id">
                  <td>{{ utc(r.atUtc) }}</td>
                  <td>
                    <a [routerLink]="['/portfolio-intelligence/decisions', r.decisionId]"
                      >decision #{{ r.decisionId }}</a
                    >
                    @if (r.tradingAccountId) {
                      ·
                      <a [routerLink]="['/portfolio-intelligence/accounts', r.tradingAccountId]"
                        >account #{{ r.tradingAccountId }}</a
                      >
                    }
                    @if (r.comparisonId) {
                      ·
                      <a [routerLink]="['/portfolio-intelligence/comparisons', r.comparisonId]"
                        >comparison #{{ r.comparisonId }}</a
                      >
                    }
                  </td>
                  <td>
                    <span class="pill tone-bad">{{ r.failureKind }}</span>
                    <span class="small" [attr.data-testid]="'pi-pr-cause-' + r.id">{{
                      cause(r)
                    }}</span>
                  </td>
                  <td class="small">
                    {{ r.reason }} <span class="muted">({{ r.actor }}, {{ r.ruleVersion }})</span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class PiProposalRefusalsComponent implements OnChanges {
  private readonly api = inject(PiGovernApiService);

  readonly accountId = input<number | null>(null);
  readonly decisionId = input<number | null>(null);

  readonly utc = utc;
  readonly cause = proposalRefusalCause;
  readonly state = signal<PiState<PagedData<PortfolioApplicationRefusal>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    this.state.set(LOADING);
    this.api
      .refusals({
        accountId: this.accountId(),
        decisionId: this.decisionId(),
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) =>
          this.state.set(
            piEnvelope(r, 'The engine refused the refusals.', (d) => !d?.data?.length),
          ),
        error: (e) => this.state.set(piFailure(e, 'Could not load the refusals.')),
      });
  }
}
