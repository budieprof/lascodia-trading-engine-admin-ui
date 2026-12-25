import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  utcStamp,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent } from '../../components/ri-kit/ri-doc-facts.component';
import { RiPagerComponent } from '../../components/ri-kit/ri-pager.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { RiDeployWaveCComponent } from './ri-deploy-wave-c.component';
import { deploymentAutonomyChanges, humanize } from '../../model/ri-briefing';
import { levelLabel } from '../../model/ri-logic';
import { INTEL } from '../../model/ri-links';
import { riOptions, riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiGovernanceApiService } from '../../services/ri-api.service';
import type { ResearchDeploymentStatus } from '../../types/ri-deploy.types';
import type { ResearchAutonomyChange, ResearchConfirmationRequest } from '../../types/ri.types';

const PAGE = 20;
const CHANGES_TAKE = 200;
const REQUEST_STATUSES = ['Requested', 'Accepted', 'Declined', 'Expired'] as const;

/**
 * Autonomous deployment (plan §7.3, FR-20–FR-23), in pipeline order: the deployment status and research-origin risk caps,
 * the research strategies handed off with their accountability, the holdout-protocol confirmations (all wave C,
 * `app-ri-deploy-wave-c`), then the loop's confirmation requests (B1, paged; the rationale is loop output and renders as
 * untrusted text) and, in the rail, the autonomy changes that decide who may confirm (A3: every demotion, every move to
 * or from L4). Zero-touch: nothing waits for a person; halts are optional overrides (`intel.mandate`).
 */
@Component({
  selector: 'app-ri-deployment',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
    RiTranscriptComponent,
    RiDeployWaveCComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .tools label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .refs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .linkbtn {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .rationale {
        min-width: 260px;
        max-width: 60ch;
      }
      .note {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .block {
        margin-top: 12px;
      }
      .block h4 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Deployment"
      title="Autonomous deployment"
      [kpis]="kpis()"
      kpiLabel="Deployment at a glance"
      [asOf]="readAt()"
      source="deployment status, confirmation requests and autonomy changes"
      [rail]="true"
      railLabel="Who may confirm"
      testId="ri-deployment-summary"
    >
      <ng-container rkStatus>
        <rk-chip [state]="haltState()" />
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll(); wave.loadAll()" />
      </ng-container>
      <p rkLede class="lede">
        Validated candidates are confirmed once on fresh history and handed to the strategy
        pipeline, whose gates decide. Nothing waits for you; halts are optional.
      </p>
      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="loadAll()" />
      </ng-container>

      <div class="stack">
        <app-ri-deploy-wave-c #wave (statusRead)="deployStatus.set($event)" />

        <rk-split-view
          [open]="!!openRequest()"
          [title]="
            openRequest() ? 'Confirmation request #' + openRequest()!.id : 'Confirmation request'
          "
          eyebrow="From the research loop"
          testId="ri-deployment-request-detail"
          (closed)="openRequest.set(null)"
        >
          <rk-section
            title="Confirmation requests from the loop"
            [count]="requestTotal()"
            countNoun="requests"
            hint="Candidates the research loop wants confirmed on fresh history."
            [flush]="requestRows().length > 0"
          >
            <div rkToolbar class="tools">
              <label>
                Status
                <select
                  class="input"
                  [ngModel]="status()"
                  (ngModelChange)="status.set($event); page.set(1); loadRequests()"
                  data-testid="ri-deployment-status"
                >
                  <option value="">All</option>
                  @for (o of requestOptions; track o.value) {
                    <option [value]="o.value">{{ o.label }}</option>
                  }
                </select>
              </label>
            </div>
            @if (requests().status === 'loading') {
              <div data-testid="rs-panel-loading">
                <rk-skeleton shape="table" [count]="3" label="Loading the confirmation requests…" />
              </div>
            } @else {
              <rk-state
                [panel]="requests()"
                [compact]="true"
                [title]="
                  requests().status === 'notFound' ? 'Hidden from you or does not exist' : null
                "
                emptyText="No confirmation requests. The loop raises one when a candidate passes development."
                (retry)="loadRequests()"
              />
            }
            @if (requestRows().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Confirmation requests table"
              >
                <table class="rk-table" data-testid="ri-deployment-requests">
                  <caption class="sr-only">
                    Confirmation requests; open one for its frozen candidate
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Request</th>
                      <th scope="col">Created (UTC)</th>
                      <th scope="col">Status</th>
                      <th scope="col">Rationale (loop output)</th>
                      <th scope="col">Related</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of requestRows(); track r.id) {
                      <tr [attr.data-testid]="'ri-deployment-request-' + r.id">
                        <th scope="row">
                          <app-ri-ref kind="investigation" [id]="r.investigationId" />
                          <button
                            type="button"
                            class="linkbtn sub"
                            [attr.aria-label]="'Request ' + r.id + ' — open its candidate'"
                            (click)="openRequest.set(r)"
                          >
                            request #{{ r.id }}
                          </button>
                        </th>
                        <td class="nowrap">{{ stamp(r.createdAtUtc) }}</td>
                        <td>
                          <rk-chip [state]="requestState(r.status)" size="sm" />
                          @if (r.statusReason) {
                            <span class="sub">{{ r.statusReason }}</span>
                          }
                        </td>
                        <td class="rationale">
                          <app-ri-transcript [text]="r.rationale" [allUntrusted]="true" />
                        </td>
                        <td>
                          <span class="refs">
                            @if (r.findingId) {
                              <app-ri-ref kind="finding" [id]="r.findingId" />
                            }
                            @if (r.questionId) {
                              <app-ri-ref kind="question" [id]="r.questionId" />
                            }
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <app-ri-pager
                [page]="page()"
                [size]="pageSize"
                [shown]="requestRows().length"
                [total]="requestTotal()"
                label="Confirmation request pages"
                testId="ri-deployment-requests-pager"
                (go)="go($event)"
              />
            }
          </rk-section>
          <div rkDetail>
            @if (openRequest(); as r) {
              <p class="refs">
                <app-ri-ref kind="investigation" [id]="r.investigationId" />
                @if (r.findingId) {
                  <app-ri-ref kind="finding" [id]="r.findingId" />
                }
                @if (r.questionId) {
                  <app-ri-ref kind="question" [id]="r.questionId" />
                }
                <rk-chip [state]="requestState(r.status)" size="sm" />
              </p>
              <div class="block">
                <h4>Rationale</h4>
                <app-ri-transcript [text]="r.rationale" [allUntrusted]="true" />
              </div>
              <div class="block">
                <h4>Frozen candidate</h4>
                <app-ri-doc-facts
                  [doc]="r.candidate"
                  [columns]="2"
                  emptyText="No candidate recorded."
                />
              </div>
            }
          </div>
        </rk-split-view>
      </div>

      <ng-container rkRail>
        <rk-section
          title="Who may confirm: L4 and demotions"
          [count]="relevant().length"
          countNoun="changes"
          hint="Only L4 may run the holdout protocol and hand off candidates. Promotion needs sustained measured criteria; demotion is immediate (a diverging candidate demotes its programme)."
        >
          @if (changes().status === 'loading') {
            <rk-skeleton shape="facts" [count]="3" label="Loading the autonomy history…" />
          } @else {
            <rk-state
              [panel]="changes()"
              [compact]="true"
              emptyText="No level changes."
              (retry)="loadChanges()"
            />
          }
          @if (changes().status === 'ready') {
            @if (relevant().length) {
              <div data-testid="ri-deployment-changes">
                <rk-timeline [items]="changeItems()" />
              </div>
              @if (changesCapped()) {
                <p class="note">Read from the {{ changesTake }} latest level changes.</p>
              }
            } @else {
              <p class="note" role="status" data-testid="ri-deployment-no-l4">
                Nothing has reached L4 and nothing has been demoted.
              </p>
            }
          }
          @if (!canOverride()) {
            <p class="note">
              Overrides here need <code>intel.mandate</code> — optional; research never waits for
              them.
            </p>
          }
        </rk-section>
      </ng-container>
    </rk-page-shell>
  `,
})
export class RiDeploymentPageComponent implements OnInit {
  private readonly agents = inject(RiAgentsApiService);
  private readonly governance = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;
  readonly pageSize = PAGE;
  readonly changesTake = CHANGES_TAKE;
  readonly requestOptions = riOptions('confirmationRequest', REQUEST_STATUSES);
  readonly canOverride = computed(() => this.auth.hasPermission('intel.mandate'));

  readonly status = signal('');
  readonly page = signal(1);
  readonly requests = signal<PanelState<PagedData<ResearchConfirmationRequest>>>(IDLE);
  readonly requestRows = computed(() => this.requests().data?.data ?? []);
  readonly requestTotal = computed(() => this.requests().data?.pager?.totalItemCount ?? null);
  readonly openRequest = signal<ResearchConfirmationRequest | null>(null);

  readonly changes = signal<PanelState<ResearchAutonomyChange[]>>(IDLE);
  readonly relevant = computed(() => deploymentAutonomyChanges(this.changes().data ?? []));
  readonly changesCapped = computed(() => (this.changes().data?.length ?? 0) >= CHANGES_TAKE);

  /** The wave C status read (header chip and KPIs); null until read or when unreadable. */
  readonly deployStatus = signal<ResearchDeploymentStatus | null>(null);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

  readonly loading = computed(
    () => this.requests().status === 'loading' || this.changes().status === 'loading',
  );

  readonly haltState = computed<RkState>(() => {
    const s = this.deployStatus();
    if (!s) return { tone: 'neutral', label: 'Deployment state not read' };
    return s.deploymentHalted
      ? {
          tone: 'bad',
          label: `Halted by ${s.deploymentHaltedBy ?? 'unknown'}${s.deploymentHaltedAtUtc ? ` · ${utcStamp(s.deploymentHaltedAtUtc)}` : ''}`,
          hint: s.deploymentHaltedReason ?? undefined,
        }
      : { tone: 'ok', label: 'Deployment running' };
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.deployStatus();
    const sum = (m: Record<string, number> | undefined) =>
      Object.values(m ?? {}).reduce((a, b) => a + b, 0);
    const conf = s ? sum(s.confirmations) : null;
    const hand = s ? sum(s.handoffs) : null;
    const active = s?.activeHandoffs ?? [];
    const capped = active.filter((a) => a.initialLotCapActive).length;
    return [
      {
        label: 'Confirmed',
        value: s ? (s.confirmations['Confirmed'] ?? 0) : null,
        caption: s ? `of ${conf} confirmations` : 'status not read',
      },
      {
        label: 'Not confirmed',
        value: s ? (s.confirmations['NotConfirmed'] ?? 0) : null,
        caption: s ? `of ${conf} — a result, not a failure` : 'status not read',
      },
      {
        label: 'Live handoffs',
        value: s ? (s.handoffs['Live'] ?? 0) : null,
        caption: s ? `of ${hand} handoffs · ${s.handoffs['Paper'] ?? 0} paper` : 'status not read',
      },
      {
        label: 'Halted or retired',
        value: s ? (s.handoffs['Halted'] ?? 0) + (s.handoffs['Retired'] ?? 0) : null,
        caption: s ? `of ${hand} handoffs` : 'status not read',
        tone: s && (s.handoffs['Halted'] ?? 0) > 0 ? 'bad' : undefined,
      },
      {
        label: 'Active research strategies',
        value: s ? active.length : null,
        caption: s ? `${capped} of ${active.length} under the initial lot cap` : 'status not read',
      },
      {
        label: 'Requests from the loop',
        value: this.requestTotal(),
        caption: this.status() ? `${this.status().toLowerCase()} only` : 'every status',
      },
    ];
  });

  readonly changeItems = computed<RkTimelineItem[]>(() =>
    this.relevant().map((c) => ({
      id: c.id,
      at: c.atUtc,
      kind: c.kind === 'Demoted' ? 'Demoted' : 'Promoted',
      state: riState('autonomyChange', c.kind),
      title: `${c.subject === 'Programme' ? 'Programme #' + c.subjectKey : humanize(c.subject) + ' ' + c.subjectKey}: ${levelLabel(c.fromLevel)} → ${levelLabel(c.toLevel)}`,
      detail: `${c.reason} · policy v${c.policyVersion}`,
      route: c.subject === 'Programme' ? [INTEL, 'programmes', c.subjectKey] : undefined,
      routeText: c.subject === 'Programme' ? `Programme #${c.subjectKey}` : undefined,
    })),
  );

  ngOnInit(): void {
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('deployment').subscribe(() => {
        if (!this.loading()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  requestState(s: string): RkState {
    return riState('confirmationRequest', s);
  }

  loadAll(quiet = false): void {
    if (!quiet) this.refreshError.set(null);
    this.loadRequests(quiet);
    this.loadChanges(quiet);
  }

  go(p: number): void {
    this.page.set(p);
    this.loadRequests();
  }

  loadRequests(quiet = false): void {
    if (!quiet || !this.requests().data) this.requests.set(LOADING);
    this.agents
      .confirmationRequests({
        status: this.status() || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.keep(
            this.requests,
            envelopeState(
              r,
              'The confirmation requests could not be read.',
              (d) => !d.data?.length,
            ),
            quiet,
          ),
        error: (e: unknown) =>
          this.keep(
            this.requests,
            failureState(e, 'The confirmation requests could not be read.'),
            quiet,
          ),
      });
  }

  loadChanges(quiet = false): void {
    if (!quiet || !this.changes().data) this.changes.set(LOADING);
    this.governance.autonomyChanges(CHANGES_TAKE).subscribe({
      // An empty history is still a successful read: the page words "nothing reached L4" itself.
      next: (r) =>
        this.keep(
          this.changes,
          envelopeState(r, 'The autonomy history could not be read.', () => false),
          quiet,
        ),
      error: (e: unknown) =>
        this.keep(this.changes, failureState(e, 'The autonomy history could not be read.'), quiet),
    });
  }

  private keep<T>(target: WritableSignal<PanelState<T>>, s: PanelState<T>, quiet: boolean): void {
    if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
      this.refreshError.set(s.message ?? 'The engine did not answer.');
      return;
    }
    target.set(s);
    this.readAt.set(new Date().toISOString());
  }
}
