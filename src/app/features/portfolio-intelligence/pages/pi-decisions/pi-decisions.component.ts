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
  RkPageShellComponent,
  RkSectionComponent,
  num,
  spaced,
  utcStamp,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  HIDDEN_OR_MISSING,
  WITHHELD,
  linkStateOf,
  piEnvelope,
  piFailure,
  type PiState,
} from '../../model/pi-availability';
import { utc } from '../../model/pi-logic';
import {
  DECISION_STATUS_TONE,
  DISPOSITION_TEXT,
  OUTCOME_TEXT,
  OUTCOME_TONE,
  decisionCounts,
  decisionLiveState,
  horizonElapsed,
  kitTone,
} from '../../model/pi-observe';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { queryId, queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import {
  DECISION_DISPOSITIONS,
  DECISION_STATUSES,
  type PortfolioDecision,
} from '../../types/pi-observe.types';

const PAGE = 20;

/**
 * PI-5 decisions (FR-P18): every decision the portfolio registered from a completed comparison — keep, defer or shadow —
 * with its status, its horizon and, above all, whether PI-6 APPLIED it to a live account (the Live account column).
 * Filters live in the URL (account, disposition, status, proposed, page); the request is the one this page always sent.
 */
@Component({
  selector: 'app-pi-decisions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiAccountPickerComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .ids {
        white-space: nowrap;
      }
      .horizon {
        display: grid;
        gap: 3px;
        min-width: 9rem;
      }
      .horizon .pi-bar {
        width: 100%;
      }
      tr.live-row > * {
        background: color-mix(in srgb, var(--loss) 6%, transparent);
      }
      .muted-link {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .pager {
        justify-content: space-between;
        padding: 8px 12px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Decisions"
      eyebrow="Portfolio Intelligence · Observe"
      lede="Each decision is registered before its outcome is known, shadowed from a frozen start and scored at its horizon. Observing changes nothing; a decision reaches a live account only when PI-6 applies it — the Live account column says whether and when. Nothing here waits for you."
      [kpis]="kpis()"
      kpiLabel="Decisions on this page"
      [asOf]="readAt()"
      [source]="'engine decisions/list · page ' + page() + ' of ' + pages()"
      testId="pi-decisions"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <rk-section
        title="Registered decisions"
        [count]="total()"
        countNoun="decisions"
        hint="Newest first. Select a decision for its frozen state, alternatives, follow-ups and score."
        [flush]="rows().length > 0"
      >
        <form
          rkToolbar
          class="pi-toolbar"
          (ngSubmit)="apply()"
          aria-label="Filter decisions"
          data-testid="pi-dec-filters"
        >
          <app-pi-account-picker
            [value]="accountId()"
            (valueChange)="pickAccount($event)"
            (invalidText)="badAccount($event)"
            testId="pi-dec-account"
          />
          <label>
            Disposition
            <select
              class="input"
              name="disp"
              [(ngModel)]="disposition"
              data-testid="pi-dec-disposition"
            >
              <option value="">Any</option>
              @for (d of dispositions; track d) {
                <option [value]="d">{{ dispositionText[d] ?? d }}</option>
              }
            </select>
          </label>
          <label>
            Status
            <select class="input" name="status" [(ngModel)]="status" data-testid="pi-dec-status">
              <option value="">Any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ label(s) }}</option>
              }
            </select>
          </label>
          <label>
            Proposed change
            <select
              class="input"
              name="proposed"
              [(ngModel)]="proposed"
              data-testid="pi-dec-proposed"
            >
              <option value="">Either</option>
              <option value="true">A change was proposed</option>
              <option value="false">No change proposed</option>
            </select>
          </label>
          <button type="submit" class="btn btn-sm" data-testid="pi-dec-apply">Filter</button>
          @if (problem()) {
            <span class="small bad" role="alert" data-testid="pi-dec-problem">{{ problem() }}</span>
          }
        </form>

        <app-pi-state
          [state]="state()"
          shape="table"
          unavailableTestId="pi-dec-unavailable"
          emptyText="No decision registered yet: the portfolio registers one each time a comparison completes."
          loadingLabel="Loading the decisions…"
          (retry)="load()"
        />

        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Decisions table">
            <table class="rk-table" data-testid="pi-dec-table">
              <caption class="sr-only">
                Decisions, newest first · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Decision</th>
                  <th scope="col">Account</th>
                  <th scope="col">Disposition</th>
                  <th scope="col">Live account</th>
                  <th scope="col">Status</th>
                  <th scope="col">Horizon</th>
                  <th scope="col" class="num">Follow-ups</th>
                  <th scope="col">Score</th>
                  <th scope="col">Comparison</th>
                  <th scope="col">Proposal</th>
                  <th scope="col">Recorded (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (d of rows(); track d.id) {
                  @let lv = liveState(d);
                  <tr [attr.data-testid]="'pi-dec-row-' + d.id" [class.live-row]="lv.live">
                    <th scope="row" class="ids">
                      <a [routerLink]="decisionRoute(d.id)">#{{ d.id }}</a>
                    </th>
                    <td class="ids">
                      <a [routerLink]="accountRoute(d.tradingAccountId)"
                        >Account #{{ d.tradingAccountId }}</a
                      >
                      <div class="small muted">level {{ d.levelAtDecision }} at decision</div>
                    </td>
                    <td>
                      {{ dispositionText[d.disposition] ?? d.disposition }}
                      @if (d.proposedChange) {
                        <div class="small muted">a change was proposed</div>
                      }
                    </td>
                    <td [attr.data-testid]="'pi-dec-live-' + d.id" [class.live-cell]="lv.live">
                      @if (lv.live) {
                        <strong class="live-chip">{{ lv.label }}</strong>
                        <div class="small">at {{ lv.at }}</div>
                      } @else {
                        <span class="small muted">{{ lv.label }}</span>
                        @if (lv.at) {
                          <div class="small muted">{{ lv.at }}</div>
                        }
                      }
                    </td>
                    <td>
                      <rk-chip [state]="statusState(d.status)" size="sm" />
                      @if (d.quantityViolations > 0) {
                        <div class="small bad">
                          {{ d.quantityViolations }} quantity violation(s)
                        </div>
                      }
                    </td>
                    <td>
                      <div class="horizon">
                        <span class="small"
                          >{{ d.horizonTradingDays }} trading days ·
                          {{ d.horizonClock || 'clock not sent' }}</span
                        >
                        @let el = elapsed(d);
                        @if (el !== null) {
                          <span
                            class="pi-bar"
                            role="img"
                            [attr.aria-label]="pctText(el) + ' of the shadow window elapsed'"
                            ><span [style.width.%]="el * 100"></span
                          ></span>
                        }
                        <span class="small muted"
                          >ends {{ utc(d.horizonEndUtc) }}{{ el !== null ? ' · ' + pctText(el) + ' elapsed' : '' }}</span
                        >
                      </div>
                    </td>
                    <td class="num">
                      {{ d.followUpCount }}
                      @if (d.lastFollowUpAtUtc) {
                        <div class="small muted">last {{ stamp(d.lastFollowUpAtUtc) }}</div>
                      }
                    </td>
                    <td>
                      @if (d.score; as sc) {
                        <rk-chip [state]="outcomeState(sc.outcome)" size="sm" />
                      } @else {
                        <span class="small muted">{{
                          d.status === 'Scored' ? 'scored — open for detail' : 'not scored yet'
                        }}</span>
                      }
                    </td>
                    <td class="ids">
                      <a [routerLink]="comparisonRoute(d.comparisonId)">#{{ d.comparisonId }}</a>
                    </td>
                    <td class="ids">
                      @switch (link(d.proposalId, d.proposalLink)) {
                        @case ('linked') {
                          <a [routerLink]="proposalRoute(d.proposalId)">#{{ d.proposalId }}</a>
                        }
                        @case ('withheld') {
                          <span class="small muted">{{ withheld }}</span>
                        }
                        @case ('none') {
                          <span class="small muted">none</span>
                        }
                        @default {
                          <span class="small muted" [attr.title]="hidden">—</span>
                        }
                      }
                    </td>
                    <td class="small">{{ stamp(d.recordedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager" data-testid="pi-dec-pager">
            <span class="small" data-testid="pi-dec-range">{{ rangeText() }}</span>
            <span class="row">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span class="small">Page {{ page() }} of {{ pages() }}</span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
              >
                Next
              </button>
            </span>
          </div>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class PiDecisionsPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly dispositions = DECISION_DISPOSITIONS;
  readonly statuses = DECISION_STATUSES;
  readonly dispositionText = DISPOSITION_TEXT;
  readonly utc = utc;
  readonly stamp = (iso: string | null | undefined) => utcStamp(iso);
  readonly liveState = decisionLiveState;
  readonly link = linkStateOf;
  readonly withheld = WITHHELD;
  readonly hidden = HIDDEN_OR_MISSING;
  readonly decisionRoute = piRoute.decision;
  readonly comparisonRoute = piRoute.comparison;
  readonly proposalRoute = piRoute.proposal;
  accountRoute(id: number) {
    return piAccountRoute(id);
  }

  readonly accountId = signal<number | null>(null);
  disposition = '';
  status = '';
  proposed = '';
  readonly problem = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PagedData<PortfolioDecision>>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.pager?.totalItemCount ?? 0) : 0,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  readonly rangeText = computed(() => {
    const n = this.rows().length;
    if (!n) return 'No decision on this page';
    const from = (this.page() - 1) * PAGE + 1;
    return `Showing ${num(from)}–${num(from + n - 1)} of ${num(this.total())} decisions`;
  });

  /** Counts over the rows on this page only (the engine sends no totals per state). */
  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const c = decisionCounts(this.rows());
    const of = `of the ${c.shown} on this page`;
    return [
      {
        label: 'Decisions',
        value: num(this.total()),
        unit: 'registered',
        caption: `${c.shown} on this page`,
        testId: 'pi-dec-k-total',
      },
      {
        label: 'Applied to a live account',
        value: c.applied,
        unit: 'decisions',
        caption: of,
        tone: c.applied > 0 ? 'bad' : undefined,
        testId: 'pi-dec-k-applied',
      },
      { label: 'Shadowing', value: c.shadowing, unit: 'decisions', caption: of },
      { label: 'Scored', value: c.scored, unit: 'decisions', caption: of },
      {
        label: 'Halted',
        value: c.halted,
        unit: 'decisions',
        caption: of,
        tone: c.halted > 0 ? 'warn' : undefined,
      },
      { label: 'Change proposed', value: c.proposedChange, unit: 'decisions', caption: of },
    ];
  });

  label(s: string): string {
    return spaced(s);
  }
  statusState(s: string): RkState {
    return { tone: kitTone(DECISION_STATUS_TONE[s]), label: spaced(s) };
  }
  outcomeState(o: string): RkState {
    return { tone: kitTone(OUTCOME_TONE[o]), label: OUTCOME_TEXT[o] ?? spaced(o) };
  }
  elapsed(d: PortfolioDecision): number | null {
    return horizonElapsed(d);
  }
  pctText(f: number): string {
    return `${Math.round(f * 100)} %`;
  }

  ngOnInit(): void {
    if (this.route) {
      const raw = queryText(this.route, 'accountId');
      const a = queryId(this.route, 'accountId');
      if (raw && a === null) this.problem.set(`“${raw}” is not an account id (a positive whole number).`);
      this.accountId.set(a);
      const disp = queryText(this.route, 'disposition');
      this.disposition = (DECISION_DISPOSITIONS as readonly string[]).includes(disp) ? disp : '';
      const st = queryText(this.route, 'status');
      this.status = (DECISION_STATUSES as readonly string[]).includes(st) ? st : '';
      const pr = queryText(this.route, 'proposed');
      this.proposed = pr === 'true' || pr === 'false' ? pr : '';
      this.page.set(queryPage(this.route));
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('decisions').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pickAccount(id: number | null): void {
    this.problem.set(null);
    this.accountId.set(id);
    this.apply();
  }

  badAccount(raw: string): void {
    this.problem.set(`“${raw}” is not an account id (a positive whole number).`);
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  private syncUrl(): void {
    if (!this.route || !this.router) return;
    try {
      writeQuery(this.router, this.route, {
        accountId: this.accountId(),
        disposition: this.disposition,
        status: this.status,
        proposed: this.proposed,
        page: this.page(),
      });
    } catch {
      // A stand-in route (specs) cannot be navigated relative to; the filters still apply.
    }
  }

  load(quiet = false): void {
    if (this.problem()) {
      // A bad filter is refused visibly (the problem line) and nothing is read — never silently ignored.
      this.state.set({ status: 'idle', data: null, message: null });
      return;
    }
    this.syncUrl();
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .decisions({
        accountId: this.accountId(),
        disposition: this.disposition || null,
        status: this.status || null,
        proposed: this.proposed === '' ? null : this.proposed === 'true',
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            piEnvelope(r, 'The engine refused the decisions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the decisions.'));
        },
      });
  }
}
