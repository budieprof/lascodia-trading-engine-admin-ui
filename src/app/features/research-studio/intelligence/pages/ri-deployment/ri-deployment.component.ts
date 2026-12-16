import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { deploymentAutonomyChanges, humanize, pageCount } from '../../model/ri-briefing';
import { isRouteMissing, prettyJson } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import type { ResearchAutonomyChange, ResearchConfirmationRequest } from '../../types/ri.types';

const PAGE = 20;
const WAVE_C = 'feat/ri-c (autonomous confirmation, handoff, risk caps, accountability)';

/**
 * Autonomous deployment (plan §7.3, FR-20–FR-23; engine wave C). What exists today is shown from the engine: the loop's
 * confirmation requests (B1) and the autonomy changes that decide who may confirm (A3: every demotion, every move to or
 * from L4). Wave C — holdout-protocol confirmations, candidate handoffs, research-origin risk caps, post-deployment
 * accountability and the halt/retire override — is not published by the engine yet: each has its own "not available
 * yet" panel naming the branch it waits on. Nothing here invents a route or a shape.
 */
@Component({
  selector: 'app-ri-deployment',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Autonomous deployment</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
    </div>
    <p class="muted small">
      Validated candidates are confirmed once on fresh history and handed to the existing autonomous
      strategy pipeline, whose gates decide. No step waits for a person; the overrides below are
      optional.
    </p>

    <section class="panel" aria-labelledby="ri-dep-req">
      <h3 id="ri-dep-req">Confirmation requests</h3>
      <p class="muted small">Candidates the research loop wants confirmed on fresh history.</p>
      <div class="filters">
        <label>
          Status
          <select
            [ngModel]="status()"
            (ngModelChange)="status.set($event); page.set(1); loadRequests()"
            data-testid="ri-deployment-status"
          >
            <option value="">All</option>
            <option value="Requested">Requested</option>
            <option value="Accepted">Accepted</option>
            <option value="Declined">Declined</option>
            <option value="Expired">Expired</option>
          </select>
        </label>
      </div>
      @if (requestsPending()) {
        <app-ri-pending
          detail="confirmation requests are not published yet."
          waitsOn="feat/ri-b1"
        />
      } @else {
        <app-rs-panel-state
          [state]="requests()"
          emptyText="No confirmation requests."
          (retry)="loadRequests()"
        />
        @if (requests().data; as pg) {
          @if (pg.data.length) {
            <div class="tbl-wrap">
              <table class="tbl" data-testid="ri-deployment-requests">
                <caption class="sr-only">
                  Confirmation requests
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Request</th>
                    <th scope="col">Status</th>
                    <th scope="col">Rationale</th>
                    <th scope="col">Candidate</th>
                    <th scope="col">Links</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of pg.data; track r.id) {
                    <tr [attr.data-testid]="'ri-deployment-request-' + r.id">
                      <th scope="row">
                        #{{ r.id }}
                        <span class="small muted">{{ r.createdAtUtc | date: 'd MMM y' }}</span>
                      </th>
                      <td>
                        {{ r.status }}
                        @if (r.statusReason) {
                          <div class="small muted">{{ r.statusReason }}</div>
                        }
                      </td>
                      <td class="clip">{{ r.rationale }}</td>
                      <td>
                        @if (r.candidate) {
                          <details>
                            <summary>Frozen candidate</summary>
                            <pre class="pre">{{ pretty(r.candidate) }}</pre>
                          </details>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td class="small">
                        <a
                          [routerLink]="[
                            '/research-studio/intelligence/investigations',
                            r.investigationId,
                          ]"
                          >investigation #{{ r.investigationId }}</a
                        >
                        @if (r.findingId) {
                          ·
                          <a [routerLink]="['/research-studio/intelligence/findings', r.findingId]"
                            >finding #{{ r.findingId }}</a
                          >
                        }
                        @if (r.questionId) {
                          ·
                          <a
                            [routerLink]="['/research-studio/intelligence/questions', r.questionId]"
                            >question #{{ r.questionId }}</a
                          >
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="pager">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span class="small">Page {{ page() }} of {{ pages() }}</span>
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
      }
    </section>

    <section class="panel" aria-labelledby="ri-dep-auto">
      <h3 id="ri-dep-auto">Who may confirm: L4 and demotions</h3>
      <p class="muted small">
        Only L4 may run the holdout protocol and hand off candidates. Promotion needs sustained
        measured criteria; demotion is immediate (a diverging candidate demotes its programme).
      </p>
      <app-rs-panel-state
        [state]="changes()"
        emptyText="No level changes."
        (retry)="loadChanges()"
      />
      @if (changes().status === 'ready') {
        @if (relevant().length) {
          <ul class="plain" data-testid="ri-deployment-changes">
            @for (c of relevant(); track c.id) {
              <li>
                <strong [class]="c.kind === 'Demoted' ? 'tone-bad' : 'tone-ok'">{{
                  c.kind
                }}</strong>
                {{ humanize(c.subject) }} {{ c.subjectKey }}: {{ c.fromLevel }} → {{ c.toLevel }} —
                {{ c.reason }}
                <span class="small muted">{{ c.atUtc | date: 'd MMM y, HH:mm' }}</span>
              </li>
            }
          </ul>
        } @else {
          <p class="muted" role="status" data-testid="ri-deployment-no-l4">
            Nothing has reached L4 and nothing has been demoted.
          </p>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-dep-strat">
      <h3 id="ri-dep-strat">Research-origin strategies</h3>
      <app-ri-pending
        title="Not listed yet"
        detail="the engine's strategy generation sources do not include ResearchIntelligence yet, so these strategies cannot be filtered. Every strategy is on the Strategies page."
        [waitsOn]="waveC"
      />
      <a routerLink="/strategies" data-testid="ri-deployment-strategies-link">Open Strategies →</a>
    </section>

    <section class="panel" aria-labelledby="ri-dep-conf">
      <h3 id="ri-dep-conf">Confirmations (holdout protocol)</h3>
      <p class="muted small">
        Pre-registered, frozen candidates evaluated exactly once on an Untouched window, disposed by
        the pre-registered rule.
      </p>
      <app-ri-pending
        detail="holdout-protocol confirmations are not published yet."
        [waitsOn]="waveC"
      />
    </section>

    <section class="panel" aria-labelledby="ri-dep-hand">
      <h3 id="ri-dep-hand">Handoffs</h3>
      <p class="muted small">
        Confirmed candidates created as Draft strategies with full provenance and run through the
        autonomous gate stack.
      </p>
      <app-ri-pending detail="candidate handoffs are not published yet." [waitsOn]="waveC" />
    </section>

    <section class="panel" aria-labelledby="ri-dep-caps">
      <h3 id="ri-dep-caps">Research-origin risk caps</h3>
      <p class="small">Defaults per plan §17.2 — not yet reported by the engine:</p>
      <ul class="small" data-testid="ri-deployment-cap-defaults">
        <li>All research-origin strategies combined ≤ 10 % of the account risk budget.</li>
        <li>0.01-lot cap for the first 20 live trading days.</li>
        <li>Automatic pause on a drawdown beyond the registered prediction interval.</li>
      </ul>
      <app-ri-pending detail="the caps' live status is not published yet." [waitsOn]="waveC" />
    </section>

    <section class="panel" aria-labelledby="ri-dep-acc">
      <h3 id="ri-dep-acc">Accountability and divergence</h3>
      <p class="muted small">
        Live and paper results compared with the registered prediction; divergence retires the
        strategy and demotes its programme automatically.
      </p>
      <app-ri-pending
        detail="accountability and divergence records are not published yet."
        [waitsOn]="waveC"
      />
    </section>

    <section class="panel" aria-labelledby="ri-dep-ovr">
      <h3 id="ri-dep-ovr">Halt or retire (optional override)</h3>
      <p class="muted small">
        Offered here once the engine publishes the override; until then use the strategy's own
        lifecycle actions or the research kill switch (Admin).
      </p>
      <app-ri-pending detail="the halt/retire override is not published yet." [waitsOn]="waveC" />
    </section>
  `,
})
export class RiDeploymentPageComponent implements OnInit {
  private readonly agents = inject(RiAgentsApiService);
  private readonly governance = inject(RiGovernanceApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;
  readonly waveC = WAVE_C;

  readonly status = signal('');
  readonly page = signal(1);
  readonly requests = signal<PanelState<PagedData<ResearchConfirmationRequest>>>(IDLE);
  readonly requestsPending = signal(false);
  readonly pages = computed(() => pageCount(this.requests().data?.pager.totalItemCount, PAGE));

  readonly changes = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);
  readonly relevant = computed(() => deploymentAutonomyChanges(this.changes().data ?? []));

  readonly loading = computed(
    () => this.requests().status === 'loading' || this.changes().status === 'loading',
  );

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('deployment').subscribe(() => {
        if (!this.loading()) this.loadAll();
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pretty(v: unknown): string {
    return prettyJson(v);
  }

  loadAll(): void {
    this.loadRequests();
    this.loadChanges();
  }

  go(p: number): void {
    this.page.set(p);
    this.loadRequests();
  }

  loadRequests(): void {
    this.requests.set(LOADING);
    this.agents
      .confirmationRequests({
        status: this.status() || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.requests.set(
            envelopeState(
              r,
              'The confirmation requests could not be read.',
              (d) => !d.data?.length,
            ),
          ),
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.requestsPending.set(true);
            return;
          }
          this.requests.set(failureState(e, 'The confirmation requests could not be read.'));
        },
      });
  }

  loadChanges(): void {
    this.changes.set(LOADING);
    this.governance.autonomyChanges(200).subscribe({
      // An empty history is still a successful read: the page words "nothing reached L4" itself.
      next: (r) =>
        this.changes.set(envelopeState(r, 'The autonomy history could not be read.', () => false)),
      error: (e: unknown) =>
        this.changes.set(failureState(e, 'The autonomy history could not be read.')),
    });
  }
}
