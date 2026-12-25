import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  money,
  num,
  progressState,
  utcStamp,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import {
  MARKET_AREA,
  comparisonSubject,
  emptyWords,
  isActive,
  strategyLabel,
  verdictShort,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { VisiblePoll } from '../../services/market-poll';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import { REGIME_COMPARISON_STATUSES, type RegimeComparison } from '../../types/market.types';

/**
 * Aware vs blind comparisons (`GET regime-comparisons/list?asOf`): which regime-aware policies were tested against the
 * same policy blind to the label, and what each concluded — as it stood at `asOf` when one is chosen (gap G2). Money is
 * in each row's `currency` (the frozen start's, sent once it completed); strategy names and the portfolio backtest run
 * are the engine's fields (G6, G7). There is NO difference column: the engine's `difference` is only in the detail's
 * result. `smxMarketActivity` re-reads the page; while a row is Queued or Running it also polls every 10 s.
 */
@Component({
  selector: 'app-mi-comparisons',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiOffNoticeComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <div class="stack" data-testid="mi-comparisons">
      <mi-off-notice subject="comparisons" />
      <rk-section
        title="Aware vs blind comparisons"
        [count]="total()"
        countNoun="comparisons"
        hint="A frozen regime-aware policy against the same policy blind to the label, from one frozen start. SMX proposes and never applies."
      >
        <div rkToolbar class="toolbar">
          <span class="clock" data-testid="mi-cmp-poll">{{ pollText() }}</span>
          <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
          @if (canManage) {
            @if (store?.status() && !store!.orgEnabled()) {
              <button
                type="button"
                class="btn btn-sm btn-primary"
                disabled
                data-testid="mi-cmp-queue-off"
                title="Switched off by an operator: Smx:MarketIntelligence:Enabled"
              >
                Queue a comparison
              </button>
              <span class="small muted">Switched off by an operator</span>
            } @else {
              <a
                class="btn btn-sm btn-primary"
                [routerLink]="[area, 'comparisons', 'new']"
                data-testid="mi-cmp-queue"
                >Queue a comparison</a
              >
            }
          }
        </div>
        <form
          class="toolbar"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter the comparisons"
        >
          <label class="f"
            >Account id<input
              class="input input-sm"
              name="acct"
              inputmode="numeric"
              [(ngModel)]="f.tradingAccountId"
              data-testid="mi-cmp-account"
          /></label>
          <label class="f"
            >Strategy id<input
              class="input input-sm"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="f.strategyId"
              data-testid="mi-cmp-strategy"
          /></label>
          <label class="f"
            >Portfolio backtest run<input
              class="input input-sm"
              name="run"
              inputmode="numeric"
              [(ngModel)]="f.portfolioBacktestRunId"
              data-testid="mi-cmp-run"
          /></label>
          <label class="f"
            >Status
            <select
              class="input input-sm"
              name="st"
              [(ngModel)]="f.status"
              data-testid="mi-cmp-status"
            >
              <option value="">any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="mi-cmp-apply"
            >Apply</button
          >
          @if (problem()) {
            <span class="err" role="alert">{{ problem() }}</span>
          }
        </form>
        <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
      </rk-section>

      @if (state().status === 'loading' && !state().data) {
        <rk-skeleton shape="table" [count]="6" label="Loading the comparisons…" />
      } @else if (state().data?.data?.length) {
        <rk-section title="Comparisons" [count]="total()" countNoun="comparisons" [flush]="true">
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Comparisons table — scrolls sideways"
          >
            <table class="rk-table" data-testid="mi-cmp-table">
              <caption class="sr-only">Comparisons, newest requested first</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Window (UTC)</th>
                  <th scope="col">Status</th>
                  <th scope="col">Verdict</th>
                  <th scope="col" class="num">Aware net</th>
                  <th scope="col" class="num">Blind net</th>
                  <th scope="col" class="num">Switching cost</th>
                  <th scope="col">Currency</th>
                  <th scope="col" class="num">Switches</th>
                  <th scope="col" class="num">Episodes</th>
                  <th scope="col">Requested by</th>
                  <th scope="col">Requested (UTC)</th>
                  <th scope="col">Completed (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.id) {
                  <tr [attr.data-testid]="'mi-cmp-row-' + c.id">
                    <td
                      ><a
                        [routerLink]="[area, 'comparisons', c.id]"
                        [attr.data-testid]="'mi-cmp-link-' + c.id"
                        >#{{ c.id }}</a
                      ></td
                    >
                    <td class="wrap">
                      @if (subject(c).route; as rt) {
                        <a [routerLink]="rt">{{ subject(c).label }}</a>
                      } @else {
                        {{ subject(c).label }}
                      }
                      @if (c.strategyId) {
                        ·
                        <a
                          [routerLink]="['/strategies', c.strategyId]"
                          [attr.data-testid]="'mi-cmp-strategy-' + c.id"
                          >{{ sname(c) }}</a
                        >
                      }
                    </td>
                    <td>{{ day(c.windowFromUtc) }} – {{ day(c.windowToUtc) }}</td>
                    <td [attr.data-testid]="'mi-cmp-status-' + c.id">
                      <rk-chip [state]="status(c.status)" size="sm" />
                      @if (c.error) {
                        <span class="small muted" [attr.title]="c.error"> {{ trim(c.error) }}</span>
                      }
                    </td>
                    <td><rk-chip [state]="verdict(c.verdict)" size="sm" /></td>
                    <td class="num">{{ m(c.awareNet, c.currency) }}</td>
                    <td class="num">{{ m(c.blindNet, c.currency) }}</td>
                    <td class="num">{{ m(c.switchingCost, c.currency) }}</td>
                    <td [attr.data-testid]="'mi-cmp-currency-' + c.id">{{
                      c.currency ?? (c.status === 'Completed' ? 'not sent' : 'when it completes')
                    }}</td>
                    <td class="num">{{ n(c.switches) }}</td>
                    <td class="num">{{ n(c.episodes) }}</td>
                    <td class="mono">{{ c.requestedBy }}</td>
                    <td>{{ stamp(c.requestedAtUtc).replace(' UTC', '') }}</td>
                    <td>{{
                      c.completedAtUtc ? stamp(c.completedAtUtc).replace(' UTC', '') : '—'
                    }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="scroll-cue" style="padding: 0 14px">
            No difference column: the engine states it only on the comparison's page.
          </p>
          <div class="pager" style="padding: 8px 14px 10px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
              >Previous</button
            >
            <span>Page {{ page() }} of {{ pages() }} · {{ n(total()) }} comparisons</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
              >Next</button
            >
          </div>
        </rk-section>
        @if (stale()) {
          <rk-state
            status="error"
            [message]="'Could not refresh: ' + stale()"
            [compact]="true"
            (retry)="load()"
          />
        }
      } @else if (state().status === 'empty') {
        <rk-state
          status="empty"
          [title]="emptyText().title"
          [message]="emptyText().message"
          data-testid="mi-cmp-empty"
        />
      } @else if (state().status !== 'loading') {
        <rk-state
          [panel]="state()"
          permission="smx.read"
          why="reading comparisons needs it"
          (retry)="load()"
        />
      }
    </div>
  `,
})
export class MiComparisonsPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly store = inject(MarketStatusStore, { optional: true });
  private readonly poll = new VisiblePoll(() => this.load(true), inject(DestroyRef));

  readonly area = MARKET_AREA;
  readonly statuses = REGIME_COMPARISON_STATUSES;
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly stamp = utcStamp;
  readonly subject = comparisonSubject;
  readonly status = progressState;
  readonly verdict = verdictShort;
  readonly size = 20;
  m = (v: number | null, currency: string | null | undefined) => money(v, currency ?? null);
  sname = (c: RegimeComparison) =>
    strategyLabel(c.strategyId, c.strategyName, c.strategyNameState) ?? '';
  n = (v: number | null) => num(v);
  day = (iso: string) => utcStamp(iso, false);
  trim = (s: string) => (s.length > 60 ? `${s.slice(0, 60)}…` : s);

  f = { tradingAccountId: '', strategyId: '', portfolioBacktestRunId: '', status: '' };
  readonly asOf = signal<string | null>(null);
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<RegimeComparison>>>(LOADING);
  readonly polling = signal(false);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  readonly pollText = computed(() =>
    this.asOf()
      ? `As they stood at ${utcStamp(this.asOf())}`
      : this.polling()
        ? 'Refreshing every 10 s while a comparison is queued or running'
        : 'Live: re-read on every market change',
  );

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('comparisons')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.asOf()) this.load(true);
      });
  }
  readonly emptyText = computed(() =>
    emptyWords(
      this.store?.off() ?? null,
      'No comparisons yet. Queue one to test a regime gate against the same policy blind to the label.',
    ),
  );

  ngOnInit(): void {
    this.store?.ensure();
    const q = this.route?.snapshot.queryParamMap;
    const st = q?.get('status') ?? '';
    this.f = {
      tradingAccountId: q?.get('tradingAccountId') ?? '',
      strategyId: q?.get('strategyId') ?? '',
      portfolioBacktestRunId: q?.get('portfolioBacktestRunId') ?? '',
      status: (REGIME_COMPARISON_STATUSES as readonly string[]).includes(st) ? st : '',
    };
    this.asOf.set(asOfIso(q?.get('asOf')) ?? null);
    this.load();
  }

  apply(): void {
    this.page.set(1);
    if (this.load()) this.writeUrl();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    this.page.set(1);
    this.writeUrl();
    this.load();
  }

  private writeUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      replaceUrl: true,
      queryParams: {
        tradingAccountId: this.f.tradingAccountId.trim() || null,
        strategyId: this.f.strategyId.trim() || null,
        portfolioBacktestRunId: this.f.portfolioBacktestRunId.trim() || null,
        status: this.f.status || null,
        asOf: this.asOf(),
      },
    });
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): boolean {
    const acct = this.f.tradingAccountId.trim();
    const sid = this.f.strategyId.trim();
    const run = this.f.portfolioBacktestRunId.trim();
    if (
      (acct && positiveId(acct) === null) ||
      (sid && positiveId(sid) === null) ||
      (run && positiveId(run) === null)
    ) {
      this.problem.set('Account, strategy and run ids are positive whole numbers.');
      return false;
    }
    this.problem.set(null);
    if (!quiet) this.state.set(LOADING);
    this.api
      .comparisons({
        tradingAccountId: acct ? positiveId(acct) : null,
        strategyId: sid ? positiveId(sid) : null,
        portfolioBacktestRunId: run ? positiveId(run) : null,
        status: this.f.status || null,
        asOf: this.asOf(),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(
            r,
            'The engine refused the comparisons.',
            (d) => !d?.data?.length,
          );
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) {
            this.stale.set(s.message ?? 'the engine refused');
          } else {
            this.stale.set(null);
            this.state.set(s);
          }
          // As of a past instant nothing moves: no polling.
          const active = !this.asOf() && (s.data?.data ?? []).some((c) => isActive(c.status));
          this.poll.set(active);
          this.polling.set(active);
        },
        error: (e) => {
          const s = failureState<PagedData<RegimeComparison>>(e, 'Could not load the comparisons.');
          if (quiet && this.state().data) this.stale.set(s.message);
          else this.state.set(s);
        },
      });
    return true;
  }
}
