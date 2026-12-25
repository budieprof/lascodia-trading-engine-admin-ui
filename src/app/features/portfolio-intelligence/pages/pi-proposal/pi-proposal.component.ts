import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  utcStamp,
  verdictState,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  hiddenOrMissing,
  linkStateOf,
} from '../../model/pi-availability';
import {
  blockingEntries,
  critiqueOf,
  proposalAppliedText,
  proposalState,
} from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { piAccountRoute, piRoute, riRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { PortfolioProposalDto } from '../../types/pi-investigate.types';

/**
 * One proposal: the alternative selected, the decision rule's verdict and disposition, the effective disposition and the
 * Critic's coverage — a HELD proposal shows every blocking entry of RI-9's typed objection register (id, kind, summary)
 * that holds it at Keep / Defer. The rationale is the agent's words (untrusted text, shown as such). Never applied: the
 * page says so once, in its lede, in a neutral tone (it is the normal state, not a warning).
 */
@Component({
  selector: 'app-pi-proposal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .untrusted {
        margin: 0;
        border: 1px dashed var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        padding: 8px 10px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .untrusted-label {
        margin: 0 0 4px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .lede {
        margin: 0;
        font-size: 13px;
        color: var(--text-secondary);
      }
      .rel {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .rel .kind {
        display: block;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div data-testid="pi-prop-invalid">
        <app-pi-state [state]="invalidState">
          “{{ raw }}” is not a proposal id.
          <a routerLink="/portfolio-intelligence/proposals">All proposals</a>
        </app-pi-state>
      </div>
    } @else if (p(); as p) {
      <rk-page-shell
        [eyebrow]="'Proposal #' + p.id + ' · comparison #' + p.comparisonId"
        [title]="p.alternativeLabel"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="3"
        [asOf]="readAt()"
        source="engine proposal record"
        [rail]="true"
        railLabel="Related records"
        testId="pi-prop-page"
      >
        <ng-container rkStatus>
          <span data-testid="pi-prop-status"><rk-chip [state]="status()" /></span>
          <span class="small muted">effective</span>
          <span data-testid="pi-prop-effective"
            ><rk-chip tone="neutral" [label]="p.effectiveDisposition"
          /></span>
        </ng-container>
        <p rkLede class="lede" data-testid="pi-prop-not-applied" role="note">
          {{ appliedText() }}
        </p>
        <ng-container rkActions>
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/proposals">All proposals</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>

        <div class="pi-stack">
          <rk-section
            title="Critic coverage"
            hint="The objection-register entries that hold this proposal, as RI-9's Critic recorded them."
            [tone]="blocking().length ? 'bad' : null"
            [count]="critique() ? blocking().length : null"
            countNoun="blocking entries"
            testId="pi-prop-critique"
          >
            @if (critique(); as c) {
              @if (blocking().length) {
                <p class="small">
                  {{ blocking().length }} blocking
                  {{ blocking().length === 1 ? 'entry' : 'entries' }} in
                  <code>{{ c.register ?? 'the objection register' }}</code>
                  ({{ c.portfolio ?? 'unknown' }} portfolio,
                  {{ c.unresolved ?? 'unknown' }} unresolved) hold it at
                  {{ p.effectiveDisposition }}.
                </p>
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Blocking objections table"
                >
                  <table class="rk-table">
                    <caption class="sr-only"> Blocking objection-register entries </caption>
                    <thead>
                      <tr>
                        <th scope="col">Kind</th>
                        <th scope="col">Entry</th>
                        <th scope="col">Objection</th>
                        <th scope="col">Effect</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (b of blocking(); track b.id) {
                        <tr [attr.data-testid]="'pi-prop-objection-' + b.id">
                          <td><rk-chip tone="bad" size="sm" [label]="b.kind" /></td>
                          <td>
                            #{{ b.id }}
                            @if (p.investigationId) {
                              <div class="small">
                                <a [routerLink]="riRoute.investigation(p.investigationId)"
                                  >in investigation #{{ p.investigationId }}</a
                                >
                              </div>
                            }
                          </td>
                          <td class="small">{{ b.summary }}</td>
                          <td><rk-chip tone="bad" size="sm" label="Blocking" /></td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else if (c.reviewed) {
                <p class="small">
                  Reviewed by the Critic: no blocking entry in <code>{{ c.register }}</code>.
                </p>
              } @else if (c.reason) {
                <p class="small">{{ c.reason }}</p>
              } @else {
                <p class="small muted">The critique record is not readable.</p>
              }
            } @else {
              <p class="small muted">Not reviewed yet.</p>
            }
          </rk-section>

          <rk-section
            title="Rationale"
            hint="The PortfolioAnalyst's own words for choosing this alternative."
          >
            <p class="untrusted-label">Agent text — shown as written, not verified.</p>
            <p class="untrusted small" data-testid="pi-prop-rationale">{{ p.rationale }}</p>
          </rk-section>
        </div>

        <div rkRail class="pi-stack">
          <rk-section title="Related records" [level]="3">
            <ul class="rel">
              <li>
                <span class="kind">Comparison</span>
                <a
                  [routerLink]="piRoute.comparison(p.comparisonId)"
                  [queryParams]="{ view: 'alternatives' }"
                  >#{{ p.comparisonId }} · alternative #{{ p.alternativeId }}</a
                >
              </li>
              <li>
                <span class="kind">Commission</span>
                @if (link(p.commissionId, p.commissionLink) === 'linked') {
                  <a [routerLink]="piRoute.commission(p.commissionId)">#{{ p.commissionId }}</a>
                } @else {
                  <span class="muted">{{
                    absentText(p.commissionId, p.commissionLink, hidden)
                  }}</span>
                }
              </li>
              <li>
                <span class="kind">Investigation</span>
                @if (link(p.investigationId, p.investigationLink) === 'linked') {
                  <a [routerLink]="riRoute.investigation(p.investigationId)"
                    >#{{ p.investigationId }}</a
                  >
                } @else {
                  <span class="muted">{{
                    absentText(p.investigationId, p.investigationLink, 'none')
                  }}</span>
                }
              </li>
              <li>
                <span class="kind">Account</span>
                @if (accountRoute(p.tradingAccountId); as r) {
                  <a [routerLink]="r">Account #{{ p.tradingAccountId }}</a>
                } @else {
                  <span class="muted">none</span>
                }
              </li>
            </ul>
          </rk-section>
        </div>
      </rk-page-shell>
    } @else {
      <app-pi-state
        [state]="state()"
        shape="facts"
        unavailableTestId="pi-prop-unavailable"
        (retry)="load()"
      >
        <a routerLink="/portfolio-intelligence/proposals">All proposals</a>
      </app-pi-state>
    }
  `,
})
export class PiProposalPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one (the engine sends no link state here). */
  readonly hidden = HIDDEN_OR_MISSING;
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly invalidState = { status: 'notFound', message: null } as const;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioProposalDto>>(LOADING);
  readonly p = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly critique = computed(() => (this.p() ? critiqueOf(this.p()!) : null));
  readonly blocking = computed(() => blockingEntries(this.critique()));
  readonly appliedText = computed(() => (this.p() ? proposalAppliedText(this.p()!) : ''));
  readonly status = computed(() => proposalState(this.p()?.status));

  readonly trail = computed<RkCrumb[]>(() => {
    const p = this.p();
    if (!p) return [];
    const t: RkCrumb[] = [];
    if (p.tradingAccountId)
      t.push({
        kind: 'Account',
        label: `#${p.tradingAccountId}`,
        route: piAccountRoute(p.tradingAccountId)!,
      });
    t.push({
      kind: 'Comparison',
      label: `#${p.comparisonId}`,
      route: piRoute.comparison(p.comparisonId)!,
    });
    if (p.commissionId && linkStateOf(p.commissionId, p.commissionLink) === 'linked')
      t.push({
        kind: 'Commission',
        label: `#${p.commissionId}`,
        route: piRoute.commission(p.commissionId)!,
      });
    t.push({ kind: 'Proposal', label: `#${p.id}` });
    return t;
  });

  /** The verdict chain as facts (brief B5: it was one prose sentence). */
  readonly facts = computed<RkFact[]>(() => {
    const p = this.p();
    if (!p) return [];
    return [
      {
        label: 'Computed verdict',
        value: p.computedVerdict,
        state: verdictState(p.computedVerdict),
      },
      { label: 'Computed disposition', value: p.computedDisposition },
      {
        label: 'Effective disposition',
        value: p.effectiveDisposition,
        aside: 'recorded, not applied',
      },
      {
        label: 'Comparison',
        value: `#${p.comparisonId}`,
        route: piRoute.comparison(p.comparisonId) ?? undefined,
        aside: `alternative #${p.alternativeId}`,
      },
      this.linkFact(
        'Commission',
        p.commissionId,
        p.commissionLink,
        piRoute.commission(p.commissionId),
        HIDDEN_OR_MISSING,
        'pi-prop-commission-hidden',
      ),
      this.linkFact(
        'Investigation',
        p.investigationId,
        p.investigationLink,
        riRoute.investigation(p.investigationId),
        'none',
        'pi-prop-investigation-absent',
      ),
      { label: 'Recorded by', value: p.createdBy, mono: true },
      { label: 'Recorded', value: utcStamp(p.createdAtUtc) },
      { label: 'Updated', value: utcStamp(p.updatedAtUtc) },
    ];
  });

  readonly link = linkStateOf;

  /**
   * The words for a link that is not one (contract §12): `withheld` = "withheld (hidden from you)", `none` = "none"; an
   * older engine without the state keeps `legacy` (the commission's "hidden from you or does not exist").
   */
  absentText(id: number | null, state: string | null | undefined, legacy: string): string {
    const k = linkStateOf(id, state);
    return k === 'withheld' ? 'withheld (hidden from you)' : k === 'none' ? 'none' : legacy;
  }

  private linkFact(
    label: string,
    id: number | null,
    state: string | null | undefined,
    route: (string | number)[] | null,
    legacy: string,
    absentTestId: string,
  ): RkFact {
    const linked = linkStateOf(id, state) === 'linked';
    return linked
      ? { label, value: `#${id}`, route: route ?? undefined }
      : { label, value: null, empty: this.absentText(id, state, legacy), testId: absentTestId };
  }

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('proposals').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  accountRoute(id: number | null): (string | number)[] | null {
    return piAccountRoute(id);
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.proposal(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(
          hiddenOrMissing(piEnvelope(r, 'The engine refused the proposal.'), 'proposal'),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(hiddenOrMissing(piFailure(e, 'Could not load the proposal.'), 'proposal'));
      },
    });
  }
}
