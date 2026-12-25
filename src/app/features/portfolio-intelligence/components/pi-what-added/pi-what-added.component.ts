import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData, TradingAccountDto } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import {
  RkChipComponent,
  verdictState,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { filteredCaption, totalIn, totalOf } from '../../model/pi-totals';
import type { PortfolioListPage } from '../../types/pi.types';
import {
  STATUS_TONE,
  decisionOf,
  subjectIdsOf,
  nextObservationText,
  isTerminal,
  listQueryFor,
  whatAddedProblems,
  whatAddedRequest,
  type WhatAddedContext,
} from '../../model/pi-compare';
import { dateInputToIso, utc, utcDate } from '../../model/pi-logic';
import { PiApiService, PiCompareApiService } from '../../services/pi-api.service';
import { PiActivityService } from '../../services/pi-activity.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

/** How often an entry re-probes while the engine does not serve comparisons yet, or a comparison is still running. */
export const REPROBE_MS = 60_000;
export const RUNNING_POLL_MS = 10_000;
const PAGE_SIZE = 10;

/**
 * The status filter (contract §10: `status` takes a comma list). "In progress" is `Queued,Running`; '' = every status.
 */
export const WHAT_ADDED_STATUS_FILTERS: readonly { value: string; label: string }[] = [
  { value: '', label: 'Every status' },
  { value: 'Queued,Running', label: 'In progress (queued or running)' },
  { value: 'Completed', label: 'Completed' },
  { value: 'Deferred', label: 'Deferred' },
  { value: 'Failed,Refused', label: 'Failed or refused' },
  { value: 'Stale', label: 'Stale' },
];

let nextId = 0;

/**
 * "What did this strategy add?" (FR-P05) — the entry point on strategy detail, account detail and portfolio backtest
 * detail (and the account's "What did it add?" tab). It lists the comparisons of its subject (PI-2
 * `GET comparisons/list`), links each to its comparison view, and offers to queue one (`portfolio.manage`, confirmed:
 * a comparison replays history from one frozen start and charges a look at that history to its trial family — it never
 * changes an allocation, a binding or an order). Until the engine serves the comparison routes (a plain 404) it says so
 * and re-probes on its own, becoming the real view as soon as the route serves. Rendered only for `portfolio.read`.
 * Inline styles: it is embedded in pages outside the area (their specs do not resolve `styleUrls`).
 */
@Component({
  selector: 'app-pi-what-added',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, ConfirmDialogComponent, RkChipComponent],
  styles: [
    `
      :host {
        display: block;
      }
      .wa {
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
        padding: 12px 14px;
        margin: 12px 0;
        background: var(--rk-surface, var(--bg-secondary, transparent));
        font-size: 13px;
      }
      a {
        color: var(--accent, #2563eb);
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-top: 6px;
        font-size: 12px;
      }
      .sub {
        display: block;
        color: var(--text-secondary);
        font-size: 11.5px;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 12px;
        margin: 4px 0 8px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      h3 {
        margin: 0;
        font-size: 13.5px;
        font-weight: 650;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.78rem;
      }
      .unavailable {
        border: 1px dashed var(--border);
        border-radius: 8px;
        padding: 8px 12px;
        margin: 8px 0;
        color: var(--text-secondary);
      }
      .tbl-wrap {
        overflow-x: auto;
        max-width: 100%;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }
      th,
      td {
        text-align: left;
        padding: 5px 8px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
        vertical-align: top;
      }
      thead th {
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
        background: var(--rk-surface-sunken, transparent);
        word-break: keep-all;
      }
      .pill {
        display: inline-block;
        border: 1px solid currentColor;
        border-radius: 999px;
        padding: 0 8px;
        font-size: 0.72rem;
        white-space: nowrap;
      }
      .tone-ok {
        color: var(--profit, #1a7f37);
      }
      .tone-warn {
        color: var(--warning, #9a5b00);
      }
      .tone-bad {
        color: var(--loss, #c62828);
      }
      .tone-info {
        color: var(--accent, #2563eb);
      }
      .tone-muted {
        color: var(--text-secondary);
      }
      .form {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: flex-end;
        margin-top: 8px;
      }
      .form > * {
        min-width: 0;
        max-width: 100%;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.78rem;
      }
      input,
      select {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 8px;
        background: transparent;
        color: inherit;
        font: inherit;
        max-width: 100%;
      }
      fieldset {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 8px;
        margin: 0;
        min-width: 0;
      }
      .problem {
        color: var(--loss, #c62828);
        margin: 4px 0 0;
        font-size: 0.78rem;
      }
      .notice {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      a:focus-visible,
      button:focus-visible,
      input:focus-visible,
      select:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
    `,
  ],
  template: `
    @if (canRead) {
      <section class="wa" [attr.aria-labelledby]="titleId" data-testid="pi-what-added">
        <div class="head">
          <h3 [id]="titleId">{{ title() }}</h3>
          <span class="small">
            <a routerLink="/portfolio-intelligence" data-testid="pi-what-added-area"
              >Portfolio Intelligence</a
            >
          </span>
        </div>
        <p class="muted small">
          Replays the account from one frozen starting state with and without the strategy (and the
          “reduce and leave unused” control), then shows what it added, what it displaced and how
          sure that is. Comparisons are queued by the pipeline too — this is optional.
        </p>

        @if (state(); as s) {
          @if (s.status === 'unavailable') {
            <p class="unavailable" role="status" data-testid="pi-what-added-unavailable">
              <strong>Not available yet.</strong> {{ s.message }}
            </p>
          } @else {
            @if (status() || rows().length) {
              <div class="filters">
                <label>
                  Status
                  <select
                    name="status"
                    [ngModel]="status()"
                    (ngModelChange)="setStatus($event ?? '')"
                    data-testid="pi-what-added-status"
                  >
                    @for (f of statusFilters; track f.value) {
                      <option [value]="f.value">{{ f.label }}</option>
                    }
                  </select>
                </label>
                @if (totalsText(); as t) {
                  <span class="small muted" data-testid="pi-what-added-totals">{{ t }}</span>
                }
              </div>
            }
            <app-rs-panel-state
              [state]="panel()"
              [emptyText]="
                status() ? 'No comparison of this with that status.' : 'No comparison of this yet.'
              "
              (retry)="load()"
            />
            @if (rows().length) {
              <div
                class="tbl-wrap"
                tabindex="0"
                role="region"
                aria-label="Table — scrolls sideways when narrow"
              >
                <table data-testid="pi-what-added-list">
                  <caption class="small muted" style="text-align: left">
                    Newest first · times in UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Comparison</th>
                      <th scope="col">Subject</th>
                      <th scope="col">Verdict</th>
                      <th scope="col">Status</th>
                      <th scope="col">Account</th>
                      <th scope="col">Window (UTC)</th>
                      <th scope="col">Queued / finished (UTC)</th>
                      <th scope="col">Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of rows(); track c.id) {
                      <tr [attr.data-testid]="'pi-what-added-row-' + c.id">
                        <td>
                          <a [routerLink]="['/portfolio-intelligence/comparisons', c.id]"
                            >#{{ c.id }}</a
                          >
                          <span class="sub">{{ kindText(c.kind) }}</span>
                        </td>
                        <td [attr.data-testid]="'pi-what-added-subject-link-' + c.id">
                          @for (sid of subjectsOf(c); track sid) {
                            <a [routerLink]="['/strategies', sid]">Strategy #{{ sid }}</a>
                            <br />
                          } @empty {
                            <span class="muted">—</span>
                          }
                        </td>
                        <td>
                          @if (verdictOf(c); as v) {
                            <rk-chip [state]="v" size="sm" />
                          } @else {
                            <span class="muted small">{{
                              isTerminal(c.status) ? 'no decision' : 'pending'
                            }}</span>
                          }
                        </td>
                        <td>
                          <rk-chip [tone]="statusTone(c.status)" [label]="c.status" size="sm" />
                          @if (c.invalidatedAtUtc) {
                            <rk-chip
                              tone="warn"
                              label="Stale"
                              size="sm"
                              [hint]="
                                c.invalidationReason ??
                                'a later policy revision changed a stage this result ran on'
                              "
                            />
                          }
                        </td>
                        <td>
                          @if (c.tradingAccountId) {
                            <a
                              [routerLink]="[
                                '/portfolio-intelligence/accounts',
                                c.tradingAccountId,
                                'timeline',
                              ]"
                              >#{{ c.tradingAccountId }}</a
                            >
                          } @else if (c.portfolioBacktestRunId) {
                            <a [routerLink]="['/portfolio-backtests', c.portfolioBacktestRunId]"
                              >Backtest #{{ c.portfolioBacktestRunId }}</a
                            >
                          } @else {
                            —
                          }
                        </td>
                        <td class="num">{{ day(c.windowFromUtc) }} → {{ day(c.windowToUtc) }}</td>
                        <td class="num">
                          {{ when(c.queuedAtUtc) }}
                          <span class="sub">{{
                            c.completedAtUtc ? 'finished ' + when(c.completedAtUtc) : 'not finished'
                          }}</span>
                        </td>
                        <td class="small">{{ summary(c) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <nav class="pager" aria-label="Comparison pages" data-testid="pi-what-added-pager">
                <span aria-live="polite" data-testid="pi-what-added-count">{{ countText() }}</span>
                @if (pages() > 1) {
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="page() <= 1"
                    (click)="go(page() - 1)"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="page() >= pages()"
                    (click)="go(page() + 1)"
                    data-testid="pi-what-added-next"
                  >
                    Next
                  </button>
                }
              </nav>
            }
          }
        }

        @if (notice(); as n) {
          <p class="notice" role="status" data-testid="pi-what-added-notice">
            {{ n.text }}
            @if (n.id) {
              <a [routerLink]="['/portfolio-intelligence/comparisons', n.id]"
                >Open comparison #{{ n.id }}</a
              >
            }
          </p>
        }

        @if (canQueue && state()?.status !== 'unavailable') {
          @if (!formOpen()) {
            <button
              type="button"
              class="btn btn-sm"
              (click)="openForm()"
              data-testid="pi-what-added-open"
            >
              Run “What did this strategy add?”…
            </button>
          } @else {
            <form
              class="form"
              (submit)="$event.preventDefault(); askConfirm()"
              data-testid="pi-what-added-form"
            >
              @if (ctx().kind !== 'portfolioBacktest') {
                @if (ctx().kind === 'account') {
                  <span class="small">Account #{{ accountId() }}</span>
                } @else {
                  <label>
                    Account to replay
                    @if (accounts().length) {
                      <select
                        [ngModel]="accountId()"
                        (ngModelChange)="accountId.set($event === null ? null : +$event)"
                        name="account"
                        data-testid="pi-what-added-account"
                      >
                        <option [ngValue]="null">Choose…</option>
                        @for (a of accounts(); track a.id) {
                          <option [ngValue]="a.id">#{{ a.id }} {{ a.accountName ?? '' }}</option>
                        }
                      </select>
                    } @else {
                      <input
                        type="number"
                        min="1"
                        inputmode="numeric"
                        name="accountNum"
                        [ngModel]="accountId()"
                        (ngModelChange)="accountId.set($event ? +$event : null)"
                        data-testid="pi-what-added-account"
                      />
                    }
                  </label>
                }
              }
              @if (ctx().kind !== 'strategy') {
                <fieldset data-testid="pi-what-added-subjects">
                  <legend class="small">Strategies to assess</legend>
                  @for (s of candidates(); track s) {
                    <label style="flex-direction: row; align-items: center; gap: 4px">
                      <input
                        type="checkbox"
                        [checked]="subjects().includes(s)"
                        (change)="toggle(s)"
                        [attr.data-testid]="'pi-what-added-subject-' + s"
                      />
                      Strategy #{{ s }}
                    </label>
                  } @empty {
                    <label>
                      Strategy id
                      <input
                        type="number"
                        min="1"
                        name="subjectNum"
                        [ngModel]="subjects()[0] ?? null"
                        (ngModelChange)="subjects.set($event ? [+$event] : [])"
                        data-testid="pi-what-added-subject"
                      />
                    </label>
                  }
                </fieldset>
              }
              <label>
                From (UTC, optional)
                <input
                  type="date"
                  name="from"
                  [ngModel]="from()"
                  (ngModelChange)="from.set($event ?? '')"
                  data-testid="pi-what-added-from"
                />
              </label>
              <label>
                To (UTC, optional)
                <input
                  type="date"
                  name="to"
                  [ngModel]="to()"
                  (ngModelChange)="to.set($event ?? '')"
                  data-testid="pi-what-added-to"
                />
              </label>
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                [disabled]="problems().length > 0 || busy()"
                data-testid="pi-what-added-queue"
              >
                Queue comparison…
              </button>
              <button type="button" class="btn btn-sm" (click)="formOpen.set(false)">Cancel</button>
            </form>
            @for (p of problems(); track p) {
              <p class="problem">{{ p }}</p>
            }
          }
        }
      </section>

      <app-confirm-dialog
        [open]="confirming()"
        title="Queue a “What did this strategy add?” comparison?"
        [message]="confirmMessage()"
        confirmLabel="Queue comparison"
        [loading]="busy()"
        (confirm)="queue()"
        (cancelled)="confirming.set(false)"
      />
    }
  `,
})
export class PiWhatAddedComponent implements OnInit {
  /** Which subject this entry is about. */
  readonly ctx = input.required<WhatAddedContext>();
  readonly title = input('What did this strategy add?');
  /** Subject strategies the host already knows (portfolio backtest members); the account entry reads its members. */
  readonly strategyIds = input<readonly number[]>([]);

  private readonly compare = inject(PiCompareApiService);
  private readonly pi = inject(PiApiService);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly titleId = `pi-what-added-${++nextId}`;
  readonly canRead = this.auth.hasPermission(Permission.PortfolioRead);
  readonly canQueue = this.auth.hasPermission(Permission.PortfolioManage);

  readonly state = signal<PiState<PortfolioListPage<PortfolioComparisonDto>> | null>(null);
  readonly statusFilters = WHAT_ADDED_STATUS_FILTERS;
  /** The status filter sent to the engine ('' = every status; a comma list for "In progress"). */
  readonly status = signal('');
  /** The engine's totals over the whole filtered list (contract §15) — never counted over the page shown. */
  readonly totalsText = computed(() => {
    const s = this.state();
    if (!s || s.status !== 'ready' || !s.data) return null;
    const t = s.data.totals;
    if (!t) return null;
    const open = totalIn(t, 'byStatus', 'Queued', 'Running');
    const stale = totalIn(t, 'flags', 'stale');
    const parts = [
      open === null ? null : `${open} in progress`,
      stale === null ? null : `${stale} stale`,
    ].filter((x): x is string => !!x);
    return parts.length ? `${parts.join(' · ')} ${filteredCaption(t)}` : filteredCaption(t);
  });
  readonly panel = computed(() => {
    const s = this.state();
    return s ? asPanel(s) : LOADING;
  });
  readonly rows = computed(() => {
    const s = this.state();
    if (!s || s.status !== 'ready' || !s.data) return [];
    const all = s.data.data ?? [];
    const c = this.ctx();
    // The list filters by account or strategy; a portfolio backtest entry keeps its own run's comparisons.
    return c.kind === 'portfolioBacktest'
      ? all.filter((x) => x.portfolioBacktestRunId === c.runId)
      : all;
  });

  /** The page of the engine's list shown (10 a page; the total is the engine's, never a silent cap). */
  readonly page = signal(1);
  readonly total = computed(() => {
    const s = this.state();
    return s?.status === 'ready'
      ? (totalOf(s.data?.totals) ?? s.data?.pager?.totalItemCount ?? null)
      : null;
  });
  readonly pages = computed(() => Math.max(1, Math.ceil((this.total() ?? 0) / PAGE_SIZE)));
  readonly countText = computed(() => {
    const n = this.rows().length;
    const t = this.total();
    if (!n) return '';
    const from = (this.page() - 1) * PAGE_SIZE + 1;
    return t === null
      ? `Showing ${n} (the engine sent no total)`
      : `Showing ${from}–${from + n - 1} of ${t} comparisons`;
  });

  readonly formOpen = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly notice = signal<{ text: string; id: number | null } | null>(null);
  readonly accounts = signal<TradingAccountDto[]>([]);
  readonly accountId = signal<number | null>(null);
  readonly candidates = signal<number[]>([]);
  readonly subjects = signal<number[]>([]);
  readonly from = signal('');
  readonly to = signal('');
  private nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly problems = computed(() => whatAddedProblems(this.ctx(), this.input()));
  readonly confirmMessage = computed(() => {
    const i = this.input();
    const who = i.subjectStrategyIds.map((s) => `#${s}`).join(', ');
    const where =
      this.ctx().kind === 'portfolioBacktest'
        ? 'the portfolio backtest'
        : `account #${i.accountId}`;
    return (
      `Replays ${where} with and without strategy ${who} from one frozen starting state. ` +
      'It changes no allocation, binding or order. The look at this history is charged to the trial family ' +
      '(the Research Intelligence freshness ledger records it), so do not repeat it needlessly.'
    );
  });

  ngOnInit(): void {
    if (!this.canRead) return;
    const c = this.ctx();
    if (c.kind === 'account') this.accountId.set(c.accountId);
    if (c.kind === 'strategy') this.subjects.set([c.strategyId]);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe(() => this.load());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  load(): void {
    if (!this.state()) this.state.set(LOADING);
    this.compare
      .list({
        ...listQueryFor(this.ctx()),
        status: this.status() || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) => {
          this.state.set(
            piEnvelope(r, 'The engine refused the comparison list.', (d) => !d?.data?.length),
          );
          this.schedule();
        },
        error: (e) => {
          this.state.set(piFailure(e, 'Could not load comparisons.'));
          this.schedule();
        },
      });
  }

  setStatus(v: string): void {
    this.status.set(v);
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(Math.max(1, Math.min(p, this.pages())));
    this.load();
  }

  openForm(): void {
    this.notice.set(null);
    this.formOpen.set(true);
    const c = this.ctx();
    if (c.kind === 'strategy' && !this.accounts().length) {
      this.api
        .post<ResponseData<PagedData<TradingAccountDto>>>(
          '/trading-account/list',
          { currentPage: 1, itemCountPerPage: 100, filter: {}, sortBy: 'Id', sortDirection: 'asc' },
          { silent: true },
        )
        .subscribe({
          next: (r) => this.accounts.set(r?.status ? (r.data?.data ?? []) : []),
          error: () => this.accounts.set([]),
        });
    }
    if (c.kind === 'portfolioBacktest') {
      this.candidates.set([...new Set(this.strategyIds())].sort((a, b) => a - b));
    }
    if (c.kind === 'account' && !this.candidates().length) {
      this.pi.costModel(c.accountId).subscribe({
        next: (r) =>
          this.candidates.set(
            r?.status && r.data
              ? [
                  ...new Set(
                    r.data.members.map((m) => m.strategyId).filter((s): s is number => !!s),
                  ),
                ].sort((a, b) => a - b)
              : [],
          ),
        error: () => this.candidates.set([]),
      });
    }
  }

  toggle(s: number): void {
    const cur = this.subjects();
    this.subjects.set(cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]);
  }

  askConfirm(): void {
    if (this.problems().length) return;
    this.confirming.set(true);
  }

  queue(): void {
    if (this.busy() || this.problems().length) return;
    this.busy.set(true);
    this.compare.queue(whatAddedRequest(this.ctx(), this.input(), this.nonce)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status) {
          this.formOpen.set(false);
          this.nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
          this.notice.set({ text: r.message || 'Comparison queued.', id: r.data ?? null });
          this.load();
        } else if (r?.responseCode === '-202-approval') {
          this.notice.set({ text: r.message || 'Sent for approval.', id: null });
        } else {
          this.notice.set({ text: r?.message || 'The engine refused the comparison.', id: null });
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          text: writeFailure(e, 'The engine refused the comparison.').message,
          id: null,
        });
      },
    });
  }

  tone(status: string): string {
    return STATUS_TONE[status] ?? 'muted';
  }

  statusTone(status: string): RkTone {
    const t = STATUS_TONE[status];
    return t === 'ok' || t === 'warn' || t === 'bad' || t === 'info' ? t : 'neutral';
  }

  /** The comparison's disposition as a kit verdict chip (Keep reads info — a result, not an error); null = none yet. */
  verdictOf(c: PortfolioComparisonDto): RkState | null {
    const d = decisionOf(c);
    return d ? { ...verdictState(d.disposition), label: d.disposition } : null;
  }

  subjectsOf(c: PortfolioComparisonDto): number[] {
    return subjectIdsOf(c);
  }

  kindText(kind: string): string {
    return kind === 'WhatDidThisAdd' ? 'What did this add?' : 'Explicit alternatives';
  }

  readonly isTerminal = isTerminal;

  summary(c: PortfolioComparisonDto): string {
    const d = decisionOf(c);
    // Roadmap P2: a comparison deferred for want of evidence names the smallest useful next observation.
    if (d?.nextObservation)
      return `${d.summary} — insufficient evidence; next: ${nextObservationText(d.nextObservation)}`;
    return d?.summary ?? c.failureReason ?? (isTerminal(c.status) ? '—' : 'In progress');
  }

  day(iso: string): string {
    return utcDate(iso);
  }

  when(iso: string | null): string {
    return utc(iso);
  }

  private input() {
    return {
      accountId: this.accountId(),
      subjectStrategyIds: this.subjects(),
      fromUtc: dateInputToIso(this.from()),
      toUtc: dateInputToIso(this.to(), true),
    };
  }

  /** Re-probe while unavailable (60 s) or while a comparison is still running (10 s). */
  private schedule(): void {
    this.clearTimer();
    const s = this.state();
    const running = this.rows().some((c) => !isTerminal(c.status));
    const ms = s?.status === 'unavailable' ? REPROBE_MS : running ? RUNNING_POLL_MS : null;
    if (ms === null || (typeof document !== 'undefined' && document.visibilityState === 'hidden'))
      return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
