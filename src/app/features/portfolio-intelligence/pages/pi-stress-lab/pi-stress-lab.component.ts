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
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  count,
  duration,
  num,
  utcStamp,
  verdictState,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  SCENARIOS,
  compactScenario,
  defaultScenarios,
  queuedScenarios,
  stressProblems,
  stressStatusState,
  type ScenarioParam,
} from '../../model/pi-author';
import { decisionOf } from '../../model/pi-compare';
import { positiveId } from '../../model/pi-logic';
import { piAccountRoute, piRoute, tradingRoute } from '../../model/pi-routes';
import { queryId, queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import { PiAuthorApiService, idempotencyKey } from '../../services/pi-author-api.service';
import type {
  PortfolioStressRunDto,
  PortfolioStressScenarioKind,
  StressScenario,
} from '../../types/pi-author.types';
import { STRESS_SCENARIO_KINDS } from '../../types/pi-author.types';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

interface ScenarioRow {
  kind: PortfolioStressScenarioKind;
  on: boolean;
  values: Record<string, string | boolean>;
}

const PAGE = 50;

/**
 * The stress laboratory (FR-P16): the organisation's stress runs (filter by comparison or account, both in the URL) and,
 * for `portfolio.manage`, "New stress run" — a collapsed form that starts a run on a completed (or deferred) comparison,
 * picked from the eligible ones or typed, with all seven scenarios on the engine's defaults unless a parameter is set.
 * The engine replays every scenario × alternative from the comparison's SAME frozen start; a run that cannot is REFUSED
 * with the engine's reason, shown verbatim. Starting is confirmed (it charges the exposure ledger) and idempotent by key.
 * No validation error is shown before anything is typed.
 */
@Component({
  selector: 'app-pi-stress-lab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiAccountPickerComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scen-list {
        list-style: none;
        margin: 6px 0;
        padding: 0;
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
      }
      .scen {
        display: grid;
        grid-template-columns: minmax(0, 15rem) minmax(0, 1fr);
        gap: 4px 12px;
        padding: 6px 10px;
        border: 0;
        margin: 0;
        border-bottom: 1px solid var(--rk-hairline);
        min-width: 0;
      }
      .scen:last-child {
        border-bottom: 0;
      }
      .scen legend {
        float: left;
        padding: 0;
        font-weight: 600;
        font-size: 12.5px;
      }
      .scen .desc {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      @media (max-width: 760px) {
        .scen {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .params {
        grid-column: 1 / -1;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
      }
      .params label {
        display: flex;
        flex-direction: column;
        font-size: 11px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .params .input {
        width: 11rem;
        max-width: 100%;
        height: 28px;
      }
      .cmp-line {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        align-items: flex-end;
      }
      .cmp-line label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .cmp-line .input {
        height: 28px;
        min-width: 9rem;
        max-width: 100%;
      }
      .charge {
        margin: 8px 0;
        font-size: 12.5px;
      }
      .keys summary {
        cursor: pointer;
      }
      .keys code {
        display: block;
        font-size: 11px;
        overflow-wrap: anywhere;
      }
      .scen-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 3px;
      }
      .muted-line {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .reason {
        max-width: 22rem;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Stress laboratory"
      eyebrow="Portfolio Intelligence · Author"
      lede="Every scenario replays every alternative of a saved comparison from its frozen start. Stress runs are research: nothing here changes the account."
      [kpis]="kpis()"
      kpiLabel="Stress runs"
      [asOf]="readAt()"
      source="engine stress runs"
    >
      <ng-container rkActions>
        @if (canManage) {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [attr.aria-expanded]="formOpen()"
            [attr.aria-controls]="formOpen() ? 'pi-stress-start' : null"
            (click)="toggleForm()"
            data-testid="pi-stress-new"
          >
            {{ formOpen() ? 'Close the new run' : 'New stress run' }}
          </button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <div class="pi-stack">
        @if (startNotice(); as n) {
          <div
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="pi-stress-notice"
          >
            <span>{{ n.text }}</span>
            @if (n.runId) {
              <a [routerLink]="runRoute(n.runId)" data-testid="pi-stress-notice-link"
                >Open stress run #{{ n.runId }}</a
              >
            }
          </div>
        }

        @if (canManage && formOpen()) {
          <rk-section
            title="New stress run"
            hint="A completed (or deferred) comparison only. Unset parameters take the engine's defaults (shown as placeholders)."
            testId="pi-stress-start"
          >
            <form id="pi-stress-start" (ngSubmit)="review()" aria-label="Start a stress run">
              <div class="cmp-line">
                <label>
                  Comparison
                  <input
                    class="input"
                    name="cmp"
                    inputmode="numeric"
                    autocomplete="off"
                    list="pi-stress-eligible"
                    placeholder="Comparison id"
                    [(ngModel)]="comparisonText"
                    (ngModelChange)="touchComparison()"
                    data-testid="pi-stress-comparison"
                  />
                </label>
                <datalist id="pi-stress-eligible">
                  @for (c of eligible(); track c.id) {
                    <option [value]="'' + c.id">{{ eligibleLabel(c) }}</option>
                  }
                </datalist>
                <span class="small muted" data-testid="pi-stress-eligible-note">{{
                  eligibleNote()
                }}</span>
                @if (pickedComparison(); as c) {
                  <span class="small" data-testid="pi-stress-picked">
                    <a [routerLink]="comparisonRoute(c.id)">Comparison #{{ c.id }}</a> ·
                    {{ eligibleLabel(c) }}
                  </span>
                }
              </div>
              <ul class="scen-list">
                @for (row of rows; track row.kind) {
                  <li>
                    <fieldset class="scen" [attr.data-testid]="'pi-stress-scen-' + row.kind">
                      <legend>
                        <label>
                          <input
                            type="checkbox"
                            [name]="'on-' + row.kind"
                            [(ngModel)]="row.on"
                            (ngModelChange)="touch()"
                            [attr.data-testid]="'pi-stress-on-' + row.kind"
                          />
                          {{ meta(row.kind).label }}
                        </label>
                      </legend>
                      <p class="desc">{{ meta(row.kind).description }}</p>
                      @if (row.on) {
                        <div class="params">
                          @for (p of meta(row.kind).params; track p.key) {
                            @if (p.kind === 'bool') {
                              <label>
                                {{ p.label }}
                                <select
                                  class="input"
                                  [name]="row.kind + p.key"
                                  [(ngModel)]="row.values[p.key]"
                                  (ngModelChange)="touch()"
                                >
                                  <option value="">{{ p.placeholder }}</option>
                                  <option value="true">yes</option>
                                  <option value="false">no</option>
                                </select>
                              </label>
                            } @else {
                              <label>
                                {{ p.label }}
                                <input
                                  class="input"
                                  [name]="row.kind + p.key"
                                  [type]="p.kind === 'int' || p.kind === 'num' ? 'number' : 'text'"
                                  [attr.step]="p.kind === 'int' ? 1 : 'any'"
                                  [placeholder]="p.placeholder"
                                  [(ngModel)]="row.values[p.key]"
                                  (ngModelChange)="touch()"
                                  [attr.data-testid]="'pi-stress-p-' + row.kind + '-' + p.key"
                                />
                              </label>
                            }
                          }
                        </div>
                      }
                    </fieldset>
                  </li>
                }
              </ul>
              <p class="charge" data-testid="pi-stress-charge">
                {{ count(selected().length, 'scenario') }} × every alternative besides Keep, charged
                to the research exposure ledger. Nothing changes on the account.
              </p>
              @for (p of shownProblems(); track p) {
                <p class="small bad" role="alert">{{ p }}</p>
              }
              <div class="row">
                <button
                  type="submit"
                  class="btn btn-primary btn-sm"
                  [disabled]="problems().length > 0"
                  data-testid="pi-stress-review"
                >
                  Start stress run ({{ selected().length }} scenario(s))
                </button>
                <button type="button" class="btn btn-sm" (click)="reset()"
                  >All seven, defaults</button
                >
              </div>
            </form>
          </rk-section>
        }

        <rk-section
          title="Stress runs"
          [count]="total()"
          countNoun="runs"
          hint="Newest first. Open a run for its answer: does any alternative still beat Keep under each stress?"
          [flush]="runs().length > 0"
        >
          <form
            rkToolbar
            class="pi-toolbar"
            (ngSubmit)="applyFilter()"
            aria-label="Filter stress runs"
          >
            <label>
              Comparison id
              <input
                class="input"
                name="fc"
                inputmode="numeric"
                [(ngModel)]="filterComparison"
                data-testid="pi-stress-f-comparison"
              />
            </label>
            <app-pi-account-picker
              [value]="filterAccountId"
              testId="pi-stress-f-account"
              (valueChange)="pickAccount($event)"
              (invalidText)="filterProblem.set('The account id is a positive whole number.')"
            />
            <button type="submit" class="btn btn-sm" data-testid="pi-stress-f-apply">Filter</button>
            @if (filterProblem()) {
              <span class="small bad" role="alert" data-testid="pi-stress-filter-problem">{{
                filterProblem()
              }}</span>
            }
          </form>
          <app-pi-state
            [state]="state()"
            shape="table"
            (retry)="load()"
            emptyText="No stress run yet. A run starts from a completed comparison: open one and choose “Stress this comparison”, or start one here."
          />
          @if (runs().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Stress runs table">
              <table class="rk-table" data-testid="pi-stress-table">
                <caption class="sr-only"> Stress runs, newest first · times in UTC </caption>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">Status</th>
                    <th scope="col">Comparison</th>
                    <th scope="col">Scope</th>
                    <th scope="col">Scenarios · simulation</th>
                    <th scope="col">Instruments</th>
                    <th scope="col" class="num">Trials charged</th>
                    <th scope="col">Queued (UTC)</th>
                    <th scope="col" class="num">Elapsed</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of runs(); track r.id) {
                    <tr [attr.data-testid]="'pi-stress-row-' + r.id">
                      <td>
                        <a [routerLink]="runRoute(r.id)">#{{ r.id }}</a>
                      </td>
                      <td>
                        <rk-chip [state]="statusState(r.status)" size="sm" />
                        @if (r.attempts > 1) {
                          <span class="muted-line">{{ r.attempts }} attempts</span>
                        }
                      </td>
                      <td>
                        <a [routerLink]="comparisonRoute(r.comparisonId)">#{{ r.comparisonId }}</a>
                        @if (r.policyId) {
                          <span class="muted-line">
                            <a
                              [routerLink]="policyRoute(r.policyId)"
                              [queryParams]="{ version: r.policyVersion }"
                              >policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                            ></span
                          >
                        }
                      </td>
                      <td>
                        @if (r.tradingAccountId) {
                          <a [routerLink]="accountRoute(r.tradingAccountId)"
                            >Account #{{ r.tradingAccountId }}</a
                          >
                        } @else if (r.portfolioBacktestRunId) {
                          <a [routerLink]="backtestRoute(r.portfolioBacktestRunId)"
                            >Backtest #{{ r.portfolioBacktestRunId }}</a
                          >
                        } @else {
                          <span class="muted">not sent</span>
                        }
                      </td>
                      <td>
                        <div class="scen-chips">
                          @for (k of scenarioKinds(r); track k) {
                            <rk-chip kind="fact" [label]="scenarioLabel(k)" size="sm" />
                          } @empty {
                            <span class="muted">none recorded</span>
                          }
                        </div>
                        <div
                          class="small muted"
                          [attr.data-testid]="'pi-stress-sim-' + r.id"
                          [attr.title]="r.simulationReason ?? null"
                        >
                          {{ r.simulationMode ?? 'mode not recorded'
                          }}{{ r.simulationReason ? ' — fallback: ' + r.simulationReason : '' }}
                        </div>
                      </td>
                      <td class="small" [attr.data-testid]="'pi-stress-instruments-' + r.id">
                        @if (r.instruments) {
                          {{ instrumentsText(r) || 'none' }}
                        } @else {
                          <span class="muted">not recorded for this run</span>
                        }
                      </td>
                      <td class="num">
                        {{ count(r.trialCount, 'trial') }}
                        @if (r.exposureKeys; as keys) {
                          @if (keys.length) {
                            <details class="keys small">
                              <summary>{{ count(keys.length, 'ledger key') }}</summary>
                              @for (k of keys; track k) {
                                <code>{{ k }}</code>
                              }
                            </details>
                          } @else {
                            <span class="muted-line">nothing charged</span>
                          }
                        }
                      </td>
                      <td>{{ utc(r.queuedAtUtc) }}</td>
                      <td class="num">{{ r.elapsedMs === null ? '—' : elapsed(r.elapsedMs) }}</td>
                      <td class="small reason" [attr.title]="r.failureReason ?? null">{{
                        r.failureReason ?? '—'
                      }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          <div rkFooter class="pager" data-testid="pi-stress-pager" [hidden]="!runs().length">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span class="small"
              >Showing {{ firstShown() }}–{{ lastShown() }} of {{ total() }} runs · page
              {{ page() }} of {{ pages() }}</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </div>
        </rk-section>
      </div>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="confirming()"
      title="Start this stress run?"
      [message]="confirmText()"
      confirmLabel="Start stress run"
      [loading]="busy()"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    />
  `,
})
export class PiStressLabPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly compare = inject(PiCompareApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly count = count;
  readonly statusState = stressStatusState;
  readonly runRoute = piRoute.stressRun;
  readonly comparisonRoute = piRoute.comparison;
  readonly policyRoute = piRoute.policy;
  readonly accountRoute = (id: number) => piAccountRoute(id);
  readonly backtestRoute = tradingRoute.portfolioBacktest;
  utc(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  elapsed(ms: number): string {
    return duration(ms / 1000);
  }

  rows: ScenarioRow[] = this.freshRows();
  comparisonText = '';
  filterComparison = '';
  filterAccountId: number | null = null;
  private readonly version = signal(0);
  /** The comparison field was typed in (or a review attempted): only then are its problems shown. */
  private readonly comparisonTouched = signal(false);

  readonly formOpen = signal(false);
  readonly filterProblem = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PanelState<PagedData<PortfolioStressRunDto>>>(LOADING);
  readonly runs = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.runs().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  readonly firstShown = computed(() => (this.runs().length ? (this.page() - 1) * PAGE + 1 : 0));
  readonly lastShown = computed(() => (this.page() - 1) * PAGE + this.runs().length);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly startNotice = signal<{
    tone: 'ok' | 'warn' | 'bad';
    text: string;
    runId?: number;
  } | null>(null);
  private key: string | null = null;

  /** Completed / deferred comparisons the form offers (null = not read yet or not readable: type the id). */
  readonly eligibleState = signal<'idle' | 'loading' | 'ready' | 'unreadable'>('idle');
  readonly eligible = signal<PortfolioComparisonDto[]>([]);
  readonly eligibleNote = computed(() => {
    switch (this.eligibleState()) {
      case 'loading':
        return 'Reading the completed comparisons…';
      case 'ready':
        return this.eligible().length
          ? `${count(this.eligible().length, 'completed comparison')} to pick from (newest first), or type an id.`
          : 'No completed comparison to pick from — type an id.';
      case 'unreadable':
        return 'The comparison list could not be read — type the id.';
      default:
        return '';
    }
  });
  readonly pickedComparison = computed(() => {
    this.version();
    const id = positiveId(this.comparisonText.trim());
    return id === null ? null : (this.eligible().find((c) => c.id === id) ?? null);
  });

  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const rows = this.runs();
    const by = (s: string) => rows.filter((r) => r.status === s).length;
    const trials = rows.reduce((n, r) => n + (r.trialCount ?? 0), 0);
    return [
      { label: 'Runs', value: num(this.total()), caption: 'matching the filters, every page' },
      { label: 'Completed', value: num(by('Completed')), caption: `of ${rows.length} shown` },
      {
        label: 'Queued or running',
        value: num(by('Queued') + by('Running')),
        caption: `of ${rows.length} shown`,
        tone: by('Queued') + by('Running') ? 'info' : undefined,
      },
      {
        label: 'Refused or failed',
        value: num(by('Refused') + by('Failed')),
        caption: `of ${rows.length} shown`,
        tone: by('Refused') + by('Failed') ? 'warn' : undefined,
      },
      {
        label: 'Trials charged',
        value: num(trials),
        unit: 'trials',
        caption: `over the ${rows.length} shown`,
      },
    ];
  });

  readonly selected = computed(() => {
    this.version();
    return this.rows.filter((r) => r.on).map((r) => this.toScenario(r));
  });
  readonly problems = computed(() => {
    this.version();
    const p: string[] = [];
    if (positiveId(this.comparisonText.trim()) === null)
      p.push('Name the comparison (a positive whole number).');
    for (const r of this.rows.filter((x) => x.on))
      for (const prm of SCENARIOS[r.kind].params) {
        const v = r.values[prm.key];
        if (
          (prm.kind === 'int' || prm.kind === 'num') &&
          v !== '' &&
          v !== undefined &&
          !Number.isFinite(Number(v))
        )
          p.push(`${SCENARIOS[r.kind].label}: ${prm.label} is a number.`);
        if (prm.kind === 'datetime' && v && Number.isNaN(Date.parse(String(v))))
          p.push(
            `${SCENARIOS[r.kind].label}: ${prm.label} is a UTC date-time like 2026-03-04T00:00:00Z.`,
          );
      }
    return [...p, ...stressProblems(this.selected())];
  });
  /** The problems a person sees: the empty comparison is not an error until the field was touched. */
  readonly shownProblems = computed(() => {
    const untouched = !this.comparisonTouched() && this.comparisonText.trim() === '';
    return untouched
      ? this.problems().filter((p) => !p.startsWith('Name the comparison'))
      : this.problems();
  });
  readonly confirmText = computed(
    () =>
      `Comparison #${this.comparisonText.trim()}: ${this.selected().length} scenario(s) × every alternative, replayed from the comparison's frozen start. ` +
      'The run is charged to the research exposure ledger (trials = scenarios × alternatives besides Keep). Nothing changes on the account.',
  );

  ngOnInit(): void {
    if (this.route) {
      const rawCmp = queryText(this.route, 'comparisonId');
      const cmp = queryId(this.route, 'comparisonId');
      const rawAcct = queryText(this.route, 'accountId');
      const acct = queryId(this.route, 'accountId');
      const bad: string[] = [];
      if (rawCmp && cmp === null) bad.push(`“${rawCmp}” is not a comparison id`);
      if (rawAcct && acct === null) bad.push(`“${rawAcct}” is not an account id`);
      if (bad.length) this.filterProblem.set(`${bad.join('; ')} — that filter is not applied.`);
      if (cmp) {
        this.comparisonText = String(cmp);
        this.filterComparison = String(cmp);
        // "Stress this comparison" lands here with the id: the form opens on it.
        if (this.canManage) this.openForm();
      }
      this.filterAccountId = acct;
      this.page.set(queryPage(this.route));
    }
    this.touch();
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('stress').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  meta(kind: PortfolioStressScenarioKind) {
    return SCENARIOS[kind];
  }

  scenarioLabel(kind: string): string {
    return SCENARIOS[kind as PortfolioStressScenarioKind]?.label ?? kind;
  }

  scenarioKinds(r: PortfolioStressRunDto): string[] {
    return queuedScenarios(r).map((s) => String(s.kind));
  }

  eligibleLabel(c: PortfolioComparisonDto): string {
    const scope = c.tradingAccountId
      ? `account #${c.tradingAccountId}`
      : c.portfolioBacktestRunId
        ? `backtest #${c.portfolioBacktestRunId}`
        : 'no scope';
    const verdict = decisionOf(c)?.disposition;
    return `#${c.id} · ${c.status} · ${scope} · ${verdict ? verdictState(String(verdict)).label : 'no verdict'} · ${utcStamp(c.windowFromUtc, false)} → ${utcStamp(c.windowToUtc, false)}`;
  }

  toggleForm(): void {
    if (this.formOpen()) this.formOpen.set(false);
    else this.openForm();
  }

  private openForm(): void {
    this.formOpen.set(true);
    if (this.eligibleState() !== 'idle') return;
    this.eligibleState.set('loading');
    this.compare.list({ status: 'Completed', itemCountPerPage: 50 }).subscribe({
      next: (r) => {
        if (r?.status) {
          this.eligible.set(r.data?.data ?? []);
          this.eligibleState.set('ready');
        } else this.eligibleState.set('unreadable');
      },
      error: () => this.eligibleState.set('unreadable'),
    });
  }

  touch(): void {
    this.version.update((v) => v + 1);
    this.key = null;
  }

  touchComparison(): void {
    this.comparisonTouched.set(true);
    this.touch();
  }

  reset(): void {
    this.rows = this.freshRows();
    this.touch();
  }

  private freshRows(): ScenarioRow[] {
    const defaults = defaultScenarios();
    return STRESS_SCENARIO_KINDS.map((kind) => {
      const d = defaults.find((x) => x.kind === kind) ?? { kind };
      const values: Record<string, string | boolean> = {};
      for (const p of SCENARIOS[kind].params) {
        const v = (d as unknown as Record<string, unknown>)[p.key];
        values[p.key] = v === undefined || v === null ? '' : String(v);
      }
      return { kind, on: true, values };
    });
  }

  private toScenario(r: ScenarioRow): StressScenario {
    const s: Record<string, unknown> = { kind: r.kind };
    for (const p of SCENARIOS[r.kind].params as ScenarioParam[]) {
      const v = r.values[p.key];
      if (v === '' || v === undefined || v === null) continue;
      if (p.kind === 'int' || p.kind === 'num') s[p.key] = Number(v);
      else if (p.kind === 'bool') s[p.key] = v === true || v === 'true';
      else s[p.key] = String(v).trim();
    }
    return compactScenario(s as unknown as StressScenario);
  }

  instrumentsText(r: PortfolioStressRunDto): string {
    return (r.instruments ?? []).map((i) => `${i.symbol} ${i.timeframe}`).join(', ');
  }

  scenarioCount(r: PortfolioStressRunDto): number {
    return queuedScenarios(r).length;
  }

  review(): void {
    this.comparisonTouched.set(true);
    if (this.problems().length) return;
    this.startNotice.set(null);
    this.confirming.set(true);
  }

  start(): void {
    const id = positiveId(this.comparisonText.trim());
    if (id === null || this.problems().length) return;
    this.busy.set(true);
    // The same key until the run is accepted or refused: a retried request is the SAME run.
    this.key ??= idempotencyKey(`console:stress:c${id}`);
    this.api
      .queueStress({ comparisonId: id, scenarios: this.selected(), idempotencyKey: this.key })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirming.set(false);
          if (r?.status && typeof r.data === 'number') {
            this.key = null;
            this.startNotice.set({
              tone: 'ok',
              text: r.message || 'Stress run queued.',
              runId: r.data,
            });
            this.load(true);
          } else if (r?.responseCode === '-202-approval') {
            this.startNotice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          } else {
            this.key = null;
            // The engine's refusal, verbatim (e.g. "The comparison is Running: a stress run starts from a completed …").
            this.startNotice.set({
              tone: 'bad',
              text: r?.message || 'The engine refused the stress run.',
            });
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.confirming.set(false);
          this.startNotice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the stress run.').message,
          });
        },
      });
  }

  pickAccount(id: number | null): void {
    this.filterAccountId = id;
    this.applyFilter();
  }

  applyFilter(): void {
    const t = this.filterComparison.trim();
    if (t && positiveId(t) === null) {
      this.filterProblem.set(`“${t}” is not a comparison id (a positive whole number).`);
      return;
    }
    this.filterProblem.set(null);
    this.page.set(1);
    this.sync();
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.sync();
    this.load();
  }

  private sync(): void {
    if (this.route)
      writeQuery(this.router, this.route, {
        comparisonId: positiveId(this.filterComparison.trim()),
        accountId: this.filterAccountId,
        page: this.page(),
      });
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .stressRuns({
        comparisonId: positiveId(this.filterComparison.trim()),
        accountId: this.filterAccountId,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            envelopeState(r, 'The engine refused the stress runs.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the stress runs.'));
        },
      });
  }
}
