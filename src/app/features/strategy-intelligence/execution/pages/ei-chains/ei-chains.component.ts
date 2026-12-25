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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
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

import {
  EiAsOfComponent,
  EiVenueControlComponent,
} from '../../components/ei-controls/ei-controls.component';
import { EXECUTION_AREA, stringsOf } from '../../model/execution-logic';
import {
  flagState,
  inUnit,
  msText,
  outcomeLabel,
  outcomeState,
  unitNumber,
  unitWord,
  venueOf,
  venueParam,
  venueState,
  eiStatus,
  worstFlagTone,
  type EiVenue,
  type InUnit,
} from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import { CHAIN_OUTCOMES, type ExecutionChain } from '../../types/execution.types';

/** `2026-12-20T10:00:00Z` → the `datetime-local` text (UTC), so a URL filter shows in its input. */
function localInput(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
}

interface ChainRow {
  readonly c: ExecutionChain;
  readonly realised: InUnit;
  readonly assumed: InUnit;
  readonly excess: InUnit;
  readonly flags: string[];
  readonly unknowns: number;
  readonly stagesKnown: number;
  readonly stagesTotal: number;
  readonly stageDots: { stage: string; known: boolean }[];
  readonly stageText: string;
}

/**
 * Execution chains (`GET chains/list`, smx.read): the newest revision of each order's chain (as of an instant), newest
 * decision first — which orders cost more than the research assumed (realised, assumed and excess per unit in the
 * area's unit), never filled, or carry feed / execution flags and unknown stages. Every filter, the page and `asOf` live
 * in the query string (read AND written): `?strategyId&symbol&venue&outcome&accountId&from&to&asOf&page`.
 */
@Component({
  selector: 'app-ei-chains',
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
    EiAsOfComponent,
    EiVenueControlComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  template: `
    <rk-section
      title="Execution chains"
      [level]="2"
      [count]="state().data ? total() : null"
      countNoun="chains"
      hint="Newest decision first. Costs per unit, cost-positive, in the area's unit; an unknown stage or component is unknown, never 0."
      [flush]="true"
    >
      <ng-container rkToolbar>
        <ei-venue-control [value]="venue" testId="ei-ch-venue" (changed)="setVenue($event)" />
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <div class="filter-block">
        <form class="ei-filters" (ngSubmit)="apply()" aria-label="Filter execution chains">
          <label>
            Strategy id
            <input
              class="input id"
              name="strategy"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="ei-ch-strategy"
            />
          </label>
          <label>
            Symbol
            <input
              class="input id"
              name="symbol"
              maxlength="20"
              [(ngModel)]="symbol"
              data-testid="ei-ch-symbol"
            />
          </label>
          <label>
            Outcome
            <select class="input" name="outcome" [(ngModel)]="outcome" data-testid="ei-ch-outcome">
              <option value="">Any</option>
              @for (o of outcomes; track o) {
                <option [value]="o">{{ outcomeText(o) }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
          <details [open]="moreOpen">
            <summary>More filters (account, decided from / to, as of)</summary>
            <div class="more">
              <label>
                Trading account id
                <input
                  class="input id"
                  name="account"
                  inputmode="numeric"
                  [(ngModel)]="account"
                  data-testid="ei-ch-account"
                />
              </label>
              <label>
                Decided from (UTC)
                <input class="input" type="datetime-local" name="from" [(ngModel)]="from" />
              </label>
              <label>
                Decided to (UTC)
                <input class="input" type="datetime-local" name="to" [(ngModel)]="to" />
              </label>
              <label>
                As of (UTC)
                <input
                  class="input"
                  type="datetime-local"
                  name="asOf"
                  [(ngModel)]="asOf"
                  data-testid="ei-ch-asof"
                />
              </label>
            </div>
          </details>
        </form>
        @if (problem()) {
          <p class="problem" role="alert">{{ problem() }}</p>
        }
        <ei-as-of [asOf]="asOfParam()" (back)="backToNow()" />
        @if (unitFallback()) {
          <p class="hint">
            <rk-chip tone="neutral" size="sm" [label]="unitName() + ' not sent'" /> for some rows:
            those show price units.
          </p>
        }
      </div>
      @if (state().status === 'loading' && !state().data) {
        <rk-skeleton shape="table" [count]="6" label="Loading the execution chains…" />
      }
      <div class="st-pad">
        <rk-state
          [status]="st()"
          [message]="state().message"
          emptyText="No execution chain matches. Chains are built by the pass from each order's lifecycle."
          permission="smx.read"
          (retry)="load()"
        />
        @if (stale()) {
          <p class="stale" role="status"
            >Could not refresh — showing the last answer. {{ stale() }}</p
          >
        }
      </div>
      @if (rows().length) {
        <div
          class="rk-table-wrap tall"
          tabindex="0"
          role="region"
          aria-label="Execution chains table"
        >
          <table class="rk-table" data-testid="ei-ch-table">
            <caption class="sr-only">Execution chains, newest decision first</caption>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Strategy</th>
                <th scope="col">Symbol</th>
                <th scope="col">Venue</th>
                <th scope="col">Outcome</th>
                <th scope="col" class="num">Lots filled</th>
                <th scope="col" class="wide-only">Stages</th>
                <th scope="col" class="num">Decision → fill</th>
                <th scope="col" class="num">Realised ({{ unitName() }} / unit)</th>
                <th scope="col" class="num">Assumed ({{ unitName() }})</th>
                <th scope="col" class="num">Excess ({{ unitName() }})</th>
                <th scope="col">Flags</th>
                <th scope="col" class="num">Unknown</th>
                <th scope="col">Decided (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.c.id) {
                <tr [attr.data-testid]="'ei-ch-row-' + r.c.orderId">
                  <td>
                    <a
                      [routerLink]="[area, 'chains', r.c.orderId]"
                      [queryParams]="{ asOf: asOfParam() }"
                      [attr.data-testid]="'ei-ch-link-' + r.c.orderId"
                      >Order #{{ r.c.orderId }}</a
                    >
                    <span class="sub">revision {{ r.c.revision }}</span>
                  </td>
                  <td>
                    @if (r.c.strategyId) {
                      <a [routerLink]="['/strategies', r.c.strategyId]"
                        >Strategy #{{ r.c.strategyId }}</a
                      >
                    } @else {
                      <span class="muted">no strategy</span>
                    }
                  </td>
                  <td>
                    {{ r.c.symbol }} {{ r.c.side }}
                    <span class="sub">{{ r.c.executionType }}</span>
                  </td>
                  <td><rk-chip size="sm" [state]="venue$(r.c.isPaperAccount)" /></td>
                  <td><rk-chip size="sm" [state]="outcome$(r.c.outcome)" /></td>
                  <td class="num">{{ num(r.c.filledLots) }} of {{ num(r.c.requestedLots) }}</td>
                  <td class="wide-only">
                    <span
                      class="strip"
                      role="img"
                      [attr.aria-label]="r.stageText"
                      [attr.title]="r.stageText"
                    >
                      @for (d of r.stageDots; track d.stage) {
                        <span class="dot" [class.unknown]="!d.known"></span>
                      }
                    </span>
                  </td>
                  <td class="num">{{ ms(r.c.decisionToFillMs) }}</td>
                  <td class="num">{{ cost(r.realised, r.c.realised === null) }}</td>
                  <td class="num">{{ cost(r.assumed, r.c.assumed === null) }}</td>
                  <td class="num">{{ cost(r.excess, r.c.excess === null, true) }}</td>
                  <td>
                    @if (r.flags.length) {
                      <span class="chips">
                        @for (f of r.flags; track f) {
                          <rk-chip size="sm" [state]="flag$(f)" [hint]="f" />
                        }
                      </span>
                    } @else {
                      <span class="muted">none</span>
                    }
                  </td>
                  <td class="num">{{ r.unknowns }}</td>
                  <td>{{ stamp(r.c.stages[0]?.atUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager" role="navigation" aria-label="Pages of execution chains">
          <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)"
            >Previous</button
          >
          <span>Page {{ page() }} of {{ pages() }} · {{ num(total()) }} chains</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages()"
            (click)="go(page() + 1)"
            >Next</button
          >
        </div>
      }
    </rk-section>
  `,
  styles: [
    `
      .filter-block {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 14px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .st-pad:empty {
        display: none;
      }
      .st-pad {
        padding: 0 14px;
      }
    `,
  ],
})
export class EiChainsPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly prefs = inject(ExecutionPrefsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly outcomes = CHAIN_OUTCOMES;
  readonly outcomeText = outcomeLabel;
  readonly num = num;
  readonly ms = msText;
  readonly flag$ = flagState;
  readonly outcome$ = outcomeState;
  readonly venue$ = venueState;
  readonly size = 50;
  strategy = '';
  account = '';
  symbol = '';
  outcome = '';
  venue: EiVenue = 'both';
  from = '';
  to = '';
  asOf = '';
  moreOpen = false;
  readonly page = signal(1);
  /** The as-of the rows were READ at (applied), not what is being typed. */
  readonly appliedAsOf = signal<string | null>(null);
  readonly asOfParam = () => this.appliedAsOf();
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<ExecutionChain>>>(LOADING);
  readonly st = computed(() => {
    const s = this.state();
    return s.status === 'loading' && !s.data ? null : eiStatus(s); // first paint: the skeleton
  });
  readonly unit = this.prefs.units;
  readonly unitName = computed(() => unitWord(this.unit()));
  readonly rows = computed<ChainRow[]>(() => {
    const u = this.unit();
    return (this.state().data?.data ?? []).map((c) => {
      const conv = (v: number | null | undefined) => inUnit(v, u, c.pipSize, c.riskPerUnit);
      const stages = c.stages ?? [];
      const known = stages.filter((s) => !!s.atUtc);
      const unknownNames = stages.filter((s) => !s.atUtc).map((s) => s.stage);
      return {
        c,
        realised: conv(c.realised?.total),
        assumed: conv(c.assumed?.total),
        excess: conv(c.excess?.total),
        flags: stringsOf(c.flags),
        unknowns: stringsOf(c.unknowns).length,
        stagesKnown: known.length,
        stagesTotal: stages.length,
        stageDots: stages.map((s) => ({ stage: s.stage, known: !!s.atUtc })),
        stageText:
          `${known.length} of ${stages.length} stages known` +
          (unknownNames.length ? `; ${unknownNames.join(', ')} unknown` : ''),
      };
    });
  });
  readonly unitFallback = computed(() =>
    this.rows().some((r) => r.realised.fellBack || r.assumed.fellBack),
  );
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  readonly worst = worstFlagTone;

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.symbol = q?.get('symbol') ?? '';
    this.venue = venueOf(q?.get('venue'));
    const outcome = q?.get('outcome') ?? '';
    this.outcome = (CHAIN_OUTCOMES as readonly string[]).includes(outcome) ? outcome : '';
    this.account = q?.get('accountId') ?? '';
    this.from = localInput(q?.get('from') ?? null);
    this.to = localInput(q?.get('to') ?? null);
    this.asOf = localInput(q?.get('asOf') ?? null);
    this.moreOpen = !!(this.account || this.from || this.to || this.asOf);
    const p = positiveId(q?.get('page') ?? '');
    if (p) this.page.set(p);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('chains')
        .subscribe(() => !this.loading() && !this.appliedAsOf() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  /** "1.70" in the unit; price units (with the chip above) when the chain did not send pipSize / riskPerUnit. */
  cost(x: InUnit, noSide: boolean, signed = false): string {
    if (noSide) return 'no fill';
    const v = unitNumber(x.value, x.unit, { signed });
    return x.fellBack && x.value !== null ? `${v} (price units)` : v;
  }

  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'unknown';
  }

  setVenue(v: EiVenue): void {
    this.venue = v;
    this.apply();
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  backToNow(): void {
    this.asOf = '';
    this.apply();
  }

  load(quiet = false): void {
    const problems: string[] = [];
    const strategyId = positiveId(this.strategy.trim());
    const accountId = positiveId(this.account.trim());
    if (this.strategy.trim() && strategyId === null)
      problems.push('The strategy id is a positive whole number.');
    if (this.account.trim() && accountId === null)
      problems.push('The account id is a positive whole number.');
    const f = asOfIso(this.from);
    const t = asOfIso(this.to);
    if (f && t && f > t) problems.push('From must not be after to.');
    if (problems.length) {
      this.problem.set(problems.join(' '));
      return;
    }
    this.problem.set(null);
    const asOf = asOfIso(this.asOf);
    this.appliedAsOf.set(asOf);
    if (!quiet) this.writeUrl(strategyId, accountId, f, t, asOf);
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    const settle = (next: PanelState<PagedData<ExecutionChain>>) => {
      this.loading.set(false);
      if (quiet && prev.status === 'ready' && next.status !== 'ready' && next.status !== 'empty') {
        this.state.set(prev);
        this.stale.set(next.message ?? 'The engine did not answer.');
        return;
      }
      this.stale.set(null);
      this.state.set(next);
    };
    this.api
      .chains({
        strategyId,
        tradingAccountId: accountId,
        symbol: this.symbol.trim() || null,
        outcome: this.outcome || null,
        venue: venueParam(this.venue),
        from: f,
        to: t,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) =>
          settle(envelopeState(r, 'The engine refused the chains.', (d) => !d?.data?.length)),
        error: (e) => settle(failureState(e, 'Could not load the chains.')),
      });
  }

  private writeUrl(
    strategyId: number | null,
    accountId: number | null,
    from: string | null,
    to: string | null,
    asOf: string | null,
  ): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          strategyId,
          symbol: this.symbol.trim() || null,
          venue: venueParam(this.venue),
          outcome: this.outcome || null,
          accountId,
          from,
          to,
          asOf,
          page: this.page() > 1 ? this.page() : null,
        },
      })
      .catch(() => undefined);
  }
}
