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
import { Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { asOfIso, isMonth, monthKey } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReportSummary } from '../../types/discovery.types';

const PAGE = 24;

/**
 * Monthly discovery reports (FR-X06). The ENGINE filters (`reports/list?month&latestOnly&asOf`, engine 87d57c2fd): by
 * default each month's newest version known as of `asOf`; "every version" lists them all; a month shows only its own
 * versions. Also the month to date (built now, not stored), a month's newest version, and — `smx.admin` — regenerating a
 * finished month (a new version only when its content changed; confirmed). ZERO admissions is a valid outcome.
 */
@Component({
  selector: 'app-discovery-reports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Monthly reports</h2>
      <span class="row">
        <a class="btn btn-sm" routerLink="current" data-testid="dq-rep-current-link"
          >Month to date</a
        >
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </span>
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter reports">
      <label>
        Month (yyyy-MM, optional)
        <input
          class="input"
          name="month"
          [(ngModel)]="month"
          placeholder="2026-11"
          data-testid="dq-rep-month"
        />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="dq-rep-asof"
        />
      </label>
      <label>
        <input type="checkbox" name="all" [(ngModel)]="allVersions" data-testid="dq-rep-all" />
        every version
      </label>
      <button type="submit" class="btn btn-sm" data-testid="dq-rep-apply">Apply</button>
      <button
        type="button"
        class="btn btn-sm"
        (click)="openMonth()"
        data-testid="dq-rep-open-month"
      >
        Open month's report
      </button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    @if (canAdmin) {
      <!-- Its OWN month: the filter above only narrows the list; this one names the month rewritten -->
      <form
        class="filters"
        (ngSubmit)="review()"
        aria-label="Regenerate a month's report"
        data-testid="dq-rep-regen"
      >
        <label>
          Month to regenerate (yyyy-MM)
          <input
            class="input"
            name="regenMonth"
            [(ngModel)]="regenMonth"
            placeholder="2026-11"
            data-testid="dq-rep-regen-month"
          />
        </label>
        <button type="submit" class="btn btn-sm" data-testid="dq-rep-generate">
          Regenerate month…
        </button>
        @if (regenProblem()) {
          <span class="small bad" role="alert" data-testid="dq-rep-regen-problem">{{
            regenProblem()
          }}</span>
        }
      </form>
    }
    @if (notice(); as n) {
      <div
        class="notice"
        [class]="'notice notice--' + n.tone"
        role="status"
        data-testid="dq-rep-notice"
      >
        <span>{{ n.text }}</span>
        @if (n.id) {
          <a [routerLink]="[n.id]">Open version</a>
        }
      </div>
    }
    <p class="small muted" role="status" data-testid="dq-rep-scope">{{ scope() }}</p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No report stored for this filter: the first is written after the month ends."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Report versions">
        <table class="tbl" data-testid="dq-rep-table">
          <caption class="sr-only">
            Report versions, newest month first
          </caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Version</th>
              <th scope="col">Admissions</th>
              <th scope="col">Ended · ruled out · uncertain</th>
              <th scope="col">More spending?</th>
              <th scope="col">Generated (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (v of rows(); track v.id) {
              <tr [attr.data-testid]="'dq-rep-version-' + v.id">
                <td>{{ monthOf(v.periodStartUtc) }}</td>
                <td>
                  <a [routerLink]="[v.id]">version {{ v.version }}</a>
                </td>
                <td>
                  @if (v.noAdmissions) {
                    <span class="pill tone-ok">zero admissions — a valid outcome</span>
                  } @else {
                    {{ v.admissions }}
                  }
                </td>
                <td>{{ v.investigationsEnded }} · {{ v.ruledOut }} · {{ v.uncertain }}</td>
                <td>{{ v.furtherSpendingWouldHelp ? 'would help' : 'would not help' }}</td>
                <td>{{ utc(v.generatedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} version(s)</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() * size >= total()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }

    <app-confirm-dialog
      [open]="confirming()"
      [title]="'Regenerate the report for ' + monthName(pendingMonth()) + '?'"
      [message]="
        'Rebuilds the ' +
        monthName(pendingMonth()) +
        ' report from the stored ledgers. A NEW version is written only when the content changed; every earlier version is kept.'
      "
      confirmLabel="Regenerate"
      [loading]="busy()"
      (confirm)="generate()"
      (cancelled)="confirming.set(false)"
    />
  `,
})
export class DiscoveryReportsPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly utc = utc;
  readonly monthOf = monthKey;
  readonly size = PAGE;
  month = '';
  /** The month to regenerate — its own field, never the list filter. */
  regenMonth = '';
  /** The month the open confirmation names (frozen when it opened: that is the month sent). */
  readonly pendingMonth = signal('');
  readonly regenProblem = signal<string | null>(null);
  asOf = '';
  allVersions = false;
  private sent = { month: null as string | null, latestOnly: true };
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly confirming = signal(false);
  readonly scope = signal('Each month’s newest version.');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; id?: number } | null>(null);
  readonly state = signal<PanelState<PagedData<DiscoveryReportSummary>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe((t) => {
        if (!t.kind || t.kind === 'discovery.reportPublished') this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    const m = this.month.trim();
    if (m && !isMonth(m)) {
      this.problem.set('The month is yyyy-MM.');
      return;
    }
    this.problem.set(null);
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const m = this.month.trim();
    this.sent = { month: m && isMonth(m) ? m : null, latestOnly: !this.allVersions };
    const at = asOfIso(this.asOf);
    this.scope.set(
      `${this.sent.month ? `${this.sent.month}: ` : ''}${this.sent.latestOnly ? 'the newest version of each month' : 'every version'}${at ? ` known as of ${utc(at)}` : ''}.`,
    );
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .reports({
        month: this.sent.month,
        latestOnly: this.sent.latestOnly,
        asOf: at,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the reports.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the reports.'));
        },
      });
  }

  private monthOk(): boolean {
    if (!isMonth(this.month.trim())) {
      this.problem.set('The month is yyyy-MM.');
      return false;
    }
    this.problem.set(null);
    return true;
  }

  openMonth(): void {
    if (!this.monthOk()) return;
    void this.router.navigate(
      ['/strategy-intelligence/discovery/reports/month', this.month.trim()],
      {
        queryParams: { asOf: asOfIso(this.asOf) },
      },
    );
  }

  /** "2026-11" → "November 2026 (2026-11)": the confirmation names the month in words and as sent. */
  monthName(m: string): string {
    if (!isMonth(m)) return m;
    const [y, mo] = m.split('-').map(Number);
    const name = new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return `${name} (${m})`;
  }

  review(): void {
    const m = this.regenMonth.trim();
    if (!isMonth(m)) {
      this.regenProblem.set('The month to regenerate is yyyy-MM.');
      return;
    }
    this.regenProblem.set(null);
    this.pendingMonth.set(m);
    this.confirming.set(true);
  }

  generate(): void {
    const month = this.pendingMonth();
    if (!isMonth(month) || this.busy()) return;
    this.busy.set(true);
    this.api.generate(month).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status && r.data)
          this.notice.set({
            tone: 'ok',
            text: `${r.message || 'Report generated.'} ${month} is at version ${r.data.version}.`,
            id: r.data.id,
          });
        else
          this.notice.set({
            tone: 'bad',
            text: r?.message || 'The engine refused to generate the report.',
          });
        this.load(true);
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused to generate the report.').message,
        });
      },
    });
  }
}
