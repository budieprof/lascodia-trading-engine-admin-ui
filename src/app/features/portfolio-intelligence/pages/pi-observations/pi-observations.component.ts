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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  count,
  num,
  ofTotal,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  piEnvelope,
  piFailure,
  type PiState,
  HIDDEN_OR_MISSING,
  WITHHELD,
  linkStateOf,
} from '../../model/pi-availability';
import {
  OUTCOME_LABEL,
  commissionStatusState,
  evidenceRefRoute,
  kindLabel,
  numberLabel,
  observationNumber,
  observationCounts,
  outcomeOfAction,
} from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { piAccountRoute, piRoute, riRoute, tradingRoute } from '../../model/pi-routes';
import { queryId, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { CommissionOutcome, PortfolioObservationDto } from '../../types/pi-investigate.types';

interface ObsNotice {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  commissionId?: number | null;
  investigationId?: number | null;
}

/**
 * PI-4 observations (FR-P17): the weaknesses the engine found in stored diagnoses, groups and capacity — computed, never
 * typed — each with its numbers, evidence volume and references, rivals, first check and FINGERPRINT (the same evidence
 * reached another way is the same observation). ZERO-TOUCH: the commission worker commissions on its own; "Commission
 * now" (`portfolio.manage`, confirmed) is an optional override and the engine decides the outcome (replay, answer from
 * memory, duplicate / loop refused, commissioned, reopened) — shown as the engine words it.
 *
 * Research kit v2: a KPI strip over the rows sent, a dense table (kind, summary, scope, subjects, evidence, check,
 * research) and the full record in a side panel / drawer (`rk-split-view`) that also holds the override. Filters live in
 * the URL (`?accountId=&backtestId=`).
 */
@Component({
  selector: 'app-pi-observations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    PiAccountPickerComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .summary {
        min-width: 16rem;
        overflow-wrap: anywhere;
      }
      .k {
        margin: 12px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
      .mono {
        font-family: var(--font-mono);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .act {
        margin-top: 14px;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .problem {
        color: var(--loss);
        font-size: 12px;
        margin: 4px 0 0;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Observations"
      eyebrow="Portfolio Intelligence · Investigate"
      lede="Weaknesses computed from the stored diagnoses, groups and capacity. The commission worker turns them into bounded research on its own — nothing here waits for you."
      [kpis]="kpis()"
      kpiLabel="Observations"
      [asOf]="asOf()"
      [source]="
        asOfIsEngine()
          ? 'engine observations (computed on read, engine clock)'
          : 'engine observations (computed on read) · read time'
      "
      testId="pi-obs-page"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <div
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="pi-obs-notice"
          >
            <span>{{ n.text }}</span>
            <span>
              @if (n.commissionId) {
                <a
                  [routerLink]="['/portfolio-intelligence/commissions', n.commissionId]"
                  data-testid="pi-obs-notice-link"
                  >Open commission #{{ n.commissionId }}</a
                >
              }
              @if (n.investigationId) {
                ·
                <a [routerLink]="riRoute.investigation(n.investigationId)"
                  >investigation #{{ n.investigationId }}</a
                >
              }
            </span>
          </div>
        }
      </ng-container>

      <rk-section
        title="Weaknesses found"
        [count]="rows().length"
        countNoun="observations"
        hint="Select a row for its numbers, evidence, rivals, first check and fingerprint."
        [flush]="rows().length > 0"
        testId="pi-obs-list"
      >
        <form rkToolbar class="pi-toolbar" (ngSubmit)="apply()" aria-label="Filter observations">
          <app-pi-account-picker
            [value]="accountId()"
            (valueChange)="accountId.set($event)"
            (invalidText)="badFilter.set('“' + $event + '” is not an account id.')"
            testId="pi-obs-account"
          />
          <label>
            Portfolio backtest id
            <input
              class="input"
              name="bt"
              inputmode="numeric"
              autocomplete="off"
              [(ngModel)]="backtestText"
              data-testid="pi-obs-backtest"
            />
          </label>
          <button type="submit" class="btn btn-sm" data-testid="pi-obs-filter">Filter</button>
        </form>
        @if (badFilter(); as b) {
          <p class="problem" role="alert" data-testid="pi-obs-bad-filter">{{ b }}</p>
        }

        <app-pi-state
          [state]="state()"
          shape="table"
          unavailableTestId="pi-obs-unavailable"
          emptyText="No weakness found: nothing to investigate. The engine computes observations from the stored diagnoses, groups and capacity on every read."
          (retry)="load()"
        />

        @if (rows().length) {
          <rk-split-view
            [open]="selected() !== null"
            [title]="selected() ? kindLabel(selected()!.kind) : 'Observation'"
            eyebrow="Observation"
            testId="pi-obs-detail"
            (closed)="selected.set(null)"
          >
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Observations table">
              <table class="rk-table" data-testid="pi-obs-table">
                <caption class="sr-only"> Observations as the engine computed them </caption>
                <thead>
                  <tr>
                    <th scope="col">Kind</th>
                    <th scope="col">Summary</th>
                    <th scope="col">Scope</th>
                    <th scope="col">Subjects</th>
                    <th scope="col" class="num">Evidence</th>
                    <th scope="col">First check</th>
                    <th scope="col">Research</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of rows(); track o.fingerprint) {
                    <tr
                      class="rk-row-link"
                      tabindex="0"
                      [class.rk-row-active]="selected()?.fingerprint === o.fingerprint"
                      [attr.aria-selected]="selected()?.fingerprint === o.fingerprint"
                      [attr.aria-label]="o.summary"
                      [attr.data-testid]="'pi-obs-' + o.fingerprint"
                      (click)="select(o)"
                      (keydown.enter)="select(o)"
                    >
                      <td>
                        <rk-chip
                          tone="neutral"
                          size="sm"
                          [label]="kindLabel(o.kind)"
                          [hint]="o.kind"
                        />
                        @if (o.blocksReallocation) {
                          <rk-chip tone="bad" size="sm" label="Blocks reallocation" />
                        }
                      </td>
                      <td class="summary">{{ o.summary }}</td>
                      <td>
                        @if (accountRoute(o.tradingAccountId); as r) {
                          <a [routerLink]="r" (click)="$event.stopPropagation()"
                            >Account #{{ o.tradingAccountId }}</a
                          >
                        } @else if (o.portfolioBacktestRunId) {
                          <a
                            [routerLink]="tradingRoute.portfolioBacktest(o.portfolioBacktestRunId)"
                            (click)="$event.stopPropagation()"
                            >Backtest #{{ o.portfolioBacktestRunId }}</a
                          >
                        } @else {
                          <span class="mono">{{ o.scope }}</span>
                        }
                      </td>
                      <td>
                        @for (sId of o.subjectStrategyIds; track sId) {
                          <a
                            [routerLink]="tradingRoute.strategy(sId)"
                            (click)="$event.stopPropagation()"
                            >#{{ sId }}</a
                          >{{ $last ? '' : ', ' }}
                        } @empty {
                          <span class="muted">none</span>
                        }
                      </td>
                      <td class="num">
                        {{ num(o.evidenceVolume) }}
                        <span class="muted">· {{ count(o.evidenceRefs.length, 'ref') }}</span>
                      </td>
                      <td>
                        <rk-chip [state]="checkState(o)" size="sm" />
                      </td>
                      <td>
                        @switch (link(o.commissionId, o.commissionLink)) {
                          @case ('linked') {
                            <a
                              [routerLink]="piRoute.commission(o.commissionId)"
                              (click)="$event.stopPropagation()"
                              >Commission #{{ o.commissionId }}</a
                            >
                            <rk-chip [state]="statusState(o.commissionStatus)" size="sm" />
                          }
                          @case ('withheld') {
                            <span
                              class="muted"
                              [attr.data-testid]="'pi-obs-withheld-' + o.fingerprint"
                              >A commission exists, on research {{ withheld }}.</span
                            >
                          }
                          @case ('none') {
                            <span
                              class="muted"
                              [attr.data-testid]="'pi-obs-no-commission-' + o.fingerprint"
                              >Not commissioned.</span
                            >
                          }
                          @default {
                            <span
                              class="muted"
                              [attr.data-testid]="'pi-obs-no-commission-' + o.fingerprint"
                              >No commission visible to you (none yet, or one on research
                              {{ hidden }}).</span
                            >
                          }
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div rkDetail>
              @if (selected(); as o) {
                <p class="summary" [attr.data-testid]="'pi-obs-summary-' + o.fingerprint">
                  <strong>{{ o.summary }}</strong>
                </p>
                <rk-fact-grid [facts]="facts(o)" [columns]="2" />

                <p class="k">Numbers</p>
                @if (numberFacts(o).length) {
                  <rk-fact-grid
                    [facts]="numberFacts(o)"
                    [columns]="2"
                    [attr.data-testid]="'pi-obs-numbers-' + o.fingerprint"
                  />
                  <p class="small muted" [attr.data-testid]="'pi-obs-units-' + o.fingerprint">
                    @if (unitsKnown(o)) {
                      Each number with the unit the engine names, and its key{{
                        o.currency ? '; money in ' + o.currency : ''
                      }}.
                    } @else {
                      The engine names no unit for some of these numbers; each is shown with its
                      key.
                    }
                  </p>
                } @else {
                  <p class="small muted">No numbers recorded.</p>
                }

                <p class="k">Evidence</p>
                <ul class="list" [attr.data-testid]="'pi-obs-evidence-' + o.fingerprint">
                  @for (r of o.evidenceRefs; track r) {
                    <li>
                      @if (refRoute(r); as route) {
                        <a [routerLink]="route" class="mono">{{ r }}</a>
                      } @else {
                        <code>{{ r }}</code>
                      }
                    </li>
                  } @empty {
                    <li class="muted">No reference recorded.</li>
                  }
                </ul>

                <p class="k">Rival explanations</p>
                <ul class="list" [attr.data-testid]="'pi-obs-rivals-' + o.fingerprint">
                  @for (r of o.rivals; track r) {
                    <li>{{ r }}</li>
                  } @empty {
                    <li class="muted">None recorded.</li>
                  }
                </ul>

                <p class="k">First check</p>
                <p class="small">{{ o.firstCheck }}</p>

                <p class="k">Fingerprint</p>
                <p class="small">
                  <code [attr.data-testid]="'pi-obs-fp-' + o.fingerprint">{{ o.fingerprint }}</code>
                  <span class="muted">class {{ o.classKey }}</span>
                </p>

                <div class="act">
                  @if (canManage) {
                    <rk-confirm-action
                      label="Commission now…"
                      title="Commission bounded research on this observation?"
                      confirmLabel="Commission"
                      variant="primary"
                      [summary]="confirmText(o)"
                      [changes]="[
                        'The engine records this observation once more and decides the outcome: replay an existing commission, answer from research memory, refuse a duplicate or a loop, or commission an RI question with a queued investigation.',
                        'A commissioned investigation SPENDS research budget: the Research Director ranks and funds it with everything else.',
                      ]"
                      [unchanged]="[
                        'Nothing changes on the account, its allocation or its orders.',
                        'The commission worker keeps running on its own whether or not you do this.',
                      ]"
                      undo="Cannot be undone; a commissioned investigation can be stopped in Research Intelligence."
                      [busy]="busy()"
                      busyLabel="Commissioning…"
                      [testId]="'pi-obs-commission-' + o.fingerprint"
                      (confirmed)="commission(o)"
                    />
                  } @else {
                    <span class="small muted"
                      >Commissioning now is an optional override for <code>portfolio.manage</code>;
                      the worker commissions on its own.</span
                    >
                  }
                </div>
              }
            </div>
          </rk-split-view>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class PiObservationsPageComponent implements OnInit {
  /** I3 F-4: a withheld link reads the same as a missing one (older engine). */
  readonly hidden = HIDDEN_OR_MISSING;
  readonly withheld = WITHHELD;
  readonly link = linkStateOf;
  readonly kindLabel = kindLabel;
  readonly statusState = commissionStatusState;
  readonly num = num;
  readonly count = count;
  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly tradingRoute = tradingRoute;
  readonly refRoute = evidenceRefRoute;
  private readonly api = inject(PiInvestigateApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly accountId = signal<number | null>(null);
  backtestText = '';
  readonly badFilter = signal<string | null>(null);
  readonly state = signal<PiState<PortfolioObservationDto[]>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data ?? []) : [],
  );
  readonly selected = signal<PortfolioObservationDto | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  /** The engine's computing time (contract §5: observations are computed on read); the read time only without it. */
  readonly asOf = computed(
    () => this.rows().find((o) => !!o.computedAtUtc)?.computedAtUtc ?? this.readAt(),
  );
  readonly asOfIsEngine = computed(() => this.rows().some((o) => !!o.computedAtUtc));
  readonly notice = signal<ObsNotice | null>(null);

  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const c = observationCounts(this.rows());
    return [
      {
        label: 'Observations',
        value: num(c.total),
        unit: 'found',
        caption: 'computed on this read',
        testId: 'pi-obs-kpi-total',
      },
      {
        label: 'Blocking reallocation',
        value: ofTotal(c.blocking, c.total),
        caption: 'hold any reallocation until resolved',
        tone: c.blocking > 0 ? 'bad' : undefined,
      },
      {
        label: 'Already commissioned',
        value: ofTotal(c.commissioned, c.total),
        caption: 'a commission exists (visible or on hidden research)',
      },
      {
        label: 'First check',
        value: `${num(c.supported)} / ${num(c.inconclusive)}`,
        unit: 'supported / inconclusive',
        caption: 'inconclusive = research is needed',
      },
    ];
  });

  ngOnInit(): void {
    if (this.route) {
      this.accountId.set(queryId(this.route, 'accountId'));
      const bt = queryText(this.route, 'backtestId');
      if (bt) this.backtestText = bt;
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('observations').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  accountRoute(id: number | null): (string | number)[] | null {
    return piAccountRoute(id);
  }

  select(o: PortfolioObservationDto): void {
    this.selected.set(o);
  }

  checkState(o: PortfolioObservationDto): RkState {
    return o.supported
      ? { tone: 'ok', label: `Supported: ${o.supported}` }
      : {
          tone: 'warn',
          label: 'Inconclusive',
          hint: 'The first check did not settle it: research is needed.',
        };
  }

  facts(o: PortfolioObservationDto): RkFact[] {
    return [
      { label: 'Kind', value: kindLabel(o.kind), aside: o.kind },
      { label: 'Scope', value: o.scope, mono: true },
      {
        label: 'Account',
        value: o.tradingAccountId ? `#${o.tradingAccountId}` : null,
        route: piAccountRoute(o.tradingAccountId) ?? undefined,
        empty: 'none',
      },
      {
        label: 'Portfolio backtest',
        value: o.portfolioBacktestRunId ? `#${o.portfolioBacktestRunId}` : null,
        route: tradingRoute.portfolioBacktest(o.portfolioBacktestRunId) ?? undefined,
        empty: 'none',
      },
      { label: 'Evidence volume', value: num(o.evidenceVolume), unit: 'observations of evidence' },
      { label: 'Blocks reallocation', value: o.blocksReallocation ? 'yes' : 'no' },
      {
        label: 'Supported by the first check',
        value: o.supported,
        empty: 'inconclusive — research is needed',
      },
    ];
  }

  /** Every number with its unit (`numberUnits`), the sentinel note beside it (`numberNotes`) and its key. */
  numberFacts(o: PortfolioObservationDto): RkFact[] {
    return Object.entries(o.numbers ?? {})
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => {
        const n = observationNumber(k, v, o.numberUnits, o.numberNotes, o.currency);
        return {
          label: numberLabel(k),
          value: n.value,
          unit: n.unit || undefined,
          aside: n.note ? `${k} · ${n.note}` : k,
          hint: n.known ? (n.note ?? undefined) : 'The engine names no unit for this number.',
          testId: `pi-obs-n-${o.fingerprint}-${k}`,
        };
      });
  }

  unitsKnown(o: PortfolioObservationDto): boolean {
    return Object.keys(o.numbers ?? {}).every(
      (k) => observationNumber(k, 0, o.numberUnits, null, o.currency).known,
    );
  }

  confirmText(o: PortfolioObservationDto): string {
    return `“${o.summary}” (fingerprint ${o.fingerprint.slice(0, 12)}). The engine decides what happens — it may answer from research memory or refuse a duplicate or a loop instead of commissioning.`;
  }

  apply(): void {
    const bt = this.backtestText.trim();
    if (bt && positiveId(bt) === null) {
      this.badFilter.set(`“${bt}” is not a portfolio backtest id.`);
      return;
    }
    this.badFilter.set(null);
    this.syncUrl();
    this.load();
  }

  private syncUrl(): void {
    if (!this.route) return;
    try {
      writeQuery(this.router, this.route, {
        accountId: this.accountId(),
        backtestId: positiveId(this.backtestText.trim()),
      });
    } catch {
      /* a host without a routed ActivatedRoute (specs): the filter still applies */
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .observations({
        tradingAccountId: this.accountId(),
        portfolioBacktestRunId: positiveId(this.backtestText.trim()),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          const s = piEnvelope(r, 'The engine refused the observations.', (d) => !d?.length);
          this.state.set(s);
          const sel = this.selected();
          if (sel && s.status === 'ready')
            this.selected.set(s.data?.find((x) => x.fingerprint === sel.fingerprint) ?? null);
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the observations.'));
        },
      });
  }

  commission(o: PortfolioObservationDto | null = this.selected()): void {
    if (!o || this.busy()) return;
    this.busy.set(true);
    this.api
      .commission({
        tradingAccountId: o.tradingAccountId,
        portfolioBacktestRunId: o.portfolioBacktestRunId,
        observationFingerprint: o.fingerprint,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (r?.status && r.data) this.notice.set(this.outcomeNotice(r.data));
          else if (r?.responseCode === '-202-approval')
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          else
            this.notice.set({
              tone: 'bad',
              text: r?.message || 'The engine refused the commission.',
            });
          this.load(true);
        },
        error: (e) => {
          this.busy.set(false);
          this.notice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the commission.').message,
          });
        },
      });
  }

  private outcomeNotice(o: CommissionOutcome): ObsNotice {
    const kind = outcomeOfAction(String(o.action));
    const label = kind ? OUTCOME_LABEL[kind] : String(o.action);
    const refused = kind === 'duplicateRefused' || kind === 'loopRefused';
    return {
      tone: refused ? 'warn' : 'ok',
      text: `${label} — ${o.reason}${o.status ? ` (status ${o.status})` : ''}.`,
      commissionId: o.commissionId,
      investigationId: o.investigationId,
    };
  }
}
