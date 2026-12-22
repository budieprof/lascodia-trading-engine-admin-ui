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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import {
  asPanel,
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  hiddenOrMissing,
} from '../../model/pi-availability';
import {
  blockingEntries,
  critiqueOf,
  proposalAppliedText,
  proposalTone,
} from '../../model/pi-investigate';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { PortfolioProposalDto } from '../../types/pi-investigate.types';

/**
 * One proposal: the alternative selected, the decision rule's verdict and disposition, the effective disposition and the
 * Critic's coverage — a HELD proposal shows every blocking entry of RI-9's typed objection register (id, kind, summary)
 * that holds it at Keep / Defer. The rationale is the agent's words (untrusted text, shown as such). Never applied.
 */
@Component({
  selector: 'app-pi-proposal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .untrusted {
        border: 1px dashed var(--border);
        border-radius: 6px;
        padding: 6px 8px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="pi-prop-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a proposal id.
        <a routerLink="/portfolio-intelligence/proposals">All proposals</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Proposal #{{ id }}</h2>
        <span class="row">
          <a class="small" routerLink="/portfolio-intelligence/proposals">All proposals</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </span>
      </div>
      @if (state().status === 'unavailable') {
        <p class="unavailable" role="status">
          <strong>Not available yet.</strong> This engine does not serve PI-4 yet.
        </p>
      } @else if (state().status !== 'ready') {
        <app-rs-panel-state [state]="panel()" (retry)="load()" />
      }
      @if (p(); as p) {
        <section class="panel" aria-labelledby="pi-prop-h">
          <h3 id="pi-prop-h">{{ p.alternativeLabel }}</h3>
          <p>
            <span
              class="pill"
              [class]="'pill tone-' + tone(p.status)"
              data-testid="pi-prop-status"
              >{{ p.status }}</span
            >
            verdict <strong>{{ p.computedVerdict }}</strong> → disposition
            {{ p.computedDisposition }} · effective
            <strong data-testid="pi-prop-effective">{{ p.effectiveDisposition }}</strong>
          </p>
          <p class="notice notice--warn small" role="note" data-testid="pi-prop-not-applied">
            <span>{{ appliedText() }}</span>
          </p>
          <dl class="kv small">
            <dt>Comparison</dt>
            <dd>
              <a [routerLink]="['/portfolio-intelligence/comparisons', p.comparisonId]"
                >#{{ p.comparisonId }}</a
              >
              · alternative #{{ p.alternativeId }}
            </dd>
            <dt>Commission / investigation</dt>
            <dd>
              @if (p.commissionId) {
                <a [routerLink]="['/portfolio-intelligence/commissions', p.commissionId]"
                  >commission #{{ p.commissionId }}</a
                >
              } @else {
                commission
                <span class="muted" data-testid="pi-prop-commission-hidden">{{ hidden }}</span>
              }
              @if (p.investigationId) {
                ·
                <a
                  [routerLink]="['/research-studio/intelligence/investigations', p.investigationId]"
                  >investigation #{{ p.investigationId }}</a
                >
              }
            </dd>
            <dt>Recorded</dt>
            <dd>
              {{ utc(p.createdAtUtc) }} by <code>{{ p.createdBy }}</code> · updated
              {{ utc(p.updatedAtUtc) }}
            </dd>
          </dl>
          <h4>Rationale (agent text)</h4>
          <p class="untrusted small" data-testid="pi-prop-rationale">{{ p.rationale }}</p>
        </section>

        <section class="panel" aria-labelledby="pi-prop-crit" data-testid="pi-prop-critique">
          <h3 id="pi-prop-crit">Critic coverage</h3>
          @if (critique(); as c) {
            @if (blocking().length) {
              <p class="small">
                {{ blocking().length }} blocking entr(ies) in
                <code>{{ c.register ?? 'the objection register' }}</code> ({{
                  c.portfolio ?? 0
                }}
                portfolio, {{ c.unresolved ?? 0 }} unresolved) hold it at
                {{ p.effectiveDisposition }}:
              </p>
              <ul class="small">
                @for (b of blocking(); track b.id) {
                  <li [attr.data-testid]="'pi-prop-objection-' + b.id">
                    <span class="pill tone-bad">{{ b.kind }}</span> #{{ b.id }} — {{ b.summary }}
                  </li>
                }
              </ul>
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
        </section>
      }
    }
  `,
})
export class PiProposalPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one. */
  readonly hidden = HIDDEN_OR_MISSING;
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly tone = proposalTone;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioProposalDto>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly p = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly critique = computed(() => (this.p() ? critiqueOf(this.p()!) : null));
  readonly blocking = computed(() => blockingEntries(this.critique()));
  readonly appliedText = computed(() => (this.p() ? proposalAppliedText(this.p()!) : ''));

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

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.proposal(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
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
