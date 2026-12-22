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

import { asOfIso, isMonth, versionsByMonth } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReportSummary } from '../../types/discovery.types';

/**
 * Monthly discovery reports (FR-X06): every stored version by month (append-only; `asOf` reads the versions known then),
 * the month to date (built now, not stored), a month's newest version by `yyyy-MM`, and — `smx.admin` — regenerate a
 * finished month's report (a new version only when its content changed; confirmed). A month with ZERO admissions is a
 * valid outcome and is listed as such.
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
    <form class="filters" (ngSubmit)="openMonth()" aria-label="Open a month's report">
      <label>
        Month (yyyy-MM)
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
      <button type="submit" class="btn btn-sm" data-testid="dq-rep-open-month">Open month</button>
      <button type="button" class="btn btn-sm" (click)="load()" data-testid="dq-rep-list-asof">
        List versions as of
      </button>
      @if (canAdmin) {
        <button type="button" class="btn btn-sm" (click)="review()" data-testid="dq-rep-generate">
          Regenerate month…
        </button>
      }
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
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
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No report stored yet: the first is written after the month ends."
    />
    @for (g of groups(); track g.month) {
      <section
        class="panel"
        [attr.aria-labelledby]="'dq-rep-m-' + g.month"
        [attr.data-testid]="'dq-rep-group-' + g.month"
      >
        <h3 [id]="'dq-rep-m-' + g.month">{{ g.month }}</h3>
        <ul class="small">
          @for (v of g.versions; track v.id) {
            <li [attr.data-testid]="'dq-rep-version-' + v.id">
              <a [routerLink]="[v.id]">version {{ v.version }}</a> · {{ utc(v.generatedAtUtc) }} ·
              @if (v.noAdmissions) {
                <span class="pill tone-ok">zero admissions — a valid outcome</span>
              } @else {
                {{ v.admissions }} admission(s)
              }
              · {{ v.investigationsEnded }} ended · {{ v.ruledOut }} ruled out ·
              {{ v.uncertain }} uncertain ·
              {{
                v.furtherSpendingWouldHelp
                  ? 'more spending would help'
                  : 'more spending would not help'
              }}
              <div class="muted">{{ v.summary }}</div>
            </li>
          }
        </ul>
      </section>
    }

    <app-confirm-dialog
      [open]="confirming()"
      [title]="'Regenerate the ' + month.trim() + ' report?'"
      message="Rebuilds a finished month's report from the stored ledgers. A NEW version is written only when the content changed; every earlier version is kept."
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
  month = '';
  asOf = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly confirming = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; id?: number } | null>(null);
  readonly state = signal<PanelState<PagedData<DiscoveryReportSummary>>>(LOADING);
  readonly groups = computed(() => versionsByMonth(this.state().data?.data ?? []));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe((t) => {
        if (!t.kind || t.kind === 'discovery.reportPublished') this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.reports({ asOf: asOfIso(this.asOf), itemCountPerPage: 120 }).subscribe({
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

  review(): void {
    if (this.monthOk()) this.confirming.set(true);
  }

  generate(): void {
    this.busy.set(true);
    this.api.generate(this.month.trim()).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status && r.data)
          this.notice.set({
            tone: 'ok',
            text: `${r.message || 'Report generated.'} ${this.month.trim()} is at version ${r.data.version}.`,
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
