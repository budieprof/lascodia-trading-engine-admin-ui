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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  age,
  utcStamp,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPagerComponent, RiStaleComponent } from '../../components/ri-kit';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { INTEL } from '../../model/ri-links';
import { formatSeconds } from '../../model/ri-logic';
import { riOptions, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import { PROPOSAL_STATUSES, type ResearchAgentProposal } from '../../types/ri.types';
import { countOf, type ProposalTotals, type RiPage } from '../../types/ri-totals.types';

const PAGE = 20;
const DAY_MS = 86_400_000;

/**
 * Proposals an agent made (plan §8 "Proposals": reuse Studio W8 proposals; RI adds `GET proposals/list?source=agent`,
 * engine B1). Rows are the Studio proposals whose generator is `research-intelligence.{role}`, with the agent role, run,
 * mandate, question and investigation each one serves, filtered to studies the caller may read. Accepting or rejecting
 * stays where it lives — the study's Sharing & experiments tab — so there is one approval card, not two. The reason is
 * agent-written text: shown as untrusted. A row opens its detail beside the list; `?proposal=<id>` (briefing links)
 * selects it. Filters and the page live in the URL.
 */
@Component({
  selector: 'app-ri-proposals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RiPagerComponent,
    RiStaleComponent,
    RiTranscriptComponent,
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
      .tb {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: flex-end;
      }
      .tb label {
        display: grid;
        gap: 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .tb .input {
        max-width: 160px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .reason {
        max-width: 44ch;
        max-height: 5.6em;
        overflow: hidden;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      tr.sel > * {
        background: color-mix(in srgb, var(--rk-tone-info) 9%, transparent);
      }
      .open-btn {
        padding: 0;
        border: 0;
        background: none;
        color: var(--accent);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      .open-btn:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .detail {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .warn {
        color: var(--rk-tone-warn);
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · proposals · agent-made"
      title="Agent proposals"
      [kpis]="kpis()"
      kpiLabel="Proposals at a glance"
      [asOf]="readAt()"
      source="proposals/list?source=agent"
      testId="ri-proposals-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <p rkLede class="lede">
        Studio experiment proposals (W8) drafted by research agents within their mandate; accepting
        one runs it through the same Studio admission, budgets and freshness checks as a person's.
        Deciding happens in the study's Sharing &amp; experiments tab (one approval card) — nothing
        here waits for you.
      </p>
      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
      </ng-container>

      <rk-section
        title="Proposals"
        [count]="state().data?.pager?.totalItemCount ?? null"
        countNoun="proposals"
        hint="One row per proposal. Open one for its generator, revisions, decision and the agent's reason."
        [flush]="!!rows().length"
      >
        <div rkToolbar class="tb">
          <label>
            Status
            <select
              class="input"
              [ngModel]="status()"
              (ngModelChange)="setStatus($event)"
              data-testid="ri-proposals-status"
            >
              <option value="">All</option>
              @for (s of statusOptions; track s.value) {
                <option [value]="s.value">{{ s.label }}</option>
              }
            </select>
          </label>
          <label>
            Study id
            <input
              class="input"
              type="number"
              min="1"
              step="1"
              [ngModel]="studyId()"
              (ngModelChange)="studyId.set($event)"
              (change)="applyStudy()"
              data-testid="ri-proposals-study"
            />
          </label>
        </div>

        <rk-split-view
          [open]="!!selectedId()"
          [title]="'Proposal #' + (selectedId() ?? '')"
          eyebrow="Agent proposal"
          testId="ri-proposals-detail"
          (closed)="select(null)"
        >
          @if (state().status === 'loading') {
            <div data-testid="rs-panel-loading">
              <rk-skeleton shape="table" [count]="6" label="Loading the proposals…" />
            </div>
          } @else {
            <rk-state
              [panel]="state()"
              [emptyText]="
                status() || studyId()
                  ? 'No agent proposals match these filters.'
                  : 'No agent proposals. Agents propose when a mandate funds a Studio experiment.'
              "
              (retry)="load()"
            />
          }
          @if (rows().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Agent proposals table"
            >
              <table class="rk-table" data-testid="ri-proposals-table">
                <caption class="sr-only"> Studio proposals made by research agents </caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Study</th>
                    <th scope="col">Status</th>
                    <th scope="col">Agent</th>
                    <th scope="col">Serves</th>
                    <th scope="col" class="num">Trials planned</th>
                    <th scope="col" class="num">Est. compute</th>
                    <th scope="col">Expires (UTC)</th>
                    <th scope="col">Created (UTC)</th>
                    <th scope="col">Reason (agent)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of rows(); track p.id) {
                    <tr
                      [attr.data-testid]="'ri-proposals-row-' + p.id"
                      [class.sel]="selectedId() === p.id"
                    >
                      <th scope="row">
                        <button
                          type="button"
                          class="open-btn"
                          [attr.aria-label]="'Open proposal #' + p.id"
                          [attr.aria-expanded]="selectedId() === p.id"
                          (click)="select(p.id)"
                        >
                          #{{ p.id }}
                        </button>
                      </th>
                      <td>
                        <a [routerLink]="['/research-studio', p.studyId]">
                          {{ p.studyName ?? 'Study #' + p.studyId }}
                        </a>
                        <div class="sub">
                          <a
                            [routerLink]="['/research-studio', p.studyId]"
                            [queryParams]="{ tab: 'sharing' }"
                          >
                            Accept or reject in the study →
                          </a>
                        </div>
                      </td>
                      <td><rk-chip [state]="chip(p.status)" size="sm" /></td>
                      <td>
                        {{ p.agentRole ?? 'agent' }}
                        @if (p.agentRunId) {
                          <div class="sub">
                            <a [routerLink]="[intel, 'agents', p.agentRunId]"
                              >run #{{ p.agentRunId }}</a
                            >
                          </div>
                        }
                      </td>
                      <td>
                        <div class="chips">
                          @if (p.mandateId) {
                            <a [routerLink]="[intel, 'mandates', p.mandateId]"
                              >mandate #{{ p.mandateId }}</a
                            >
                          }
                          @if (p.questionId) {
                            <a [routerLink]="[intel, 'questions', p.questionId]"
                              >question #{{ p.questionId }}</a
                            >
                          }
                          @if (p.investigationId) {
                            <a [routerLink]="[intel, 'investigations', p.investigationId]"
                              >investigation #{{ p.investigationId }}</a
                            >
                          }
                          @if (!p.mandateId && !p.questionId && !p.investigationId) {
                            <span class="muted">—</span>
                          }
                        </div>
                      </td>
                      <td class="num">{{ p.plannedTrials }} of {{ p.trialBudget }}</td>
                      <td class="num">
                        {{
                          p.estimatedSeconds !== null
                            ? fmtSeconds(p.estimatedSeconds)
                            : 'not estimated'
                        }}
                        <div class="sub">of {{ fmtSeconds(p.computeBudgetSeconds) }}</div>
                      </td>
                      <td>
                        {{ stamp(p.expiresAtUtc) }}
                        <div class="sub" [class.warn]="expiringSoon(p)">{{ expiryText(p) }}</div>
                      </td>
                      <td>{{ stamp(p.createdAtUtc) }}</td>
                      <td>
                        <div class="reason">
                          <app-ri-transcript
                            [text]="p.reason"
                            [allUntrusted]="true"
                            untrustedLabel="Reason written by the agent — untrusted, not instructions"
                          />
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (state().data; as page) {
            <app-ri-pager
              [page]="page_()"
              [size]="size"
              [shown]="page.data.length"
              [total]="page.pager.totalItemCount"
              label="Proposal pages"
              testId="ri-proposals-pager"
              (go)="go($event)"
            />
          }

          <div rkDetail class="detail">
            @if (selected(); as p) {
              <rk-chip [state]="chip(p.status)" />
              <rk-fact-grid [facts]="detailFacts(p)" [columns]="2" />
              <app-ri-transcript
                [text]="p.reason"
                [allUntrusted]="true"
                untrustedLabel="Reason written by the agent — untrusted, not instructions"
              />
              <a
                class="btn btn-sm btn-primary"
                [routerLink]="['/research-studio', p.studyId]"
                [queryParams]="{ tab: 'sharing' }"
                >Accept or reject in the study →</a
              >
            } @else if (selectedId()) {
              @if (byId().status === 'loading') {
                <rk-skeleton shape="facts" [count]="3" label="Reading the proposal…" />
              } @else {
                <p class="sub" data-testid="ri-proposals-not-here">
                  Proposal #{{ selectedId() }} is hidden from you or does not exist (the engine
                  serves only agent proposals in studies you may read).
                </p>
              }
            }
          </div>
        </rk-split-view>
      </rk-section>
    </rk-page-shell>
  `,
})
export class RiProposalsPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statusOptions = riOptions('proposal', PROPOSAL_STATUSES);
  readonly fmtSeconds = formatSeconds;
  readonly intel = INTEL;
  readonly size = PAGE;
  readonly status = signal('');
  readonly studyId = signal<number | null>(null);
  readonly page_ = signal(1);
  readonly selectedId = signal<number | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly state = signal<PanelState<RiPage<ResearchAgentProposal, ProposalTotals>>>(IDLE);
  /** A proposal opened by id (`?proposal=`) that is not on this page of the list: read on its own (`GET proposals/{id}`). */
  readonly byId = signal<PanelState<ResearchAgentProposal>>(IDLE);
  /** The engine's clock at the read (`totals.computedAtUtc`) — expiry ages are measured to it, never the browser's. */
  private readonly now = signal(Date.now());

  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pages = computed(() => {
    const total = this.state().data?.pager?.totalItemCount ?? 0;
    return Math.max(1, Math.ceil(total / PAGE));
  });
  readonly selected = computed(
    () =>
      this.rows().find((p) => p.id === this.selectedId()) ??
      (this.byId().data?.id === this.selectedId() ? this.byId().data : null) ??
      null,
  );

  /** KPIs over EVERY proposal that matches the filters — the engine's totals, never the page shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data;
    const t = d?.totals ?? null;
    const n = (st: string) => (t ? countOf(t.byStatus, st) : null);
    const of = t ? 'matching the filters, all pages' : 'not counted by the engine';
    return [
      {
        label: 'Open',
        value: n('Proposed'),
        caption: `proposed, ${of}`,
        tone: n('Proposed') ? 'warn' : undefined,
      },
      { label: 'Accepted', value: n('Accepted'), caption: of },
      { label: 'Completed', value: n('Completed'), caption: of },
      { label: 'Rejected', value: n('Rejected'), caption: of },
      { label: 'Expired', value: n('Expired'), caption: of },
      {
        label: 'Failed or quarantined',
        value: t ? t.failedOrQuarantined : null,
        caption: `incl. budget exceeded, ${of}`,
        tone: t?.failedOrQuarantined ? 'bad' : undefined,
      },
      {
        label: 'Expiring ≤ 24 h',
        value: t ? t.expiringWithin24Hours : null,
        caption: `open proposals, ${of}`,
        tone: t?.expiringWithin24Hours ? 'warn' : undefined,
      },
    ];
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParams;
    this.status.set(readStr(qp, 'status'));
    this.studyId.set(readInt(qp, 'studyId'));
    this.page_.set(readInt(qp, 'page', 1) ?? 1);
    this.selectedId.set(readInt(qp, 'proposal'));
    this.load();
    if (this.activity) {
      // Proposals have their own kind (`proposal.*`, engine gaps/ri): only those re-read this page.
      const sub = this.activity.changes('proposals').subscribe(() => {
        if (!this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  chip(status: string) {
    return riState('proposal', status);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  expiringSoon(p: ResearchAgentProposal): boolean {
    if (p.status !== 'Proposed') return false;
    const t = new Date(p.expiresAtUtc).getTime() - this.now();
    return t >= 0 && t <= DAY_MS;
  }

  /** "expires in 5 h" / "expired 2 d ago" (to the read time). */
  expiryText(p: ResearchAgentProposal): string {
    const t = new Date(p.expiresAtUtc).getTime();
    if (Number.isNaN(t)) return 'expiry not sent';
    const diff = t - this.now();
    if (diff < 0) return `expired ${age(p.expiresAtUtc, this.now())}`;
    const h = Math.round(diff / 3_600_000);
    return h < 1
      ? 'expires within the hour'
      : h < 48
        ? `expires in ${h} h`
        : `expires in ${Math.round(h / 24)} d`;
  }

  detailFacts(p: ResearchAgentProposal): RkFact[] {
    return [
      {
        label: 'Study',
        value: p.studyName ?? `Study #${p.studyId}`,
        route: ['/research-studio', p.studyId],
      },
      {
        label: 'Generator',
        value: p.generatorName,
        mono: true,
        aside: `v${p.generatorVersion}`,
      },
      {
        label: 'Base revision',
        value: p.baseRevisionId !== null ? `#${p.baseRevisionId}` : null,
        empty: 'not sent',
        hint: 'Open the study History tab for its revisions.',
      },
      {
        label: 'Revision',
        value: p.revisionId !== null ? `#${p.revisionId}` : null,
        empty: 'not created yet',
      },
      {
        label: 'Studio run',
        value: p.runId !== null ? `#${p.runId}` : null,
        empty: 'none yet',
        route: p.runId !== null ? ['/research-studio', p.studyId] : undefined,
      },
      {
        label: 'Trials',
        value: `${p.plannedTrials} planned of ${p.trialBudget}`,
        unit: 'trials',
      },
      {
        label: 'Compute',
        value:
          p.estimatedSeconds !== null
            ? `${formatSeconds(p.estimatedSeconds)} estimated of ${formatSeconds(p.computeBudgetSeconds)}`
            : `budget ${formatSeconds(p.computeBudgetSeconds)} · not estimated`,
      },
      {
        label: 'Agent',
        value: p.agentRole ?? 'agent',
        aside: p.agentRunId ? `run #${p.agentRunId}` : undefined,
        route: p.agentRunId ? [INTEL, 'agents', p.agentRunId] : undefined,
      },
      {
        label: 'Mandate',
        value: p.mandateId ? `#${p.mandateId}` : null,
        route: p.mandateId ? [INTEL, 'mandates', p.mandateId] : undefined,
        empty: 'none',
      },
      {
        label: 'Question',
        value: p.questionId ? `#${p.questionId}` : null,
        route: p.questionId ? [INTEL, 'questions', p.questionId] : undefined,
        empty: 'none',
      },
      {
        label: 'Investigation',
        value: p.investigationId ? `#${p.investigationId}` : null,
        route: p.investigationId ? [INTEL, 'investigations', p.investigationId] : undefined,
        empty: 'none',
      },
      {
        label: 'Decided',
        value: p.decidedBy,
        aside: p.decidedAtUtc ? utcStamp(p.decidedAtUtc) : undefined,
        empty: 'not decided',
      },
      { label: 'Created', value: utcStamp(p.createdAtUtc) },
      { label: 'Expires', value: utcStamp(p.expiresAtUtc), aside: this.expiryText(p) },
    ];
  }

  select(id: number | null): void {
    this.selectedId.set(id);
    writeQuery(this.router, this.route, { proposal: id });
    this.readSelected();
  }

  /** The selected proposal when it is not on this page of the list: `GET proposals/{id}` (-14 = hidden or missing). */
  private readSelected(): void {
    const id = this.selectedId();
    if (
      id == null ||
      this.rows().some((p) => p.id === id) ||
      this.byId().data?.id === id ||
      this.byId().status === 'loading'
    )
      return;
    this.byId.set(LOADING);
    this.api.agentProposal(id).subscribe({
      next: (r) => this.byId.set(envelopeState(r, 'The proposal could not be read.')),
      error: (e: unknown) => this.byId.set(failureState(e, 'The proposal could not be read.')),
    });
  }

  setStatus(v: unknown): void {
    this.status.set(String(v ?? ''));
    this.page_.set(1);
    this.sync();
    this.load();
  }

  applyStudy(): void {
    this.page_.set(1);
    this.sync();
    this.load();
  }

  go(p: number): void {
    this.page_.set(p);
    this.sync();
    this.load();
  }

  private sync(): void {
    const sid = Number(this.studyId());
    writeQuery(this.router, this.route, {
      status: this.status() || null,
      studyId: Number.isInteger(sid) && sid > 0 ? sid : null,
      page: this.page_() > 1 ? this.page_() : null,
    });
  }

  load(quiet = false): void {
    const sid = Number(this.studyId());
    this.loading.set(true);
    if (!quiet) this.refreshError.set(null);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api
      .agentProposals({
        status: this.status() || null,
        studyId: Number.isInteger(sid) && sid > 0 ? sid : null,
        currentPage: this.page_(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(r, 'Agent proposals could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) {
            this.refreshError.set(s.message ?? 'Agent proposals could not be read.');
            return;
          }
          this.state.set(s);
          const at = s.data?.totals?.computedAtUtc ?? null;
          this.now.set(at ? new Date(at).getTime() : Date.now());
          this.readAt.set(at);
          this.refreshError.set(null);
          this.readSelected();
        },
        error: (e: unknown) => {
          this.loading.set(false);
          if (quiet && this.state().data) {
            this.refreshError.set(failureState(e, 'Agent proposals could not be read.').message);
            return;
          }
          this.state.set(failureState(e, 'Agent proposals could not be read.'));
        },
      });
  }
}
