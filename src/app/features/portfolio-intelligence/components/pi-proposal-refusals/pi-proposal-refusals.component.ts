import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RkChipComponent, RkSectionComponent, utcStamp } from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { proposalRefusalCause } from '../../model/pi-govern';
import { failureKindText, withUnavailableText } from '../../model/pi-govern-view';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type { PortfolioApplicationRefusal } from '../../types/pi-govern.types';

const PAGE = 50;

/**
 * Decisions refused at PROPOSAL time because of their source comparison (`GET applications/refusals`, portfolio.read, feat/ri
 * 16180fd31): the comparison was not Completed, or the proposal's verdict was not ShadowCandidate. Recorded as history rows —
 * there is NO application for them, so nothing was ever queued against a live account. Narrowed to an account and / or a
 * decision when the host passes them; paged (never silently capped); re-read whenever the host bumps `refreshKey`.
 * Its own titled section ("Refused at proposal") so it never reads as part of the host's allocation or list.
 */
@Component({
  selector: 'app-pi-proposal-refusals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PiStateComponent, RkChipComponent, RkSectionComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <rk-section
      title="Refused at proposal"
      [count]="total()"
      countNoun="refusals"
      hint="Only a Completed comparison whose proposal is a ShadowCandidate can become an application; anything else is a recorded refusal, never a change to an account."
      [flush]="rows().length > 0"
      testId="pi-proposal-refusals"
    >
      <app-pi-state
        [state]="na(state())"
        shape="table"
        [count]="3"
        [compact]="true"
        emptyText="No proposal refused by its source comparison."
        unavailableTestId="pi-pr-unavailable"
        (retry)="load()"
      />
      @if (rows().length) {
        <div
          class="rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Refused at proposal table"
        >
          <table class="rk-table">
            <caption class="sr-only">
              Proposals refused by their source comparison, newest first · times in UTC
            </caption>
            <thead>
              <tr>
                <th scope="col">When (UTC)</th>
                <th scope="col">Decision</th>
                <th scope="col">Account</th>
                <th scope="col">Comparison</th>
                <th scope="col">Why</th>
                <th scope="col">Reason (engine's words)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr [attr.data-testid]="'pi-pr-' + r.id">
                  <td class="muted">{{ stamp(r.atUtc) }}</td>
                  <td>
                    <a [routerLink]="decision(r.decisionId)">#{{ r.decisionId }}</a>
                  </td>
                  <td>
                    @if (account(r.tradingAccountId); as link) {
                      <a [routerLink]="link">#{{ r.tradingAccountId }}</a>
                    } @else {
                      <span class="muted">not recorded</span>
                    }
                  </td>
                  <td>
                    @if (comparison(r.comparisonId); as link) {
                      <a [routerLink]="link">#{{ r.comparisonId }}</a>
                    } @else {
                      <span class="muted">not recorded</span>
                    }
                  </td>
                  <td>
                    <rk-chip tone="warn" [label]="kindText(r.failureKind)" size="sm" />
                    <div class="small" [attr.data-testid]="'pi-pr-cause-' + r.id">
                      {{ cause(r) }}
                    </div>
                  </td>
                  <td class="small">
                    {{ r.reason }}
                    @if (r.summary) {
                      <div class="muted">{{ r.summary }}</div>
                    }
                    <div class="muted">{{ r.actor }} · rule {{ r.ruleVersion }}</div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (pages() > 1) {
          <div class="pager" style="padding: 6px 14px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span class="small">
              {{ from() }}–{{ to() }} of {{ total() }} refusals · page {{ page() }} of {{ pages() }}
            </span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </div>
        }
      }
    </rk-section>
  `,
})
export class PiProposalRefusalsComponent implements OnChanges, OnInit {
  private readonly api = inject(PiGovernApiService);

  readonly accountId = input<number | null>(null);
  readonly decisionId = input<number | null>(null);
  /** Bumped by the host's refresh: the refusals are re-read with the page. */
  readonly refreshKey = input(0);

  readonly stamp = (iso: string) => utcStamp(iso);
  readonly cause = proposalRefusalCause;
  readonly kindText = failureKindText;
  readonly na = (s: PiState<PagedData<PortfolioApplicationRefusal>>) =>
    withUnavailableText(s, 'This engine does not record propose-time refusals.');
  readonly decision = (id: number) => piRoute.decision(id) ?? [];
  readonly account = piAccountRoute;
  readonly comparison = piRoute.comparison;
  readonly page = signal(1);
  readonly state = signal<PiState<PagedData<PortfolioApplicationRefusal>>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed<number | null>(() =>
    this.state().status === 'ready'
      ? (this.state().data?.pager?.totalItemCount ?? this.rows().length)
      : null,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil((this.total() ?? 0) / PAGE)));
  readonly from = computed(() => (this.page() - 1) * PAGE + 1);
  readonly to = computed(() => (this.page() - 1) * PAGE + this.rows().length);

  /** Set by the first input change; a host that binds no input still gets its first read (ngOnInit). */
  private started = false;

  ngOnChanges(): void {
    this.started = true;
    this.page.set(1);
    this.load();
  }

  ngOnInit(): void {
    if (!this.started) {
      this.started = true;
      this.load();
    }
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(): void {
    this.state.set(LOADING);
    this.api
      .refusals({
        accountId: this.accountId(),
        decisionId: this.decisionId(),
        // page 1 is the request it always was (no page parameter); later pages name theirs
        ...(this.page() > 1 ? { currentPage: this.page() } : {}),
        itemCountPerPage: PAGE,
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
