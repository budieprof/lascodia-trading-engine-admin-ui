import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, type ParamMap } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  utcStamp,
} from '@shared/components/research-kit';

import { DqPagerComponent } from '../../components/dq-pager/dq-pager.component';
import {
  DqRegenerateComponent,
  type DqNotice,
} from '../../components/dq-regenerate/dq-regenerate.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { asOfIso, isMonth, monthKey } from '../../model/discovery-logic';
import { asOfInput, monthName, type QueryValue } from '../../model/discovery-view';
import type { DiscoveryTickle } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReportSummary } from '../../types/discovery.types';
import { DqListPage } from '../dq-list-page';

const DQ = '/strategy-intelligence/discovery';

/**
 * Monthly discovery reports (FR-X06). The ENGINE filters (`reports/list?month&latestOnly&asOf`, engine 87d57c2fd): by
 * default each month's newest version known as of `asOf`; "every version" lists them all; a month shows only its own
 * versions. Filters and the page are in the URL (`?month&all&asOf&page`). The month to date (built now, not stored) is a
 * header action; so is regenerating a finished month (`smx.admin`, its OWN month field in a confirmation — never the
 * list's Month filter). ZERO admissions is a valid outcome.
 */
@Component({
  selector: 'app-discovery-reports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    DqPagerComponent,
    DqRegenerateComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    <rk-page-shell
      title="What each month's discovery produced"
      eyebrow="Monthly reports · versions kept, newest month first"
      lede="The engine writes each month's report after the month ends; a regeneration adds a version only when the content changed. Zero admissions is a valid outcome."
      testId="dq-rep"
    >
      <ng-container rkActions>
        <a
          class="btn btn-sm"
          [routerLink]="dq + '/reports/current'"
          data-testid="dq-rep-current-link"
          >Month to date</a
        >
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        <dq-regenerate (done)="notice.set($event)" (reread)="load(true)" />
      </ng-container>
      <div rkNotice>
        @if (notice(); as n) {
          <p
            class="notice"
            [class.notice--ok]="n.tone === 'ok'"
            [class.notice--info]="n.tone === 'info'"
            [class.notice--warn]="n.tone === 'warn'"
            [class.notice--bad]="n.tone === 'bad'"
            role="status"
            data-testid="dq-rep-notice"
          >
            <span>{{ n.text }}</span>
            @if (n.id) {
              <a [routerLink]="[dq + '/reports', n.id]">Open version</a>
            }
          </p>
        }
      </div>

      <rk-section title="Reports" [count]="total()" countNoun="report versions" [flush]="true">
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
          <label class="check">
            <input type="checkbox" name="all" [(ngModel)]="allVersions" data-testid="dq-rep-all" />
            Every version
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
            <span class="problem" role="alert">{{ problem() }}</span>
          }
        </form>
        <p class="scope" role="status" data-testid="dq-rep-scope">{{ scope() }}</p>
        <dq-state
          [state]="state()"
          what="the reports"
          emptyText="No report stored for this filter: the first is written after the month ends."
          [stale]="stale()"
          [readAt]="readAt()"
          (retry)="load(true)"
        />
        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Report versions table">
            <table class="rk-table" data-testid="dq-rep-table">
              <caption class="sr-only"> Report versions, newest month first </caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Version</th>
                  <th scope="col" class="num">Admissions</th>
                  <th scope="col" class="num">Ended</th>
                  <th scope="col" class="num">Ruled out</th>
                  <th scope="col" class="num">Uncertain</th>
                  <th scope="col">More spending</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Mode · policy</th>
                  <th scope="col">Generated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (v of rows(); track v.id) {
                  <tr [attr.data-testid]="'dq-rep-version-' + v.id">
                    <td>
                      <a
                        [routerLink]="[dq + '/reports/month', monthOf(v.periodStartUtc)]"
                        [queryParams]="{ asOf: asOfParam() }"
                        [attr.title]="monthName(monthOf(v.periodStartUtc))"
                        >{{ monthOf(v.periodStartUtc) }}</a
                      >
                    </td>
                    <td>
                      <a
                        [routerLink]="[dq + '/reports', v.id]"
                        [attr.data-testid]="'dq-rep-version-link-' + v.id"
                        >version {{ v.version }}</a
                      >
                    </td>
                    <td class="num">
                      @if (v.noAdmissions) {
                        <rk-chip tone="ok" size="sm" label="Zero admissions — a valid outcome" />
                      } @else {
                        {{ n(v.admissions) }}
                      }
                    </td>
                    <td class="num">{{ n(v.investigationsEnded) }}</td>
                    <td class="num">{{ n(v.ruledOut) }}</td>
                    <td class="num">{{ n(v.uncertain) }}</td>
                    <td>
                      <rk-chip
                        size="sm"
                        [tone]="v.furtherSpendingWouldHelp ? 'warn' : 'neutral'"
                        [label]="v.furtherSpendingWouldHelp ? 'Would help' : 'Would not help'"
                      />
                    </td>
                    <td class="wrap-cell">{{ v.summary }}</td>
                    <td>{{ v.mode }} · v{{ v.policyVersion }}</td>
                    <td class="num">
                      {{ stampShort(v.generatedAtUtc) }}
                      <span class="muted small">by {{ v.generatedBy }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <dq-pager
            [page]="page()"
            [size]="size"
            [total]="total()"
            noun="version"
            label="Report pages"
            [busy]="loading()"
            testId="dq-rep-pager"
            (go)="go($event)"
          />
        }
      </rk-section>
    </rk-page-shell>
  `,
  styles: [
    `
      .scope {
        margin: 0;
        padding: 6px 14px;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
})
export class DiscoveryReportsPageComponent extends DqListPage<DiscoveryReportSummary> {
  private readonly api = inject(DiscoveryApiService);
  protected override readonly keys = ['month', 'all', 'asOf', 'page'] as const;
  protected override readonly what = 'the reports';
  override readonly size = 24;
  readonly dq = DQ;
  readonly monthOf = monthKey;
  readonly monthName = monthName;
  readonly n = (v: number | null | undefined) => num(v, 0);
  month = '';
  allVersions = false;
  readonly notice = signal<DqNotice | null>(null);
  private readonly sent = signal<{
    month: string | null;
    latestOnly: boolean;
    asOf: string | null;
  }>({
    month: null,
    latestOnly: true,
    asOf: null,
  });
  readonly scope = computed(() => {
    const s = this.sent();
    return `${s.month ? `${s.month}: ` : ''}${s.latestOnly ? 'the newest version of each month' : 'every version'}${s.asOf ? ` known as of ${utcStamp(s.asOf)}` : ' known now'}.`;
  });

  protected override wantsTickle(t: DiscoveryTickle): boolean {
    return !t.kind || t.kind === 'discovery.reportPublished';
  }

  protected override fromParams(m: ParamMap): void {
    this.month = m.get('month') ?? '';
    this.allVersions = m.get('all') === 'true';
    this.asOf = asOfInput(m.get('asOf'));
  }

  protected override params(): Record<string, QueryValue> {
    return { month: this.month.trim(), all: this.allVersions, asOf: asOfIso(this.asOf) };
  }

  protected override problemOf(): string | null {
    const m = this.month.trim();
    return m && !isMonth(m) ? 'The month is yyyy-MM.' : null;
  }

  protected override fetch() {
    const m = this.month.trim();
    const sent = {
      month: m && isMonth(m) ? m : null,
      latestOnly: !this.allVersions,
      asOf: asOfIso(this.asOf),
    };
    this.sent.set(sent);
    return this.api.reports({
      month: sent.month,
      latestOnly: sent.latestOnly,
      asOf: sent.asOf,
      currentPage: this.page(),
      itemCountPerPage: this.size,
    });
  }

  /** Opens the newest version of the filter's month as known at the filter's as-of (a read, never a write). */
  openMonth(): void {
    const m = this.month.trim();
    if (!isMonth(m)) {
      this.problem.set('Name the month to open (yyyy-MM).');
      return;
    }
    this.problem.set(null);
    void this.router.navigate([DQ + '/reports/month', m], {
      queryParams: { asOf: asOfIso(this.asOf) },
    });
  }
}
