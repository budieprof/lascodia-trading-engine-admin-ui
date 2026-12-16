import { BackdropClickDirective } from '@shared/directives/click-boundary.directive';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, map } from 'rxjs';

import { AutoTuneService } from '@core/services/auto-tune.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AuditTrailService } from '@core/services/audit-trail.service';
import { NotificationService } from '@core/notifications/notification.service';
import type { AutoTuneProposalDto, AutoTuneProposalStatus } from '@core/api/api.types';
import { createPolledResource } from '@core/polling/polled-resource';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { MetricCardComponent } from '@shared/components/metric-card/metric-card.component';
import { CardSkeletonComponent } from '@shared/components/feedback/card-skeleton.component';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { EmptyStateComponent } from '@shared/components/feedback/empty-state.component';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { AutoTuneStatusPanelComponent } from '../../components/auto-tune-status-panel.component';

type ActionKind = 'apply' | 'reject';
interface PendingAction {
  kind: ActionKind;
  proposal: AutoTuneProposalDto;
}

const STATUS_TABS: readonly (AutoTuneProposalStatus | 'All')[] = [
  'Pending',
  'Applied',
  'Rejected',
  'Stale',
  'All',
] as const;

/** Newest-N window the summary tiles are computed over. Matches the table's page size. */
const SUMMARY_WINDOW = 200;

@Component({
  selector: 'app-auto-tune-proposals-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackdropClickDirective,
    ModalA11yDirective,
    DatePipe,
    DecimalPipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    RefreshButtonComponent,
    MetricCardComponent,
    CardSkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    RelativeTimePipe,
    AutoTuneStatusPanelComponent,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Auto-Tune Proposals"
        subtitle="Worker-generated knob-change proposals. Review before applying to live config."
      >
        <a routerLink="/auto-tune/auto-apply" class="btn btn-secondary">Auto-Apply Config →</a>
        <!-- Bound to the first-load flag, the old button never changed on a click. -->
        <app-refresh-button
          [refreshing]="resource.refreshing() || summaryResource.refreshing()"
          (refresh)="refreshAll()"
        />
      </app-page-header>

      <section class="controls">
        <div class="control-group">
          <span class="control-label">Status</span>
          <div class="status-tabs">
            @for (s of STATUS_TABS; track s) {
              <button
                type="button"
                [class.active]="statusFilter() === s"
                (click)="statusFilter.set(s)"
              >
                {{ s }}
              </button>
            }
          </div>
        </div>
        <div class="control-group">
          <span class="control-label">Knob</span>
          <input
            type="search"
            placeholder="e.g. RiskAdjustmentLambda"
            [ngModel]="keyFilter()"
            (ngModelChange)="keyFilter.set($event)"
          />
        </div>
        <span class="result-count">
          @if (listFailed()) {
            not loaded
          } @else {
            {{ proposals().length }} loaded
          }
        </span>
      </section>

      <!--
        The tiles are computed over the newest SUMMARY_WINDOW proposals regardless of the status
        tab, so "Applied" can be non-zero while the operator is looking at Pending. They read "-"
        when that summary call has never succeeded — a failed fetch is not "0 pending".
      -->
      <section class="kpis">
        <app-metric-card
          label="Pending review"
          [value]="summaryCount('Pending')"
          format="number"
          [dotColor]="(summaryCount('Pending') ?? 0) > 0 ? '#FF9500' : undefined"
        />
        <app-metric-card label="Applied" [value]="summaryCount('Applied')" format="number" />
        <app-metric-card label="Rejected" [value]="summaryCount('Rejected')" format="number" />
        <app-metric-card label="Stale" [value]="summaryCount('Stale')" format="number" />
      </section>
      <p class="kpi-caption">Counts cover the newest {{ SUMMARY_WINDOW }} proposals.</p>

      <!-- Why the queue holds what it holds (tuner switches, evidence vs floor, last cycle). -->
      <app-auto-tune-status-panel mode="proposals" [showCard]="queueEmpty()" />

      @if (loading()) {
        <app-card-skeleton [lines]="6" />
      } @else if (listFailed()) {
        <section class="card">
          <app-error-state
            title="Could not load auto-tune proposals"
            [message]="errorMessage()"
            (retry)="refreshAll()"
          />
        </section>
      } @else {
        @if (resource.error()) {
          <p class="stale-banner" role="status">
            Last refresh failed — showing the previous result.
            <button type="button" class="link" (click)="refreshAll()">Retry</button>
          </p>
        }

        @if (proposals().length === 0) {
          @if (!queueEmpty()) {
            <section class="card">
              <app-empty-state [title]="emptyTitle()" [description]="emptyDescription()" />
            </section>
          }
        } @else {
          <section class="card">
            <table class="proposals-table">
              <thead>
                <tr>
                  <th>Knob</th>
                  <th class="num">Current</th>
                  <th class="num">Proposed</th>
                  <th class="num">Delta</th>
                  <th>Confidence</th>
                  <th class="num">Evidence</th>
                  <th>Status</th>
                  <th>Proposed</th>
                  <th class="actions-head">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (p of proposals(); track p.id) {
                  <tr [class.expanded]="expandedId() === p.id">
                    <td class="mono knob">{{ p.proposalKey }}</td>
                    <td class="num mono">{{ p.currentValue | number: '1.0-4' }}</td>
                    <td class="num mono">{{ p.proposedValue | number: '1.0-4' }}</td>
                    <td
                      class="num mono"
                      [class.positive]="p.proposedValue > p.currentValue"
                      [class.negative]="p.proposedValue < p.currentValue"
                    >
                      {{ deltaPct(p) > 0 ? '+' : '' }}{{ deltaPct(p) | number: '1.0-1' }}%
                    </td>
                    <td class="mono small">
                      [{{ p.confidenceLow | number: '1.0-3' }},
                      {{ p.confidenceHigh | number: '1.0-3' }}]
                    </td>
                    <td class="num mono">{{ p.evidenceCount | number }}</td>
                    <td>
                      <span class="status-pill" [attr.data-status]="p.status">
                        {{ p.status }}
                      </span>
                    </td>
                    <td
                      class="time"
                      [title]="(p.proposedAtUtc | date: 'yyyy-MM-dd HH:mm:ss' : 'UTC') + ' UTC'"
                    >
                      {{ p.proposedAtUtc | relativeTime }}
                    </td>
                    <td class="actions">
                      <button type="button" class="link" (click)="toggleExpand(p.id)">
                        {{ expandedId() === p.id ? 'Hide' : 'Inspect' }}
                      </button>
                      @if (p.status === 'Pending' && canManage()) {
                        <button
                          type="button"
                          class="action ok"
                          (click)="ask('apply', p)"
                          [disabled]="submitting()"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          class="action warn"
                          (click)="ask('reject', p)"
                          [disabled]="submitting()"
                        >
                          Reject
                        </button>
                      }
                    </td>
                  </tr>
                  @if (expandedId() === p.id) {
                    <tr class="detail-row">
                      <td colspan="9">
                        <h4>Rationale</h4>
                        <pre class="json">{{ formatJson(p.rationaleJson) }}</pre>
                        @if (p.reviewedAtUtc) {
                          <p class="muted small">
                            Reviewed by <strong>{{ p.reviewedBy ?? '—' }}</strong> at
                            {{ p.reviewedAtUtc | date: 'yyyy-MM-dd HH:mm' : 'UTC' }} UTC
                            @if (p.appliedAtUtc) {
                              · applied at {{ p.appliedAtUtc | date: 'yyyy-MM-dd HH:mm' : 'UTC' }}
                              UTC
                            }
                          </p>
                        }
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </section>
        }
      }

      @if (pending(); as p) {
        <div class="modal-overlay" (appBackdropClick)="cancel()">
          <div
            class="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="proposal-decision-title"
            appModalA11y
            (dismiss)="cancel()"
          >
            <header class="modal-head">
              <h2 id="proposal-decision-title">
                {{ p.kind === 'apply' ? 'Apply proposal' : 'Reject proposal' }}
              </h2>
              <button type="button" class="close-btn" (click)="cancel()" aria-label="Close">
                ×
              </button>
            </header>
            <p class="modal-target">
              <span class="mono">{{ p.proposal.proposalKey }}</span>
              <span class="muted small">
                · {{ p.proposal.currentValue | number: '1.0-4' }} →
                {{ p.proposal.proposedValue | number: '1.0-4' }}
              </span>
            </p>
            <p class="modal-desc">
              @if (p.kind === 'apply') {
                The engine will transactionally update the EngineConfig row for this knob and flip
                the proposal to Applied. Hot-reloads on the next worker cycle.
              } @else {
                Mark this proposal Rejected so the worker doesn't re-surface it. No EngineConfig
                change. Rationale below is optional (≤200 chars).
              }
            </p>
            @if (p.kind === 'reject') {
              <label class="reason-field">
                <span>Rationale (optional)</span>
                <textarea
                  rows="2"
                  maxlength="200"
                  [(ngModel)]="reasonText"
                  placeholder="Why is this proposal being rejected?"
                ></textarea>
              </label>
            }
            <footer class="modal-foot">
              <button type="button" class="btn btn-secondary" (click)="cancel()" data-autofocus>
                Cancel
              </button>
              <button
                type="button"
                class="btn btn-primary"
                (click)="confirm()"
                [disabled]="submitting()"
              >
                {{ submitting() ? 'Working…' : p.kind === 'apply' ? 'Apply' : 'Reject' }}
              </button>
            </footer>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .controls {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        flex-wrap: wrap;
      }
      .control-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-2);
      }
      .control-label {
        font-size: var(--text-sm);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
      }
      .status-tabs {
        display: inline-flex;
        gap: 4px;
        background: var(--bg-secondary);
        padding: 4px;
        border-radius: var(--radius-md);
      }
      .status-tabs button {
        background: transparent;
        border: none;
        padding: 6px 12px;
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        color: var(--text-secondary);
        cursor: pointer;
        font-weight: var(--font-medium);
      }
      .status-tabs button.active {
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm);
      }
      .control-group input {
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        min-width: 220px;
      }
      .result-count {
        font-size: var(--text-sm);
        color: var(--text-secondary);
        margin-left: auto;
        font-variant-numeric: tabular-nums;
      }
      .kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-3);
        align-items: start;
      }
      @media (max-width: 800px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .kpi-caption {
        margin: calc(-1 * var(--space-3)) 0 0;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .stale-banner {
        margin: 0;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-sm);
        border: 1px solid rgba(255, 149, 0, 0.35);
        background: rgba(255, 149, 0, 0.08);
        color: var(--text-secondary);
        font-size: var(--text-xs);
        display: flex;
        gap: var(--space-2);
        align-items: center;
      }
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--card-padding);
        box-shadow: var(--shadow-sm);
        overflow-x: auto;
      }
      .proposals-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .proposals-table th,
      .proposals-table td {
        padding: 8px 10px;
        text-align: left;
        border-bottom: 1px solid var(--border);
        vertical-align: middle;
      }
      .proposals-table th {
        color: var(--text-secondary);
        font-weight: var(--font-medium);
        font-size: var(--text-xs);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .proposals-table td.num,
      .proposals-table th.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .proposals-table th.actions-head {
        text-align: right;
      }
      .proposals-table tr.expanded {
        background: var(--bg-primary);
      }
      .proposals-table tr.detail-row td {
        background: var(--bg-primary);
        padding: var(--space-3) var(--space-4);
      }
      .knob {
        font-weight: var(--font-medium);
      }
      .mono {
        font-family: var(--font-mono);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: var(--text-xs);
      }
      .positive {
        color: var(--profit);
      }
      .negative {
        color: var(--loss);
      }
      .status-pill {
        font-size: var(--text-xs);
        padding: 2px 8px;
        border-radius: var(--radius-full);
        font-weight: var(--font-semibold);
      }
      .status-pill[data-status='Pending'] {
        background: rgba(255, 149, 0, 0.12);
        color: #c93400;
      }
      .status-pill[data-status='Applied'] {
        background: rgba(52, 199, 89, 0.12);
        color: #248a3d;
      }
      .status-pill[data-status='Rejected'] {
        background: rgba(255, 59, 48, 0.12);
        color: #d70015;
      }
      .status-pill[data-status='Stale'] {
        background: rgba(142, 142, 147, 0.16);
        color: #636366;
      }
      .time {
        color: var(--text-secondary);
        font-size: var(--text-xs);
      }
      .actions {
        display: flex;
        gap: 6px;
        align-items: center;
        justify-content: flex-end;
        white-space: nowrap;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent);
        cursor: pointer;
        font-size: var(--text-xs);
        padding: 4px 6px;
        font-weight: var(--font-medium);
      }
      .link:hover:not(:disabled) {
        text-decoration: underline;
      }
      .action {
        padding: 4px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        cursor: pointer;
      }
      .action.ok {
        color: #248a3d;
      }
      .action.ok:hover:not(:disabled) {
        background: #34c759;
        color: #fff;
      }
      .action.warn {
        color: #c93400;
      }
      .action.warn:hover:not(:disabled) {
        background: #c93400;
        color: #fff;
      }
      .action:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      h4 {
        margin: 0 0 var(--space-2);
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .json {
        background: var(--bg-secondary);
        padding: var(--space-3);
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        font-family: var(--font-mono);
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 280px;
        overflow: auto;
        color: var(--text-secondary);
      }
      .modal-overlay {
        position: fixed;
        inset: 0;
        background: var(--backdrop-scrim, rgba(0, 0, 0, 0.45));
        display: grid;
        place-items: center;
        z-index: 1000;
      }
      .modal {
        background: var(--bg-primary);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg);
        max-width: 520px;
        width: 90%;
        padding: var(--space-5);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .modal-head h2 {
        margin: 0;
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
      }
      .close-btn {
        background: none;
        border: none;
        font-size: 24px;
        color: var(--text-secondary);
        cursor: pointer;
      }
      .modal-target,
      .modal-desc {
        margin: 0;
        font-size: var(--text-sm);
      }
      .modal-target {
        color: var(--text-secondary);
      }
      .modal-desc {
        color: var(--text-primary);
      }
      .reason-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .reason-field span {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
      }
      .reason-field textarea {
        padding: 8px 12px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        font-family: var(--font-sans);
        resize: vertical;
      }
      .modal-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-3);
      }

      /* One button vocabulary for the page: outlined secondary for navigation and Refresh,
         filled accent only for the confirming action inside a modal. */
      .btn {
        display: inline-flex;
        align-items: center;
        height: 32px;
        padding: 0 14px;
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
        text-decoration: none;
        line-height: 1;
      }
      .btn-secondary {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        color: var(--text-primary);
      }
      .btn-secondary:hover:not(:disabled) {
        background: var(--bg-tertiary);
      }
      .btn-secondary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .btn-primary {
        background: var(--accent);
        color: #fff;
        border: none;
      }
      .btn-primary:disabled {
        background: var(--bg-tertiary, #d1d1d6);
        cursor: not-allowed;
      }
    `,
  ],
})
export class AutoTuneProposalsPageComponent {
  private readonly autoTune = inject(AutoTuneService);
  private readonly auth = inject(AuthService);
  /** Apply/reject need platform.engine.manage on the engine; without it proposals are read-only. */
  readonly canManage = computed(() => this.auth.hasPermission(Permission.PlatformEngineManage));
  private readonly auditTrail = inject(AuditTrailService);
  private readonly notifications = inject(NotificationService);

  protected readonly STATUS_TABS = STATUS_TABS;
  protected readonly SUMMARY_WINDOW = SUMMARY_WINDOW;
  protected readonly statusFilter = signal<AutoTuneProposalStatus | 'All'>('Pending');
  protected readonly keyFilter = signal<string>('');

  /**
   * The filtered list feeding the table. Errors are deliberately NOT swallowed here: the polled
   * resource captures them into `error()`, which is what lets the page distinguish "the engine
   * said there are none" from "the call never came back".
   */
  protected readonly resource = createPolledResource(
    () => {
      const s = this.statusFilter();
      const status = s === 'All' ? null : (s as AutoTuneProposalStatus);
      return this.autoTune
        .listProposals({
          status,
          proposalKey: this.keyFilter().trim() || null,
          limit: SUMMARY_WINDOW,
        })
        .pipe(map((res) => res.data ?? []));
    },
    {
      // Push-driven: the interval is only a fallback for a missed
      // push or a reconnect gap.
      intervalMs: 120_000,
      refreshOn: ['optimizationApproved', 'optimizationCompleted'],
    },
  );

  /**
   * Unfiltered newest-N window for the status tiles. Computing the tiles from the filtered list
   * meant every tile except the active tab's was always 0.
   */
  protected readonly summaryResource = createPolledResource(
    () =>
      this.autoTune
        .listProposals({ status: null, proposalKey: null, limit: SUMMARY_WINDOW })
        .pipe(map((res) => res.data ?? [])),
    {
      // Push-driven: the interval is only a fallback for a missed
      // push or a reconnect gap.
      intervalMs: 120_000,
      refreshOn: ['optimizationApproved', 'optimizationCompleted'],
    },
  );

  constructor() {
    effect(() => {
      this.statusFilter();
      this.keyFilter();
      this.resource.refresh();
    });
  }

  protected readonly proposals = computed(() => this.resource.value() ?? []);
  protected readonly loading = computed(
    () => this.resource.loading() && this.resource.value() === null,
  );
  /** True only when the list has never loaded — a later poll failure keeps the last result. */
  protected readonly listFailed = computed(
    () => this.resource.error() !== null && this.resource.value() === null,
  );
  protected readonly errorMessage = computed(() => {
    const err = this.resource.error() as { status?: number; error?: { message?: string } } | null;
    const detail = err?.error?.message ?? (err?.status ? `HTTP ${err.status}` : null);
    return (
      (detail ? `${detail}. ` : '') +
      'The CompositeMLAutoTuningWorker may not be running — check System Health.'
    );
  });

  protected summaryCount(status: AutoTuneProposalStatus): number | null {
    const xs = this.summaryResource.value();
    if (xs === null) return null;
    return xs.filter((p) => p.status === status).length;
  }

  /** Nothing to review and no filter narrowing it: the status panel explains why. */
  protected readonly queueEmpty = computed(
    () =>
      !this.loading() &&
      !this.listFailed() &&
      this.proposals().length === 0 &&
      !this.keyFilter().trim() &&
      (this.statusFilter() === 'Pending' || this.statusFilter() === 'All'),
  );

  protected readonly emptyTitle = computed(() => {
    if (this.keyFilter().trim()) return 'No proposals match';
    const s = this.statusFilter();
    return s === 'All' ? 'No proposals yet' : `No ${s.toLowerCase()} proposals`;
  });
  protected readonly emptyDescription = computed(() =>
    this.keyFilter().trim()
      ? 'Nothing matches the knob filter. Clear it or switch status tabs.'
      : 'The worker emits new proposals on its own schedule; there is nothing to review right now.',
  );

  protected refreshAll(): void {
    this.resource.refresh();
    this.summaryResource.refresh();
  }

  protected deltaPct(p: AutoTuneProposalDto): number {
    if (p.currentValue === 0) return 0;
    return ((p.proposedValue - p.currentValue) / Math.abs(p.currentValue)) * 100;
  }

  protected readonly expandedId = signal<number | null>(null);
  protected toggleExpand(id: number): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  protected formatJson(json: string): string {
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  }

  protected readonly pending = signal<PendingAction | null>(null);
  protected reasonText = '';
  protected readonly submitting = signal(false);

  protected ask(kind: ActionKind, proposal: AutoTuneProposalDto): void {
    this.reasonText = '';
    this.pending.set({ kind, proposal });
  }

  protected cancel(): void {
    if (this.submitting()) return;
    this.pending.set(null);
  }

  protected confirm(): void {
    const p = this.pending();
    if (!p) return;
    this.submitting.set(true);
    const reason = this.reasonText.trim();
    const obs =
      p.kind === 'apply'
        ? this.autoTune.applyProposal(p.proposal.id)
        : this.autoTune.rejectProposal(p.proposal.id, reason || null);
    obs
      .pipe(
        finalize(() => {
          this.submitting.set(false);
          this.pending.set(null);
          this.refreshAll();
        }),
      )
      .subscribe({
        next: (res) => {
          // The engine refuses with HTTP 200 + status:false (already applied, stale knob…);
          // that used to close the modal with no word at all.
          if (!res.status) {
            this.notifications.error(
              res.message || `The engine refused to ${p.kind} proposal ${p.proposal.proposalKey}.`,
            );
            return;
          }
          this.notifications.success(
            p.kind === 'apply'
              ? `Applied ${p.proposal.proposalKey}`
              : `Rejected ${p.proposal.proposalKey}`,
          );
          this.auditTrail
            .create({
              entityType: 'AutoTuneProposal',
              entityId: p.proposal.id,
              decisionType:
                p.kind === 'apply' ? 'AutoTuneProposalApplied' : 'AutoTuneProposalRejected',
              outcome: p.kind === 'apply' ? 'Applied' : 'Rejected',
              reason: reason || null,
              contextJson: JSON.stringify({
                proposalKey: p.proposal.proposalKey,
                currentValue: p.proposal.currentValue,
                proposedValue: p.proposal.proposedValue,
                evidenceCount: p.proposal.evidenceCount,
              }),
              source: 'AdminUI',
            })
            .subscribe({ error: () => undefined });
        },
        // Transport errors are toasted by the error interceptor.
        error: () => undefined,
      });
  }
}
