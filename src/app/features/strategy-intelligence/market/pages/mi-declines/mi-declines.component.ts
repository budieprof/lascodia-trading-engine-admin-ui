import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkKpi,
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
  declineState,
  emptyWords,
  pct,
  ppDelta,
  rText,
  shortVersion,
  strategyLabel,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import {
  REGIME_DECLINE_DIAGNOSES,
  type RegimeDeclineFlag,
  type RegimeDeclineTotals,
} from '../../types/market.types';

/**
 * Decline attribution (`GET decline-flags/list?asOf`): which strategy declines were the detector's fault rather than the
 * strategy's, and which coincided with a classifier version change. The engine takes ONE diagnosis and no date window;
 * `asOf` reads only the flags known then (gap G2). The KPI strip is the engine's per-diagnosis totals
 * (`decline-flags/totals`, over the same strategy / version-change / as-of filters), never a count of the page shown.
 * Strategy names are the engine's (gap G6). A decline flag is evidence, never an error: no red.
 */
@Component({
  selector: 'app-mi-declines',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiOffNoticeComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <div class="stack" data-testid="mi-declines">
      <mi-off-notice subject="decline flags" />
      <rk-section
        title="Decline attribution"
        [count]="total()"
        countNoun="decline flags"
        hint="Each strategy's last 30 days against its previous 90, told apart: a wrong detector, a failing strategy, or both."
      >
        <div rkToolbar class="toolbar">
          <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
        </div>
        <form
          class="toolbar"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter the decline flags"
        >
          <label class="f"
            >Strategy id<input
              class="input input-sm"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="f.strategyId"
              data-testid="mi-dec-strategy"
          /></label>
          <label class="f"
            >Diagnosis
            <select
              class="input input-sm"
              name="dg"
              [(ngModel)]="f.diagnosis"
              data-testid="mi-dec-diagnosis"
            >
              <option value="">any</option>
              @for (d of diagnoses; track d) {
                <option [value]="d">{{ dlabel(d) }}</option>
              }
            </select>
          </label>
          <label class="f check"
            ><input
              type="checkbox"
              name="vc"
              [(ngModel)]="f.versionChangeOnly"
              data-testid="mi-dec-version"
            />
            Coincides with a version change</label
          >
          <button type="submit" class="btn btn-sm btn-primary" data-testid="mi-dec-apply"
            >Apply</button
          >
          @if (problem()) {
            <span class="err" role="alert">{{ problem() }}</span>
          }
        </form>
        <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
      </rk-section>

      @if (state().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="5" />
        <rk-skeleton shape="table" [count]="6" />
      } @else if (state().status === 'ready') {
        @if (kpis(); as k) {
          <rk-kpi-strip
            [kpis]="k"
            [asOf]="asOf() ?? undefined"
            [source]="totalsSource()"
            label="Diagnoses"
            testId="mi-dec-kpis"
          />
        } @else if (totalsProblem()) {
          <rk-state
            status="error"
            [message]="'Totals: ' + totalsProblem()"
            [compact]="true"
            (retry)="loadTotals()"
          />
        }
        <rk-section title="Decline flags" [count]="total()" countNoun="flags" [flush]="true">
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Decline flags table — scrolls sideways"
          >
            <table class="rk-table" data-testid="mi-dec-table">
              <caption class="sr-only">Decline flags, newest decline first</caption>
              <thead>
                <tr>
                  <th scope="col">Flag</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Decline window (UTC)</th>
                  <th scope="col">Baseline from (UTC)</th>
                  <th scope="col">Diagnosis</th>
                  <th scope="col" class="num" [attr.title]="rUnit">Mean R baseline → decline</th>
                  <th scope="col" class="num">Error rate baseline → decline</th>
                  <th scope="col">Version change</th>
                  <th scope="col">Known at (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (d of rows(); track d.id) {
                  <tr [attr.data-testid]="'mi-dec-row-' + d.id">
                    <td
                      ><a
                        [routerLink]="[area, 'declines', d.id]"
                        [attr.data-testid]="'mi-dec-link-' + d.id"
                        >#{{ d.id }}</a
                      ></td
                    >
                    <td class="wrap" [attr.data-testid]="'mi-dec-strategy-' + d.id">
                      <a [routerLink]="['/strategies', d.strategyId]">{{ sname(d) }}</a>
                      @if (d.strategySymbol) {
                        <span class="muted small"> {{ d.strategySymbol }}</span>
                      }
                    </td>
                    <td>{{ day(d.declineFromUtc) }} – {{ day(d.declineToUtc) }}</td>
                    <td>{{ day(d.baselineFromUtc) }}</td>
                    <td [attr.data-testid]="'mi-dec-diag-' + d.id"
                      ><rk-chip [state]="diag(d.diagnosis)" size="sm"
                    /></td>
                    <td class="num">
                      {{ r(d.baselineMeanR) }} → {{ r(d.declineMeanR) }}
                      <span class="muted small">({{ deltaR(d) }})</span>
                    </td>
                    <td class="num">
                      {{ pct(d.baselineErrorRate) }} → {{ pct(d.declineErrorRate) }}
                      <span class="muted small"
                        >({{ pp(d.baselineErrorRate, d.declineErrorRate) }})</span
                      >
                    </td>
                    <td>
                      @if (d.coincidesWithVersionChange) {
                        <span class="chips">
                          <rk-chip tone="warn" size="sm" label="version change" />
                          <span class="mono small"
                            >{{ short(d.versionBefore) }} → {{ short(d.versionAfter) }}</span
                          >
                          <span class="small muted">{{ day(d.versionChangedAtUtc) }}</span>
                        </span>
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>{{ stamp(d.knownAtUtc).replace(' UTC', '') }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager" style="padding: 8px 14px 10px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
              >Previous</button
            >
            <span>Page {{ page() }} of {{ pages() }} · {{ num(total()) }} flags</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
              >Next</button
            >
          </div>
        </rk-section>
      } @else if (state().status === 'empty') {
        <rk-state
          status="empty"
          [title]="emptyText().title"
          [message]="emptyText().message"
          data-testid="mi-dec-empty"
        />
      } @else {
        <rk-state
          [panel]="state()"
          permission="smx.read"
          why="reading decline flags needs it"
          (retry)="load()"
        />
      }
    </div>
  `,
})
export class MiDeclinesPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly diagnoses = REGIME_DECLINE_DIAGNOSES;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly pct = pct;
  readonly pp = ppDelta;
  readonly r = rText;
  readonly short = shortVersion;
  readonly diag = declineState;
  readonly size = 20;
  readonly rUnit = 'R = gross price move in multiples of the initial stop distance (no costs)';
  dlabel(d: string): string {
    return declineState(d).label;
  }
  day(iso: string | null | undefined): string {
    return utcStamp(iso, false);
  }
  sname(d: RegimeDeclineFlag): string {
    return strategyLabel(d.strategyId, d.strategyName, d.strategyNameState) ?? 'no strategy';
  }
  deltaR(d: RegimeDeclineFlag): string {
    return d.baselineMeanR == null || d.declineMeanR == null
      ? '—'
      : rText(d.declineMeanR - d.baselineMeanR);
  }

  f = { strategyId: '', diagnosis: '', versionChangeOnly: false };
  readonly asOf = signal<string | null>(null);
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<RegimeDeclineFlag>>>(LOADING);
  readonly totals = signal<RegimeDeclineTotals | null>(null);
  readonly totalsProblem = signal<string | null>(null);
  /** The applied filters the totals were read with (set by `loadTotals`). */
  readonly totalsSource = signal('engine totals per diagnosis');
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  readonly emptyText = computed(() =>
    emptyWords(
      this.store?.off() ?? null,
      'No decline flags. The analysis pass compares each strategy’s last 30 days with its previous 90 days and writes a flag only on a material decline or a version change.',
    ),
  );

  /** The engine's totals (gap: no more counting over the page shown); null until they are read. */
  readonly kpis = computed<RkKpi[] | null>(() => {
    const t = this.totals();
    if (!t) return null;
    const n = (d: keyof RegimeDeclineTotals['byDiagnosis']) => t.byDiagnosis[d] ?? 0;
    const of = `of ${num(t.total)} flags`;
    return [
      {
        label: 'The detector',
        value: n('DetectorError'),
        caption: of,
        tone: 'info',
        testId: 'mi-dec-kpi-detector',
      },
      {
        label: 'The strategy',
        value: n('StrategyFailure'),
        caption: of,
        tone: 'warn',
        testId: 'mi-dec-kpi-strategy',
      },
      { label: 'Both', value: n('Both'), caption: of, tone: 'warn' },
      { label: 'Insufficient', value: n('Indeterminate'), caption: of, tone: 'warn' },
      {
        label: 'With a version change',
        value: t.withVersionChange,
        caption: of,
        testId: 'mi-dec-kpi-version',
      },
    ];
  });

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('declines')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load(true));
  }

  ngOnInit(): void {
    this.store?.ensure();
    const q = this.route?.snapshot.queryParamMap;
    this.f = {
      strategyId: q?.get('strategyId') ?? '',
      diagnosis: (REGIME_DECLINE_DIAGNOSES as readonly string[]).includes(q?.get('diagnosis') ?? '')
        ? q!.get('diagnosis')!
        : '',
      versionChangeOnly: q?.get('versionChangeOnly') === 'true',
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
        strategyId: this.f.strategyId.trim() || null,
        diagnosis: this.f.diagnosis || null,
        versionChangeOnly: this.f.versionChangeOnly ? true : null,
        asOf: this.asOf(),
      },
    });
  }

  loadTotals(): void {
    const sid = this.f.strategyId.trim();
    this.totalsProblem.set(null);
    const parts = ['engine totals per diagnosis'];
    if (sid) parts.push(`strategy #${sid}`);
    if (this.f.versionChangeOnly) parts.push('version changes only');
    this.totalsSource.set(parts.join(' · '));
    this.api
      .declineTotals({
        strategyId: sid ? positiveId(sid) : null,
        versionChangeOnly: this.f.versionChangeOnly,
        asOf: this.asOf(),
      })
      .subscribe({
        next: (r) => {
          if (r?.status && r.data) this.totals.set(r.data);
          else {
            this.totals.set(null);
            this.totalsProblem.set(r?.message || 'the engine refused the totals');
          }
        },
        error: (e: { message?: string }) => {
          this.totals.set(null);
          this.totalsProblem.set(e?.message || 'could not read the totals');
        },
      });
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): boolean {
    const sid = this.f.strategyId.trim();
    if (sid && positiveId(sid) === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return false;
    }
    this.problem.set(null);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loadTotals();
    this.api
      .declines({
        strategyId: sid ? positiveId(sid) : null,
        diagnosis: this.f.diagnosis || null,
        versionChangeOnly: this.f.versionChangeOnly,
        asOf: this.asOf(),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(
            r,
            'The engine refused the decline flags.',
            (d) => !d?.data?.length,
          );
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) return;
          this.state.set(s);
        },
        error: (e) => {
          if (quiet && this.state().data) return;
          this.state.set(failureState(e, 'Could not load the decline flags.'));
        },
      });
    return true;
  }
}
