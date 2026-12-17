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
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  EMPTY_FILTER,
  STAGE_TONE,
  availabilityLabel,
  dateInputToIso,
  filterOpportunities,
  lots,
  pageOf,
  reasonText,
  stageCounts,
  utc,
  utcDate,
  type OpportunityFilter,
} from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import {
  OPPORTUNITY_STAGES,
  type AccountOpportunitiesDto,
  type OpportunityRecordView,
  type OpportunityStage,
} from '../../types/pi.types';

const PAGE_SIZE = 50;
const LIMITS = [500, 1000, 2500, 5000];
const ORIGINS = ['Captured', 'Expanded', 'Derived'];
const SITES = [
  'SignalValidator',
  'RiskPipeline',
  'Allocation',
  'RejectionReporter',
  'ExecutionReport',
  'PaperRouter',
  'PortfolioBacktest',
  'StreamWorker',
];

/**
 * The opportunity stream explorer (plan §5.3): the ordered pre-filter decisions of the account — Eligible, Rejected
 * (with the rule), Blocked (with the binding constraint), Submitted, Filled — over a window, with the stream's
 * coverage: history before capture started is UNAVAILABLE, never zero, and every gap is listed with its reason. Stage
 * and window are filtered by the engine (≤ 5000 records, "truncated" said plainly); symbol, strategy, reason, origin and
 * site filter the returned window; 50 a page.
 */
@Component({
  selector: 'app-pi-opportunities',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-op-title">
      <div class="panel__head">
        <h2 id="pi-op-title">Opportunity stream</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <form
        class="filters"
        (submit)="$event.preventDefault(); load()"
        data-testid="pi-op-server-filters"
      >
        <label>
          From (UTC)
          <input
            class="input"
            type="date"
            name="from"
            [ngModel]="from()"
            (ngModelChange)="from.set($event ?? '')"
          />
        </label>
        <label>
          To (UTC)
          <input
            class="input"
            type="date"
            name="to"
            [ngModel]="to()"
            (ngModelChange)="to.set($event ?? '')"
          />
        </label>
        <label>
          Stage
          <select
            name="stage"
            [ngModel]="stage()"
            (ngModelChange)="stage.set($event)"
            data-testid="pi-op-stage"
          >
            <option value="">Every stage</option>
            @for (s of stages; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          At most
          <select name="limit" [ngModel]="limit()" (ngModelChange)="limit.set(+$event)">
            @for (l of limits; track l) {
              <option [ngValue]="l">{{ l }}</option>
            }
          </select>
        </label>
        <button type="submit" class="btn btn-sm" data-testid="pi-op-apply">Load</button>
      </form>

      <app-rs-panel-state
        [state]="state()"
        emptyText="No opportunity was recorded for this account in this window."
        (retry)="load()"
      />

      @if (data(); as d) {
        <section aria-labelledby="pi-op-cov" class="panel" data-testid="pi-op-coverage">
          <h3 id="pi-op-cov">Coverage</h3>
          <p class="small">
            @if (d.coverage.complete) {
              <span class="ok">Complete for the window.</span>
            } @else {
              <span class="warn">Incomplete for the window.</span>
            }
            Capture first seen:
            {{
              d.coverage.captureFirstSeenUtc
                ? utc(d.coverage.captureFirstSeenUtc)
                : 'never (no captured record yet)'
            }}
            · {{ d.coverage.pendingOutboxRows }} staged row(s) not yet recorded.
          </p>
          @if (d.coverage.gaps.length) {
            <ul class="small" data-testid="pi-op-gaps">
              @for (g of d.coverage.gaps; track $index) {
                <li>
                  <strong>{{ availability(g.kind) }}</strong>: {{ utc(g.fromUtc) }} →
                  {{ utc(g.toUtc) }} — {{ g.reason }}
                </li>
              }
            </ul>
          }
        </section>

        @if (d.truncated) {
          <p class="notice notice--warn" role="status" data-testid="pi-op-truncated">
            The engine returned the first {{ d.records.length }} records of the window only (limit
            {{ limit() }}). Narrow the window or the stage, or raise the limit, to see the rest.
          </p>
        }

        <p class="small" data-testid="pi-op-counts">
          @for (s of stages; track s) {
            <span class="pill" [class]="'pill tone-' + tone(s)">{{ s }} {{ counts()[s] }}</span
            >&nbsp;
          }
        </p>

        <form
          class="filters"
          (submit)="$event.preventDefault()"
          aria-label="Filter the returned records"
        >
          <label>
            Symbol
            <input
              class="input"
              name="sym"
              [ngModel]="filter().symbol"
              (ngModelChange)="setFilter({ symbol: $event })"
              data-testid="pi-op-symbol"
            />
          </label>
          <label>
            Strategy id
            <input
              class="input"
              name="strat"
              inputmode="numeric"
              [ngModel]="filter().strategyId"
              (ngModelChange)="setFilter({ strategyId: $event })"
            />
          </label>
          <label>
            Reason contains
            <input
              class="input"
              name="reason"
              [ngModel]="filter().reason"
              (ngModelChange)="setFilter({ reason: $event })"
              data-testid="pi-op-reason"
            />
          </label>
          <label>
            Origin
            <select
              name="origin"
              [ngModel]="filter().origin"
              (ngModelChange)="setFilter({ origin: $event })"
            >
              <option value="">Any</option>
              @for (o of origins; track o) {
                <option [value]="o">{{ o }}</option>
              }
            </select>
          </label>
          <label>
            Decision point
            <select
              name="site"
              [ngModel]="filter().site"
              (ngModelChange)="setFilter({ site: $event })"
            >
              <option value="">Any</option>
              @for (s of sites; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
          <button type="button" class="btn btn-sm" (click)="clearFilter()">Clear</button>
        </form>

        @if (page().total) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-op-table">
              <caption class="small muted">
                Stream order · decision times in UTC · lots intended / permitted / realised
              </caption>
              <thead>
                <tr>
                  <th scope="col">Decision (UTC)</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Symbol</th>
                  <th scope="col">Lots</th>
                  <th scope="col">Point / origin / mode</th>
                  <th scope="col">Opportunity id</th>
                </tr>
              </thead>
              <tbody>
                @for (r of page().rows; track r.id) {
                  <tr>
                    <td>{{ utc(r.decisionAtUtc) }}</td>
                    <td>
                      <span class="pill" [class]="'pill tone-' + tone(r.stage)">{{ r.stage }}</span>
                    </td>
                    <td class="clip">
                      {{ reasonText(r) || '—' }}
                      @if (r.reasonKey && r.reason) {
                        <br /><code class="muted">{{ r.reasonKey }}</code>
                      }
                    </td>
                    <td>
                      @if (r.strategyId) {
                        <a [routerLink]="['/strategies', r.strategyId]">#{{ r.strategyId }}</a>
                      } @else {
                        —
                      }
                    </td>
                    <td>{{ r.symbol ?? '—' }} {{ r.direction ?? '' }}</td>
                    <td>
                      {{ lots(r.intendedLots) }} / {{ lots(r.permittedLots) }} /
                      {{ lots(r.realisedLots) }}
                    </td>
                    <td class="small">{{ r.site }} · {{ r.origin }} · {{ r.mode }}</td>
                    <td>
                      <code>{{ r.opportunityId }}</code>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <nav class="pager" aria-label="Opportunity pages">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page().page <= 1"
              (click)="pageNo.set(page().page - 1)"
              data-testid="pi-op-prev"
            >
              Previous
            </button>
            <span class="small" data-testid="pi-op-page" aria-live="polite">
              {{ page().from }}–{{ page().to }} of {{ page().total }} (page {{ page().page }} of
              {{ page().pages }})
            </span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page().page >= page().pages"
              (click)="pageNo.set(page().page + 1)"
              data-testid="pi-op-next"
            >
              Next
            </button>
          </nav>
        } @else if (d.records.length) {
          <p class="muted small" role="status" data-testid="pi-op-none">
            No record matches these filters.
          </p>
        }
      }
    </section>
  `,
})
export class PiOpportunitiesPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly stages = OPPORTUNITY_STAGES;
  readonly limits = LIMITS;
  readonly origins = ORIGINS;
  readonly sites = SITES;
  readonly utc = utc;
  readonly lots = lots;
  readonly reasonText = reasonText;

  readonly from = signal(utcDate(new Date(Date.now() - 7 * 86_400_000).toISOString()));
  readonly to = signal(utcDate(new Date().toISOString()));
  readonly stage = signal<OpportunityStage | ''>('');
  readonly limit = signal(1000);
  readonly filter = signal<OpportunityFilter>({ ...EMPTY_FILTER });
  readonly pageNo = signal(1);

  readonly state = signal<PanelState<AccountOpportunitiesDto>>(LOADING);
  readonly loading = signal(false);
  /** Shown also when the window has no records: the coverage still says why. */
  readonly data = computed(() => {
    const s = this.state();
    return s.status === 'ready' || s.status === 'empty' ? s.data : null;
  });
  readonly filtered = computed<OpportunityRecordView[]>(() =>
    filterOpportunities(this.data()?.records ?? [], this.filter()),
  );
  readonly counts = computed(() => stageCounts(this.filtered()));
  readonly page = computed(() => pageOf(this.filtered(), this.pageNo(), PAGE_SIZE));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('opportunities').subscribe((t) => {
        if (
          t.cause !== 'poll' &&
          (!t.event ||
            t.event.tradingAccountId == null ||
            t.event.tradingAccountId === this.ctx.accountId())
        )
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    if (!quiet) this.pageNo.set(1);
    this.api
      .opportunities(id, {
        from: dateInputToIso(this.from()),
        to: dateInputToIso(this.to(), true),
        stage: this.stage() || null,
        limit: this.limit(),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(
              r,
              'The engine refused the opportunity stream.',
              (d) => !d?.records?.length,
            ),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the opportunity stream.'));
        },
      });
  }

  setFilter(p: Partial<OpportunityFilter>): void {
    this.filter.set({ ...this.filter(), ...p });
    this.pageNo.set(1);
  }

  clearFilter(): void {
    this.filter.set({ ...EMPTY_FILTER });
    this.pageNo.set(1);
  }

  tone(s: string): string {
    return STAGE_TONE[s as OpportunityStage] ?? 'muted';
  }

  availability(k: string): string {
    return availabilityLabel(k);
  }
}
