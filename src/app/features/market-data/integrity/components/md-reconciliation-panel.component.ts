import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { EMPTY, Subscription, catchError, switchMap, take, takeWhile, timer } from 'rxjs';

import { LscCanDirective } from '@core/auth/can.directive';
import { NotificationService } from '@core/notifications/notification.service';
import { createPolledResource } from '@core/polling/polled-resource';
import { refetchOnChange } from '@core/polling/refetch-on-change';
import { RealtimeService } from '@core/realtime/realtime.service';
import { errorText, reportable } from '@features/iam/iam.logic';
import { iamResource } from '@features/iam/shared/iam-resource';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { MarketDataIntegrityApiService } from '../md-integrity-api.service';
import {
  SEVERITIES,
  SYMBOL_PATTERN,
  isTerminalRun,
  normSymbol,
  runNowProblems,
  runStatusTone,
  runTiming,
  severityTone,
  utcInputToIso,
  utcText,
  windowText,
  type RunNowDraft,
} from '../md-integrity.logic';
import type {
  ReconciliationCompletedEvent,
  ReconciliationRunDetail,
  ReconciliationRunFilter,
} from '../md-integrity.types';
import { MdReasonDialogComponent } from './md-reason-dialog.component';
import { MdReconResultsComponent } from './md-recon-results.component';

const PAGE_SIZE = 20;
const POLL_MS = 3_000;
/** Stop following a job after this many polls (~20 minutes); the history still shows it. */
const MAX_POLLS = 400;

/**
 * The stream reconciliation (engine `admin/md/reconciliation/*`, research role): the latest completed run with its
 * per-symbol results, unresolved violations by severity and the queued / running jobs; "run now" (one symbol or all,
 * a window of at most 24 h) as a background job this page follows until it finishes; the run history and any run's
 * checks. Live through `marketDataReconciliationCompleted` and `marketDataIntegrityViolation`.
 */
@Component({
  selector: 'app-md-reconciliation-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    LscCanDirective,
    MdReasonDialogComponent,
    MdReconResultsComponent,
    RefreshButtonComponent,
  ],
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    <section class="card" aria-labelledby="mdi-rec-title" data-testid="mdi-recon">
      <header class="card-head">
        <span class="tone" [class]="headTone()"></span>
        <h3 id="mdi-rec-title">Latest run</h3>
        @if (overview.value(); as o) {
          <span class="hint">
            {{
              o.enabled
                ? 'scheduled every ' + o.intervalMinutes + ' min'
                : 'scheduled runs off (run now still works)'
            }}
          </span>
        }
        <span class="spacer"></span>
        <button
          *lscCan="'platform.marketdata.integrity.manage'"
          type="button"
          class="btn btn-sm btn-primary"
          (click)="openRunNow()"
          data-testid="mdi-run-now"
        >
          Run now…
        </button>
        <app-refresh-button [refreshing]="overview.refreshing()" (refresh)="overview.refresh()" />
      </header>

      @if (overview.error() && !overview.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(overview.error()) }}
        </p>
      } @else if (!overview.value()) {
        <p class="pad muted">Loading…</p>
      } @else {
        @let o = overview.value()!;
        <div class="card-body">
          <div
            class="row"
            role="group"
            aria-label="Unresolved violations by severity"
            data-testid="mdi-open-by-sev"
          >
            <span class="small muted">Unresolved violations: {{ o.openViolations }}</span>
            @for (sev of severities; track sev) {
              @if (o.openViolationsBySeverity[sev]) {
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  (click)="showViolations.emit(sev)"
                  [attr.aria-label]="
                    sev + ' ' + o.openViolationsBySeverity[sev] + ': show these violations'
                  "
                >
                  <span class="chip" [class]="'chip ' + sevTone(sev)"
                    >{{ sev }} {{ o.openViolationsBySeverity[sev] }}</span
                  >
                </button>
              }
            }
          </div>
          @if (o.latestRun; as r) {
            <dl class="kv" data-testid="mdi-latest-run">
              <div>
                <dt>Run</dt>
                <dd>#{{ r.id }} · {{ r.manual ? 'manual' : 'scheduled' }}</dd>
              </div>
              <div>
                <dt>Window</dt>
                <dd>{{ window(r.windowFromUtc, r.windowToUtc) }}</dd>
              </div>
              <div>
                <dt>Completed</dt>
                <dd>{{ utc(r.completedAtUtc) }}</dd>
              </div>
              <div>
                <dt>Checks</dt>
                <dd>
                  {{ r.checksFailed }} failed of {{ r.checksRun }} · {{ r.symbolsChecked }} symbols
                </dd>
              </div>
              <div>
                <dt>Violations opened</dt>
                <dd>{{ r.violationsOpened }}</dd>
              </div>
            </dl>
          } @else {
            <p class="muted small">No run has completed yet.</p>
          }
          @if (o.activeJobs.length) {
            <ul class="small" data-testid="mdi-active-jobs">
              @for (j of o.activeJobs; track j.id) {
                <li>
                  <span class="dot" [class]="runTone(j.status)">#{{ j.id }} {{ j.status }}</span>
                  {{ j.symbol ?? 'all symbols' }} · {{ window(j.windowFromUtc, j.windowToUtc) }} ·
                  queued {{ utc(j.queuedAtUtc) }}{{ j.requestedBy ? ' by ' + j.requestedBy : '' }}
                </li>
              }
            </ul>
          }
        </div>
        <app-md-recon-results
          [symbols]="o.symbols"
          caption="Latest run: results per symbol"
          idPrefix="mdi-lr-"
        />
      }
    </section>

    @if (job(); as j) {
      <section class="card" aria-labelledby="mdi-job-title" data-testid="mdi-job">
        <header class="card-head">
          <span class="tone" [class]="jobTone()"></span>
          <h3 id="mdi-job-title">Run now: job #{{ j.id }}</h3>
          <span class="hint" role="status" aria-live="polite" data-testid="mdi-job-status">
            {{ jobDetail() ? timing(jobDetail()!.run) : j.status
            }}{{ j.alreadyQueued ? ' · this scope was already queued' : '' }}
          </span>
          <span class="spacer"></span>
          <button type="button" class="btn btn-sm btn-ghost" (click)="stopFollowing()">
            Close
          </button>
        </header>
        @if (jobError()) {
          <p class="pad small muted" role="status">{{ jobError() }} Still trying.</p>
        }
        @if (jobDetail(); as d) {
          @if (d.run.error) {
            <p class="pad" role="alert"><span class="chip bad">Failed</span> {{ d.run.error }}</p>
          }
          @if (done(d)) {
            <p class="pad small">
              {{ d.run.checksFailed }} failed of {{ d.run.checksRun }} checks ·
              {{ d.run.violationsOpened }} violation(s) opened · window
              {{ window(d.run.windowFromUtc, d.run.windowToUtc) }}
            </p>
            <app-md-recon-results
              [symbols]="d.symbols"
              caption="Job results per symbol"
              idPrefix="mdi-job-"
            />
          }
        }
      </section>
    }

    <section class="card" aria-labelledby="mdi-runs-title" data-testid="mdi-runs">
      <header class="card-head">
        <h3 id="mdi-runs-title">Run history</h3>
        @if (runs.value(); as v) {
          <span class="count">{{ v.pager.totalItemCount }}</span>
        }
        <span class="spacer"></span>
        <app-refresh-button [refreshing]="runs.refreshing()" (refresh)="runs.refresh()" />
      </header>
      <div class="toolbar" role="group" aria-label="Filter runs">
        <label class="field">
          <span class="label">Status</span>
          <select
            class="select-sm"
            [ngModel]="status()"
            (ngModelChange)="status.set($event); page.set(1)"
          >
            <option value="">any</option>
            <option value="Queued">Queued</option>
            <option value="Running">Running</option>
            <option value="Completed">Completed</option>
            <option value="Failed">Failed</option>
          </select>
        </label>
        <label class="field">
          <span class="label">Kind</span>
          <select
            class="select-sm"
            [ngModel]="manual()"
            (ngModelChange)="manual.set($event); page.set(1)"
          >
            <option value="">any</option>
            <option value="manual">run now</option>
            <option value="scheduled">scheduled</option>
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
      @if (runs.error() && !runs.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(runs.error()) }}
        </p>
      } @else if (runs.loading()) {
        <p class="pad muted">Loading…</p>
      } @else if (runRows().length === 0) {
        <p class="pad muted small">No run matches.</p>
      } @else {
        <div class="table-wrap">
          <table class="grid" data-testid="mdi-run-rows">
            <caption class="sr-only"> Reconciliation runs </caption>
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Status</th>
                <th scope="col">Scope</th>
                <th scope="col">Window</th>
                <th scope="col">Queued</th>
                <th scope="col" class="num">Checks failed / run</th>
                <th scope="col" class="num">Violations opened</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (r of runRows(); track r.id) {
                <tr [class.is-editing]="selected() === r.id">
                  <td>
                    <span class="ident">#{{ r.id }}</span>
                    <span class="sub">{{ r.manual ? 'run now' : 'scheduled' }}</span>
                  </td>
                  <td>
                    <span class="dot" [class]="runTone(r.status)">{{ r.status }}</span>
                    <span class="sub">{{ timing(r) }}</span>
                    @if (r.error) {
                      <span class="sub">{{ r.error }}</span>
                    }
                  </td>
                  <td class="small">
                    {{ r.symbol ?? 'all symbols' }}
                    @if (r.requestedBy) {
                      <span class="sub"
                        >{{ r.requestedBy }}{{ r.reason ? ': ' + r.reason : '' }}</span
                      >
                    }
                  </td>
                  <td class="small nowrap">{{ window(r.windowFromUtc, r.windowToUtc) }}</td>
                  <td class="small nowrap">{{ utc(r.queuedAtUtc) }}</td>
                  <td class="num">{{ r.checksFailed }} / {{ r.checksRun }}</td>
                  <td class="num">{{ r.violationsOpened }}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      [attr.aria-pressed]="selected() === r.id"
                      (click)="select(r.id)"
                      [attr.aria-label]="
                        (selected() === r.id ? 'Hide the checks' : 'Checks') + ' of run ' + r.id
                      "
                    >
                      {{ selected() === r.id ? 'Hide' : 'Checks' }}
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <nav class="pager" aria-label="Run pages">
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

    @if (selected()) {
      <section class="card" aria-labelledby="mdi-run-detail-title" data-testid="mdi-run-detail">
        <header class="card-head">
          <h3 id="mdi-run-detail-title">Run #{{ selected() }}</h3>
          @if (detail.value(); as d) {
            <span class="dot" [class]="runTone(d.run.status)">{{ d.run.status }}</span>
            <span class="hint">{{ window(d.run.windowFromUtc, d.run.windowToUtc) }}</span>
          }
          <span class="spacer"></span>
          <button type="button" class="btn btn-sm btn-ghost" (click)="select(null)">Close</button>
        </header>
        @if (detail.error()) {
          <p class="pad" role="alert">
            <span class="chip bad">Could not load</span> {{ detail.error() }}
          </p>
        } @else if (detail.loading() && !detail.value()) {
          <p class="pad muted">Loading…</p>
        } @else if (detail.value(); as d) {
          @if (d.run.summaryJson) {
            <details class="card-body">
              <summary class="small">Run summary</summary>
              <pre class="json">{{ d.run.summaryJson }}</pre>
            </details>
          }
          <app-md-recon-results
            [symbols]="d.symbols"
            [caption]="'Run ' + d.run.id + ': results per symbol'"
            idPrefix="mdi-rd-"
          />
        }
      </section>
    }

    <app-md-reason-dialog
      [open]="!!draft()"
      title="Run a reconciliation now"
      message="A background job on the research role: it reads market data and writes only its results, violations and alerts — it never repairs anything. Leave the window blank for the last MaxWindowMinutes."
      confirmLabel="Queue the run"
      [problems]="draftProblems()"
      [busy]="busy()"
      [error]="runError()"
      (confirmed)="runNow($event)"
      (cancelled)="closeRunNow()"
    >
      @if (draft(); as d) {
        <div class="form-grid">
          <label class="field">
            <span class="label">Symbol (blank = every symbol)</span>
            <input
              class="input"
              maxlength="10"
              autocomplete="off"
              [ngModel]="d.symbol"
              (ngModelChange)="patch({ symbol: $event })"
              data-testid="mdi-run-symbol"
            />
          </label>
          <label class="field">
            <span class="label">From (UTC)</span>
            <input
              class="input"
              type="datetime-local"
              [ngModel]="d.from"
              (ngModelChange)="patch({ from: $event })"
              data-testid="mdi-run-from"
            />
          </label>
          <label class="field">
            <span class="label">To (UTC, at most 24 h later)</span>
            <input
              class="input"
              type="datetime-local"
              [ngModel]="d.to"
              (ngModelChange)="patch({ to: $event })"
              data-testid="mdi-run-to"
            />
          </label>
        </div>
      }
    </app-md-reason-dialog>
  `,
})
export class MdReconciliationPanelComponent {
  private readonly api = inject(MarketDataIntegrityApiService);
  private readonly notify = inject(NotificationService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  /** A severity chip was clicked: show those violations. */
  readonly showViolations = output<string>();

  protected readonly severities = SEVERITIES;
  protected readonly utc = utcText;
  protected readonly window = windowText;
  protected readonly timing = runTiming;
  protected readonly runTone = runStatusTone;
  protected readonly sevTone = severityTone;
  protected readonly done = (d: ReconciliationRunDetail) => isTerminalRun(d.run.status);

  readonly overview = createPolledResource(() => this.api.overview(), {
    intervalMs: 60_000,
    refreshOn: ['marketDataReconciliationCompleted', 'marketDataIntegrityViolation'],
  });
  readonly headTone = computed(() => {
    const o = this.overview.value();
    if (!o) return '';
    const sev = o.openViolationsBySeverity;
    if (sev['Critical'] || sev['High']) return 'bad';
    return o.openViolations || (o.latestRun?.checksFailed ?? 0) > 0 ? 'warn' : 'ok';
  });

  // ── History ──
  readonly status = signal('');
  readonly manual = signal<'' | 'manual' | 'scheduled'>('');
  readonly symbol = signal('');
  readonly page = signal(1);
  readonly filter = computed<ReconciliationRunFilter>(() => {
    const f: ReconciliationRunFilter = {};
    if (this.status()) f.status = this.status();
    if (this.manual()) f.manual = this.manual() === 'manual';
    const s = normSymbol(this.symbol());
    if (s && SYMBOL_PATTERN.test(s)) f.symbol = s;
    return f;
  });
  readonly runs = createPolledResource(
    () =>
      this.api.runs({
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
        filter: this.filter(),
      }),
    {
      intervalMs: 60_000,
      refreshOn: ['marketDataReconciliationCompleted'],
      key: () => [this.page(), this.filter()],
    },
  );
  readonly runRows = computed(() => this.runs.value()?.data ?? []);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.runs.value()?.pager.totalItemCount ?? 0) / PAGE_SIZE)),
  );

  // ── One run's checks ──
  readonly selected = signal<number | null>(null);
  readonly detail = iamResource<ReconciliationRunDetail | null>(
    () => this.api.run(this.selected() ?? 0),
    null,
    'Could not load the run.',
  );

  // ── Run now ──
  readonly draft = signal<RunNowDraft | null>(null);
  readonly draftProblems = computed(() => {
    const d = this.draft();
    return d ? runNowProblems(d) : [];
  });
  readonly busy = signal(false);
  readonly runError = signal<string | null>(null);

  // ── The job being followed ──
  readonly job = signal<{ id: number; status: string; alreadyQueued: boolean } | null>(null);
  readonly jobDetail = signal<ReconciliationRunDetail | null>(null);
  readonly jobError = signal<string | null>(null);
  readonly jobTone = computed(() =>
    runStatusTone(this.jobDetail()?.run.status ?? this.job()?.status),
  );
  private jobSub: Subscription | null = null;

  constructor() {
    refetchOnChange(
      () => [this.page(), this.filter()],
      () => this.runs.refresh(),
      300,
    );
    this.realtime
      .on<ReconciliationCompletedEvent>('marketDataReconciliationCompleted')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        const j = this.job();
        if (e && j && e.runId === j.id) this.follow(j.id); // fetch the result now rather than at the next tick
        if (e && e.runId === this.selected()) this.detail.reload();
      });
    this.destroyRef.onDestroy(() => this.jobSub?.unsubscribe());
  }

  errorOf(err: unknown): string {
    return errorText(err, 'The engine did not answer.');
  }

  select(id: number | null): void {
    this.selected.set(this.selected() === id ? null : id);
    if (this.selected() !== null) {
      this.detail.value.set(null);
      this.detail.reload();
    }
  }

  openRunNow(): void {
    this.runError.set(null);
    this.draft.set({ symbol: '', from: '', to: '' });
  }

  closeRunNow(): void {
    if (this.busy()) return;
    this.draft.set(null);
  }

  patch(p: Partial<RunNowDraft>): void {
    this.draft.update((d) => (d ? { ...d, ...p } : d));
  }

  runNow(reason: string): void {
    const d = this.draft();
    if (!d || this.busy() || this.draftProblems().length) return;
    const symbol = normSymbol(d.symbol);
    const fromUtc = utcInputToIso(d.from);
    const toUtc = utcInputToIso(d.to);
    this.busy.set(true);
    this.runError.set(null);
    this.api
      .runNow({
        ...(symbol ? { symbol } : {}),
        ...(fromUtc && toUtc ? { fromUtc, toUtc } : {}),
        reason,
      })
      .subscribe({
        next: (j) => {
          this.busy.set(false);
          this.draft.set(null);
          this.job.set({ id: j.jobId, status: j.status, alreadyQueued: j.alreadyQueued });
          this.jobDetail.set(null);
          this.notify.success(
            j.alreadyQueued
              ? `A run of this scope is already ${j.status.toLowerCase()} (job #${j.jobId}); following it.`
              : `Queued as job #${j.jobId}; the research role starts it within seconds.`,
          );
          this.follow(j.jobId);
          this.overview.refresh();
          this.runs.refresh();
        },
        error: (e) => {
          this.busy.set(false);
          if (reportable(e)) this.runError.set(errorText(e, 'The engine refused the run.'));
        },
      });
  }

  /** Polls the job (`GET reconciliation/runs/{id}`) until it completes or fails. */
  follow(id: number): void {
    this.jobSub?.unsubscribe();
    this.jobError.set(null);
    this.jobSub = timer(0, POLL_MS)
      .pipe(
        take(MAX_POLLS),
        switchMap(() =>
          this.api.run(id).pipe(
            catchError((e) => {
              this.jobError.set(errorText(e, 'Could not read the job.'));
              return EMPTY;
            }),
          ),
        ),
        takeWhile((d) => !isTerminalRun(d.run.status), true),
      )
      .subscribe((d) => {
        this.jobError.set(null);
        this.jobDetail.set(d);
        if (isTerminalRun(d.run.status)) {
          this.overview.refresh();
          this.runs.refresh();
        }
      });
  }

  stopFollowing(): void {
    this.jobSub?.unsubscribe();
    this.jobSub = null;
    this.job.set(null);
    this.jobDetail.set(null);
  }
}
