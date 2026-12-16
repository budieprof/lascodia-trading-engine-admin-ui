import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { LscCanDirective } from '@core/auth/can.directive';
import { NotificationService } from '@core/notifications/notification.service';
import { createPolledResource } from '@core/polling/polled-resource';
import { refetchOnChange } from '@core/polling/refetch-on-change';
import { errorText, reportable } from '@features/iam/iam.logic';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { MarketDataIntegrityApiService } from '../md-integrity-api.service';
import {
  SEVERITIES,
  SYMBOL_PATTERN,
  normSymbol,
  prettyJson,
  severityTone,
  utcText,
  violationStatusTone,
} from '../md-integrity.logic';
import type { IntegrityViolation, IntegrityViolationFilter } from '../md-integrity.types';
import { MdReasonDialogComponent } from './md-reason-dialog.component';

const PAGE_SIZE = 25;
const STATUSES = [
  { key: 'Unresolved', label: 'Unresolved' },
  { key: 'Open', label: 'Open' },
  { key: 'Acknowledged', label: 'Acknowledged' },
  { key: 'Resolved', label: 'Resolved' },
  { key: '', label: 'All' },
] as const;
const KINDS = ['mixing', 'divergence', 'consistency', 'fallback-history'] as const;

/**
 * Integrity violations of the stream reconciliation (engine `POST admin/md/reconciliation/violations/list`): what was
 * found (kind, check, severity, symbol, table, offending source, rows), when it was first and last seen, and who
 * acknowledged or resolved it. Nothing is repaired by the engine: a person acknowledges (someone is on it — the alert
 * stays) and resolves (with what was done) — each with a reason, `platform.marketdata.integrity.manage`. Live through
 * `marketDataIntegrityViolation`.
 */
@Component({
  selector: 'app-md-violations-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LscCanDirective, MdReasonDialogComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    <section class="card" aria-labelledby="mdi-vio-title" data-testid="mdi-violations">
      <header class="card-head">
        <h3 id="mdi-vio-title">Integrity violations</h3>
        @if (list.value(); as v) {
          <span class="count" [class.bad]="v.pager.totalItemCount > 0 && status() !== 'Resolved'">{{
            v.pager.totalItemCount
          }}</span>
        }
        <span class="hint"
          >never repaired automatically — a person acknowledges, investigates and resolves</span
        >
        <span class="spacer"></span>
        <app-refresh-button [refreshing]="list.refreshing()" (refresh)="list.refresh()" />
      </header>
      <div class="toolbar" role="group" aria-label="Filter violations">
        <div class="seg" role="group" aria-label="Status">
          @for (s of statuses; track s.key) {
            <button
              type="button"
              [class.on]="status() === s.key"
              [attr.aria-pressed]="status() === s.key"
              (click)="status.set(s.key); page.set(1)"
            >
              {{ s.label }}
            </button>
          }
        </div>
        <label class="field">
          <span class="label">Severity</span>
          <select
            class="select-sm"
            [ngModel]="severity()"
            (ngModelChange)="severity.set($event); page.set(1)"
          >
            <option value="">any</option>
            @for (s of severities; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span class="label">Kind</span>
          <select
            class="select-sm"
            [ngModel]="kind()"
            (ngModelChange)="kind.set($event); page.set(1)"
          >
            <option value="">any</option>
            @for (k of kinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span class="label">Symbol</span>
          <input
            class="input-sm"
            maxlength="10"
            placeholder="all"
            autocomplete="off"
            [ngModel]="symbol()"
            (ngModelChange)="symbol.set($event); page.set(1)"
          />
        </label>
      </div>

      @if (list.error() && !list.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(list.error()) }}
        </p>
      } @else if (list.loading()) {
        <p class="pad muted">Loading…</p>
      } @else if (rows().length === 0) {
        <div class="empty" data-testid="mdi-vio-empty">
          <strong>No violation matches.</strong>
          The reconciliation opens one when stored history mixes sources, a secondary diverges
          beyond the bound, the designated candles disagree with their ticks, or a fallback episode
          left a trace in history.
        </div>
      } @else {
        <div class="table-wrap">
          <table class="grid" data-testid="mdi-vio-rows">
            <caption class="sr-only">
              Integrity violations
            </caption>
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">What</th>
                <th scope="col">Symbol</th>
                <th scope="col">Where</th>
                <th scope="col" class="num">Rows</th>
                <th scope="col">Seen</th>
                <th scope="col">Status</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (v of rows(); track v.id) {
                <tr [attr.data-id]="v.id">
                  <td>
                    <span class="chip" [class]="'chip ' + sevTone(v.severity)">{{
                      v.severity
                    }}</span>
                  </td>
                  <td class="small">
                    <strong>{{ v.kind }}</strong> <span class="mono">{{ v.check }}</span>
                    <span class="sub">{{ v.detail }}</span>
                  </td>
                  <td>
                    <span class="ident">{{ v.symbol }}</span>
                  </td>
                  <td class="small">
                    {{ v.table ?? '—' }}
                    @if (v.offendingSource) {
                      <span class="sub">from {{ v.offendingSource }}</span>
                    }
                  </td>
                  <td class="num">{{ v.rowCount }}</td>
                  <td class="small nowrap">
                    {{ utc(v.lastSeenUtc) }}
                    <span class="sub"
                      >{{ v.occurrences }}× since {{ utc(v.firstSeenUtc, false) }}</span
                    >
                  </td>
                  <td class="small">
                    <span class="dot" [class]="statusTone(v.status)" data-testid="mdi-vio-status">{{
                      v.status
                    }}</span>
                    @if (v.resolvedBy) {
                      <span class="sub">by {{ v.resolvedBy }}</span>
                    } @else if (v.acknowledgedBy) {
                      <span class="sub">by {{ v.acknowledgedBy }}</span>
                    }
                  </td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      [attr.aria-expanded]="open() === v.id"
                      [attr.aria-controls]="'mdi-vio-' + v.id"
                      (click)="open.set(open() === v.id ? null : v.id)"
                    >
                      Details
                    </button>
                    <ng-container *lscCan="'platform.marketdata.integrity.manage'">
                      @if (v.status === 'Open') {
                        <button
                          type="button"
                          class="btn btn-sm btn-ghost"
                          (click)="start('acknowledge', v)"
                          [attr.aria-label]="'Acknowledge violation ' + v.id"
                        >
                          Acknowledge
                        </button>
                      }
                      @if (v.status !== 'Resolved') {
                        <button
                          type="button"
                          class="btn btn-sm btn-ghost"
                          (click)="start('resolve', v)"
                          [attr.aria-label]="'Resolve violation ' + v.id"
                        >
                          Resolve
                        </button>
                      }
                    </ng-container>
                  </td>
                </tr>
                @if (open() === v.id) {
                  <tr class="detail" [id]="'mdi-vio-' + v.id">
                    <td colspan="8">
                      <dl class="kv">
                        <div>
                          <dt>Violation</dt>
                          <dd>#{{ v.id }} · runs #{{ v.firstRunId }} → #{{ v.lastRunId }}</dd>
                        </div>
                        <div>
                          <dt>First seen</dt>
                          <dd>{{ utc(v.firstSeenUtc) }}</dd>
                        </div>
                        @if (v.acknowledgedAtUtc) {
                          <div>
                            <dt>Acknowledged</dt>
                            <dd>
                              {{ utc(v.acknowledgedAtUtc) }} by {{ v.acknowledgedBy }}:
                              {{ v.acknowledgeReason }}
                            </dd>
                          </div>
                        }
                        @if (v.resolvedAtUtc) {
                          <div>
                            <dt>Resolved</dt>
                            <dd>
                              {{ utc(v.resolvedAtUtc) }} by {{ v.resolvedBy }}:
                              {{ v.resolveReason }}
                            </dd>
                          </div>
                        }
                      </dl>
                      <p class="small">{{ v.detail }}</p>
                      @if (v.sampleJson) {
                        <pre class="json" aria-label="Sample rows">{{ json(v.sampleJson) }}</pre>
                      }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        <nav class="pager" aria-label="Violation pages">
          <span>Page {{ page() }} of {{ pages() }}</span>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            [disabled]="page() <= 1"
            (click)="page.set(page() - 1)"
          >
            Previous
          </button>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            [disabled]="page() >= pages()"
            (click)="page.set(page() + 1)"
          >
            Next
          </button>
        </nav>
      }
    </section>

    <app-md-reason-dialog
      [open]="!!acting()"
      [title]="actTitle()"
      [message]="
        acting()?.kind === 'resolve'
          ? 'Say what was done. Nothing is repaired by the engine; if it happens again, a new violation opens.'
          : 'Someone is on it. The alert stays until the violation is resolved.'
      "
      [confirmLabel]="acting()?.kind === 'resolve' ? 'Resolve' : 'Acknowledge'"
      [reasonLabel]="acting()?.kind === 'resolve' ? 'What was done' : 'Reason'"
      [busy]="busy()"
      [error]="actError()"
      (confirmed)="submit($event)"
      (cancelled)="close()"
    />
  `,
})
export class MdViolationsPanelComponent {
  private readonly api = inject(MarketDataIntegrityApiService);
  private readonly notify = inject(NotificationService);

  /** Preselects a severity (the overview's severity chips). */
  readonly initialSeverity = input<string | null>(null);

  protected readonly statuses = STATUSES;
  protected readonly severities = SEVERITIES;
  protected readonly kinds = KINDS;
  protected readonly utc = utcText;
  protected readonly sevTone = severityTone;
  protected readonly statusTone = violationStatusTone;
  protected readonly json = prettyJson;

  readonly status = signal<string>('Unresolved');
  readonly severity = signal('');
  readonly kind = signal('');
  readonly symbol = signal('');
  readonly page = signal(1);
  readonly open = signal<number | null>(null);

  readonly filter = computed<IntegrityViolationFilter>(() => {
    const f: IntegrityViolationFilter = {};
    if (this.status()) f.status = this.status();
    if (this.severity()) f.severity = this.severity();
    if (this.kind()) f.kind = this.kind();
    const s = normSymbol(this.symbol());
    if (s && SYMBOL_PATTERN.test(s)) f.symbol = s;
    return f;
  });

  readonly list = createPolledResource(
    () =>
      this.api.violations({
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
        filter: this.filter(),
      }),
    {
      intervalMs: 60_000,
      refreshOn: ['marketDataIntegrityViolation'],
      key: () => [this.page(), this.filter()],
    },
  );
  readonly rows = computed(() => this.list.value()?.data ?? []);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.list.value()?.pager.totalItemCount ?? 0) / PAGE_SIZE)),
  );

  readonly acting = signal<{ kind: 'acknowledge' | 'resolve'; row: IntegrityViolation } | null>(
    null,
  );
  readonly actTitle = computed(() => {
    const a = this.acting();
    return a ? `${a.kind === 'resolve' ? 'Resolve' : 'Acknowledge'} violation #${a.row.id}` : '';
  });
  readonly busy = signal(false);
  readonly actError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const sev = this.initialSeverity();
      if (sev)
        untracked(() => {
          this.severity.set(sev);
          this.status.set('Unresolved');
          this.page.set(1);
        });
    });
    refetchOnChange(
      () => [this.page(), this.filter()],
      () => this.list.refresh(),
      300,
    );
  }

  errorOf(err: unknown): string {
    return errorText(err, 'The engine did not answer.');
  }

  start(kind: 'acknowledge' | 'resolve', row: IntegrityViolation): void {
    this.actError.set(null);
    this.acting.set({ kind, row });
  }

  close(): void {
    if (this.busy()) return;
    this.acting.set(null);
  }

  submit(reason: string): void {
    const a = this.acting();
    if (!a || this.busy()) return;
    this.busy.set(true);
    this.actError.set(null);
    const call =
      a.kind === 'resolve'
        ? this.api.resolve(a.row.id, reason)
        : this.api.acknowledge(a.row.id, reason);
    call.subscribe({
      next: (v) => {
        this.busy.set(false);
        this.acting.set(null);
        this.notify.success(`Violation #${v.id} ${v.status.toLowerCase()}.`);
        this.list.refresh();
      },
      error: (e) => {
        this.busy.set(false);
        if (reportable(e)) this.actError.set(errorText(e, 'The engine refused the change.'));
      },
    });
  }
}
