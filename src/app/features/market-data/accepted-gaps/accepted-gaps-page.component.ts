import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { LscCanDirective } from '@core/auth/can.directive';
import { NotificationService } from '@core/notifications/notification.service';
import { errorText, reportable } from '@features/iam/iam.logic';
import { iamResource } from '@features/iam/shared/iam-resource';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { MdReasonDialogComponent } from '../integrity/components/md-reason-dialog.component';
import { isoToUtcInput, normSymbol, utcText } from '../integrity/md-integrity.logic';
import { AcceptedDataGapsApiService } from './accepted-gaps-api.service';
import {
  GAP_MAX_SPAN_DAYS,
  GAP_REASON_MAX,
  GAP_REASON_MIN,
  TIMEFRAMES,
  emptyGapDraft,
  gapBody,
  gapProblems,
  gapSpan,
  sortGaps,
  type GapDraft,
} from './accepted-gaps.logic';
import type { AcceptedDataGap } from './accepted-gaps.types';

/**
 * Accepted data gaps (engine 2026-12-14, `admin/md/accepted-gaps`, `platform.data.gaps.manage`): verified,
 * unrecoverable broker holes in the platform's candles that backtest and walk-forward candle validation (and the
 * optimizer's data check and the follow-up planner) treat as known closures. A run whose window holds one says so in
 * its report. Add: symbol, one timeframe or all, a UTC range of at most 31 days wholly in the past, and how the hole
 * was verified; remove: why. Both audited; a removed row is kept. The per-timeframe gap limits themselves are engine
 * settings (Engine Config, `Backtest:MaxGapMultiplier:{TF}` / `WalkForward:MaxGapMultiplier:{TF}`).
 */
@Component({
  selector: 'app-accepted-gaps-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    LscCanDirective,
    PageHeaderComponent,
    ConfirmDialogComponent,
    MdReasonDialogComponent,
  ],
  styleUrls: [
    '../../iam/shared/iam-page.scss',
    '../sources/pages/md-sources-page.scss',
    '../integrity/md-integrity.scss',
  ],
  styles: [
    `
      .links-row {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-4);
        font-size: var(--text-sm);
      }
      .links-row a {
        color: var(--accent);
      }
    `,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Accepted data gaps"
        subtitle="Verified broker holes that backtest and walk-forward candle validation treat as known closures."
      >
        <button
          type="button"
          class="btn btn-secondary"
          (click)="gaps.reload()"
          [disabled]="gaps.loading()"
        >
          {{ gaps.loading() ? 'Loading…' : 'Refresh' }}
        </button>
      </app-page-header>

      <section class="card" aria-labelledby="gap-how-title">
        <header class="card-head"><h3 id="gap-how-title">How they are used</h3></header>
        <div class="card-body how-body">
          <p class="how">
            The candle-series guard refuses a run whose history has a hole longer than the
            timeframe's gap limit (weekends, holidays and index exchange holidays excluded). Accept
            a hole here only once you have checked the broker's own history lacks those bars: runs
            queued from then on treat it as a known closure and name it in their report. Nothing is
            backfilled. A gap covers one symbol, one timeframe or all, at most
            {{ maxDays }} days, wholly in the past.
          </p>
          @if (canSeeConfig()) {
            <nav class="links-row" aria-label="Related settings">
              <a routerLink="/engine-config" [queryParams]="{ search: 'MaxGapMultiplier' }"
                >Gap limits per timeframe (Backtest / WalkForward:MaxGapMultiplier:TF)</a
              >
              <a routerLink="/engine-config" [queryParams]="{ search: 'MaxCandlesPerRun' }"
                >Walk-forward candle cap per timeframe (WalkForward:MaxCandlesPerRun:TF)</a
              >
            </nav>
          }
        </div>
      </section>

      <section
        *lscCan="'platform.data.gaps.manage'"
        class="card form-card"
        aria-labelledby="gap-add-title"
        data-testid="gap-form"
      >
        <header class="card-head">
          <h3 id="gap-add-title">Accept a gap</h3>
          <span class="hint">times are UTC</span>
        </header>
        <div class="card-body">
          <div class="form-grid">
            <label class="field">
              <span class="label">Symbol</span>
              <input
                class="input"
                maxlength="32"
                autocomplete="off"
                list="gap-symbols"
                [ngModel]="draft().symbol"
                (ngModelChange)="patch({ symbol: $event })"
                data-testid="gap-symbol"
              />
              <datalist id="gap-symbols">
                @for (s of knownSymbols(); track s) {
                  <option [value]="s"></option>
                }
              </datalist>
            </label>
            <label class="field">
              <span class="label">Timeframe</span>
              <select
                class="input"
                [ngModel]="draft().timeframe"
                (ngModelChange)="patch({ timeframe: $event })"
                data-testid="gap-timeframe"
              >
                <option value="">All timeframes</option>
                @for (tf of timeframes; track tf) {
                  <option [value]="tf">{{ tf }}</option>
                }
              </select>
            </label>
            <label class="field">
              <span class="label">From (UTC)</span>
              <input
                class="input"
                type="datetime-local"
                [attr.max]="nowInput()"
                [ngModel]="draft().from"
                (ngModelChange)="patch({ from: $event })"
                data-testid="gap-from"
              />
            </label>
            <label class="field">
              <span class="label">To (UTC)</span>
              <input
                class="input"
                type="datetime-local"
                [attr.max]="nowInput()"
                [ngModel]="draft().to"
                (ngModelChange)="patch({ to: $event })"
                data-testid="gap-to"
              />
            </label>
          </div>
          <label class="field">
            <span class="label"
              >How the hole was verified ({{ reasonMin }}–{{ reasonMax }} characters, audit
              log)</span
            >
            <textarea
              class="input"
              rows="2"
              [attr.maxlength]="reasonMax"
              [ngModel]="draft().reason"
              (ngModelChange)="patch({ reason: $event })"
              data-testid="gap-reason"
            ></textarea>
          </label>
          @if (touched() && problems().length) {
            <ul class="errors" role="status" data-testid="gap-problems">
              @for (p of problems(); track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
          @if (addError()) {
            <p class="note warn" role="alert" data-testid="gap-add-error">{{ addError() }}</p>
          }
          <div class="actions-row">
            <button type="button" class="btn btn-secondary" (click)="reset()">Clear</button>
            <button
              type="button"
              class="btn btn-primary"
              [disabled]="problems().length > 0 || adding()"
              (click)="confirmAdd.set(true)"
              data-testid="gap-add"
            >
              Accept gap…
            </button>
          </div>
        </div>
      </section>

      <section class="card" aria-labelledby="gap-list-title" data-testid="gap-list">
        <header class="card-head">
          <h3 id="gap-list-title">Accepted gaps</h3>
          <span class="count">{{ liveCount() }} in force</span>
          <span class="spacer"></span>
          <div class="search-box">
            <input
              class="input"
              type="search"
              aria-label="Filter by symbol"
              placeholder="Symbol"
              [ngModel]="query()"
              (ngModelChange)="query.set($event)"
            />
          </div>
          <label class="toggle" [class.on]="showRemoved()">
            <input
              type="checkbox"
              [ngModel]="showRemoved()"
              (ngModelChange)="showRemoved.set($event); gaps.reload()"
              data-testid="gap-show-removed"
            />
            Show removed
          </label>
        </header>
        @if (gaps.error()) {
          <p class="pad" role="alert">
            <span class="chip bad">Could not load</span> {{ gaps.error() }}
          </p>
        }
        @if (!gaps.loaded() && gaps.loading()) {
          <p class="pad muted">Loading…</p>
        } @else if (rows().length === 0 && !gaps.error()) {
          <div class="empty" data-testid="gap-empty">
            <strong>{{ query() ? 'No gap matches.' : 'No data gap is accepted.' }}</strong>
            Nothing is pre-populated: every gap here was verified and added by a person.
          </div>
        } @else if (rows().length) {
          <div class="table-wrap">
            <table class="grid" data-testid="gap-rows">
              <caption class="sr-only">
                Accepted data gaps
              </caption>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Timeframe</th>
                  <th scope="col">Span (UTC)</th>
                  <th scope="col" class="num">Length</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Accepted</th>
                  <th scope="col">State</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (g of rows(); track g.id) {
                  <tr [class.is-off]="g.removed" [attr.data-id]="g.id">
                    <td>
                      <span class="ident">{{ g.symbol }}</span>
                    </td>
                    <td>
                      <span class="tag">{{ g.timeframe ?? 'all' }}</span>
                    </td>
                    <td class="small nowrap">
                      {{ utc(g.fromUtc, false) }}
                      <span class="sub">→ {{ utc(g.toUtc, false) }}</span>
                    </td>
                    <td class="num">{{ span(g) }}</td>
                    <td class="small">{{ g.reason }}</td>
                    <td class="small">
                      {{ g.acceptedBy }}
                      <span class="sub">{{ utc(g.acceptedAtUtc, false) }}</span>
                    </td>
                    <td class="small">
                      @if (g.removed) {
                        <span class="chip">removed</span>
                        <span class="sub"
                          >{{ g.removedBy }} · {{ utc(g.removedAtUtc, false) }}:
                          {{ g.removalReason }}</span
                        >
                      } @else {
                        <span class="dot ok">in force</span>
                      }
                    </td>
                    <td class="actions">
                      @if (!g.removed) {
                        <button
                          *lscCan="'platform.data.gaps.manage'"
                          type="button"
                          class="btn btn-sm btn-ghost"
                          (click)="startRemove(g)"
                          [attr.aria-label]="'Remove the accepted gap ' + g.id + ' of ' + g.symbol"
                        >
                          Remove
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>

    <app-confirm-dialog
      [open]="confirmAdd()"
      title="Accept this data gap?"
      [message]="confirmText()"
      confirmLabel="Accept gap"
      [loading]="adding()"
      (confirm)="add()"
      (cancelled)="confirmAdd.set(false)"
    />

    <app-md-reason-dialog
      [open]="!!removing()"
      [title]="'Remove accepted gap #' + (removing()?.id ?? '')"
      message="Runs queued from now count the span against the gap limit again. The row is kept, marked removed."
      confirmLabel="Remove"
      tone="danger"
      reasonLabel="Why the acceptance is withdrawn"
      [min]="reasonMin"
      [max]="reasonMax"
      [busy]="busy()"
      [error]="removeError()"
      (confirmed)="remove($event)"
      (cancelled)="closeRemove()"
    />
  `,
})
export class AcceptedDataGapsPageComponent {
  private readonly api = inject(AcceptedDataGapsApiService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);

  protected readonly timeframes = TIMEFRAMES;
  protected readonly maxDays = GAP_MAX_SPAN_DAYS;
  protected readonly reasonMin = GAP_REASON_MIN;
  protected readonly reasonMax = GAP_REASON_MAX;
  protected readonly utc = utcText;
  protected readonly span = gapSpan;

  readonly showRemoved = signal(false);
  readonly query = signal('');
  readonly gaps = iamResource<AcceptedDataGap[]>(
    () => this.api.list(null, this.showRemoved()),
    [],
    'Could not load the accepted data gaps.',
  );
  readonly rows = computed(() => {
    const q = normSymbol(this.query());
    return sortGaps(this.gaps.value()).filter((g) => !q || g.symbol.includes(q));
  });
  readonly liveCount = computed(() => this.gaps.value().filter((g) => !g.removed).length);
  readonly knownSymbols = computed(() =>
    [...new Set(this.gaps.value().map((g) => g.symbol))].sort(),
  );
  readonly canSeeConfig = computed(() => this.auth.canSeePath('/engine-config'));
  /** The latest a gap may end (now, as a UTC input value) — refreshed with every edit. */
  readonly nowInput = signal(isoToUtcInput(Date.now()));

  readonly draft = signal<GapDraft>(emptyGapDraft());
  readonly touched = signal(false);
  readonly problems = computed(() => {
    this.nowInput();
    return gapProblems(this.draft(), this.gaps.value());
  });
  readonly confirmAdd = signal(false);
  readonly adding = signal(false);
  readonly addError = signal<string | null>(null);
  readonly confirmText = computed(() => {
    const b = gapBody(this.draft());
    if (!b) return '';
    return `${b.symbol} ${b.timeframe ?? 'all timeframes'}, ${utcText(b.fromUtc, false)} → ${utcText(b.toUtc, false)}: backtests and walk-forwards queued from now treat it as a known closure.`;
  });

  readonly removing = signal<AcceptedDataGap | null>(null);
  readonly busy = signal(false);
  readonly removeError = signal<string | null>(null);

  constructor() {
    this.gaps.reload();
  }

  patch(p: Partial<GapDraft>): void {
    this.touched.set(true);
    this.addError.set(null);
    this.nowInput.set(isoToUtcInput(Date.now()));
    this.draft.update((d) => ({ ...d, ...p }));
  }

  reset(): void {
    this.draft.set(emptyGapDraft());
    this.touched.set(false);
    this.addError.set(null);
  }

  add(): void {
    const body = gapBody(this.draft());
    if (!body || this.adding() || gapProblems(this.draft(), this.gaps.value()).length) {
      this.confirmAdd.set(false);
      return;
    }
    this.adding.set(true);
    this.addError.set(null);
    this.api.add(body).subscribe({
      next: (id) => {
        this.adding.set(false);
        this.confirmAdd.set(false);
        this.notify.success(
          `Accepted as gap #${id}: runs queued from now treat it as a known closure.`,
        );
        this.reset();
        this.gaps.reload();
      },
      error: (e) => {
        this.adding.set(false);
        this.confirmAdd.set(false);
        if (reportable(e)) this.addError.set(errorText(e, 'The engine refused the gap.'));
      },
    });
  }

  startRemove(g: AcceptedDataGap): void {
    this.removeError.set(null);
    this.removing.set(g);
  }

  closeRemove(): void {
    if (this.busy()) return;
    this.removing.set(null);
  }

  remove(reason: string): void {
    const g = this.removing();
    if (!g || this.busy()) return;
    this.busy.set(true);
    this.removeError.set(null);
    this.api.remove(g.id, reason).subscribe({
      next: () => {
        this.busy.set(false);
        this.removing.set(null);
        this.notify.success(`Gap #${g.id} removed: runs queued from now count the span again.`);
        this.gaps.reload();
      },
      error: (e) => {
        this.busy.set(false);
        if (reportable(e)) this.removeError.set(errorText(e, 'The engine refused the removal.'));
      },
    });
  }
}
