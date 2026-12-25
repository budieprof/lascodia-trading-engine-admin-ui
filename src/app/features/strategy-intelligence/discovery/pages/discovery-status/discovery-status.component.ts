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
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import type { Observable } from 'rxjs';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  num,
  ofTotal,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { DqBudgetChartsComponent } from '../../components/dq-budget-charts/dq-budget-charts.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { asOfIso, isMonth, monthKey, pctText } from '../../model/discovery-logic';
import {
  RESOURCES,
  asOfInput,
  cleanQuery,
  exhaustedResources,
  keyOf,
  modeHint,
  monthName,
  queryKey,
  resourceCell,
  resourceFigure,
  resourceSentence,
  resourceValue,
  sumResources,
  usedPct,
} from '../../model/discovery-view';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type {
  DiscoveryQueueBudget,
  DiscoveryQueueStatus,
  DiscoveryStatus,
} from '../../types/discovery.types';

const KEYS = ['period', 'asOf'] as const;
const ADM = '/strategy-intelligence/discovery/admissions';
const CH = '/strategy-intelligence/discovery/charges';
const OUT = '/strategy-intelligence/discovery/outcomes';
const PROGRAMMES = '/research-studio/intelligence/programmes';

/**
 * The month's queues: switches and mode, the policy version and its shares, the monthly budget, and per queue the
 * allotment, charges, open reservations and headroom (headroom is computed by the engine: allotment − charges − the
 * unspent part of open reservations) — as a chart per resource and a table with one row per resource. Below, the stored
 * budget rows per month × queue × policy version, as known at an optional `asOf` (a policy change writes new rows; the
 * old allotment stays readable as of its time), each with the engine's `basis`. Filters live in the URL.
 */
@Component({
  selector: 'app-discovery-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    DqBudgetChartsComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .qhead th {
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .qline {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        font-weight: 600;
      }
      .qline .meta {
        font-weight: 400;
        color: var(--text-secondary);
        font-size: 12px;
      }
      .qline a {
        font-weight: 600;
      }
      .res-name {
        font-weight: 500;
        padding-left: 18px;
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px;
      }
      .toolbar label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .problem {
        font-size: 12px;
        color: var(--rk-tone-bad, var(--loss));
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .basis {
        margin: 0;
        white-space: pre-wrap;
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
    `,
  ],
  template: `
    <dq-state
      [state]="statusPanel()"
      skeleton="kpis"
      what="the discovery status"
      (retry)="load()"
    />
    @if (s(); as s) {
      <rk-page-shell
        [title]="'Budgets for ' + monthName(month(s.periodStartUtc))"
        [eyebrow]="
          'Discovery status · ' + month(s.periodStartUtc) + ' · policy v' + s.policyVersion
        "
        lede="How much of this month's discovery budget each queue has used, and whether any queue is out of room. The Director runs on its own; nothing here waits for a reader."
        [facts]="facts()"
        [kpis]="kpis()"
        kpiLabel="Budget use this month"
        [asOf]="readAt()"
        source="engine GET discovery/status, summed over the queues shown"
        testId="dq-status"
      >
        <ng-container rkStatus>
          <rk-chip [state]="modeChip()" />
          <rk-chip [state]="switchChip()" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
          <a class="btn btn-sm" [routerLink]="programmes" data-testid="dq-change-split"
            >Change split</a
          >
        </ng-container>
        <div rkNotice>
          <dq-state
            [state]="readyState"
            [stale]="stale()"
            [readAt]="readAt()"
            (retry)="load(true)"
          />
          @if (!s.enabled || !s.platformEnabled) {
            <p class="notice notice--warn" role="status" data-testid="dq-off">
              The discovery queues are off ({{
                !s.platformEnabled ? 'platform switch' : 'organisation switch'
              }}). Nothing is classified, reserved or refused against them while they are off, and a
              monthly report is written only for months they were on.
            </p>
          }
        </div>

        <div class="stack">
          <rk-section
            title="Budget use by queue"
            hint="Charged, open reserved and headroom make up each queue's allotment — one chart per resource, each in its own unit."
            testId="dq-budget-use"
          >
            <dq-budget-charts
              [rows]="s.queues"
              [note]="monthName(month(s.periodStartUtc)) + ' · read ' + stamp(readAt())"
              testId="dq-budget-chart"
            />
          </rk-section>

          <rk-section
            title="Queues this month"
            [count]="s.queues.length"
            countNoun="queues"
            hint="The engine's numbers per queue and resource. A queue name opens its admissions this month."
            [flush]="true"
          >
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Queues this month table"
            >
              <table class="rk-table" data-testid="dq-queues">
                <caption class="sr-only">
                  Per queue and resource: allotted, charged, open reserved, headroom and the part
                  used
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Queue · resource</th>
                    <th scope="col" class="num">Allotted</th>
                    <th scope="col" class="num">Charged</th>
                    <th scope="col" class="num">Open reserved</th>
                    <th scope="col" class="num">Headroom</th>
                    <th scope="col" class="num">Used of allotted</th>
                  </tr>
                </thead>
                @for (q of s.queues; track q.queue) {
                  <tbody [attr.data-testid]="'dq-queue-' + q.queue">
                    <tr class="qhead">
                      <th scope="rowgroup" colspan="6">
                        <span class="qline">
                          <a
                            [routerLink]="adm"
                            [queryParams]="{ queue: q.queue, period: month(s.periodStartUtc) }"
                            [attr.data-testid]="'dq-queue-link-' + q.queue"
                            >{{ q.queue }}</a
                          >
                          <span class="meta"
                            >{{ pct(q.share) }} of the month · policy v{{ q.policyVersion }} ·
                            {{ n(q.openInvestigations) }} open investigation{{
                              q.openInvestigations === 1 ? '' : 's'
                            }}</span
                          >
                          <span class="chips">
                            @if (exhaustedOf(q).length) {
                              <rk-chip
                                tone="warn"
                                size="sm"
                                [label]="'Headroom exhausted: ' + exhaustedOf(q).join(', ')"
                              />
                            }
                            @if (!q.stored) {
                              <rk-chip
                                tone="neutral"
                                size="sm"
                                label="Allotment computed now (not stored yet)"
                                hint="The worker has not written this month's budget row yet: the engine computed it from the policy."
                              />
                            }
                          </span>
                          <span class="meta">
                            <a
                              [routerLink]="ch"
                              [queryParams]="{ queue: q.queue, period: month(s.periodStartUtc) }"
                              >Charges</a
                            >
                            ·
                            <a
                              [routerLink]="out"
                              [queryParams]="{ queue: q.queue, period: month(s.periodStartUtc) }"
                              >Outcomes</a
                            >
                          </span>
                        </span>
                      </th>
                    </tr>
                    @for (d of resources; track d.key) {
                      <tr>
                        <th scope="row" class="res-name">{{ d.label }}</th>
                        <td class="num">{{ cell(d.key, q.allotted) }}</td>
                        <td class="num">{{ cell(d.key, q.charged) }}</td>
                        <td class="num">{{ cell(d.key, q.openReserved) }}</td>
                        <td class="num">{{ cell(d.key, q.headroom) }}</td>
                        <td class="num">{{ used(q.charged, q.allotted, d.key) }}</td>
                      </tr>
                    }
                  </tbody>
                }
              </table>
            </div>
          </rk-section>
        </div>
      </rk-page-shell>
    }

    <rk-section
      class="budgets"
      title="Budget rows"
      [count]="budgetRows().length"
      countNoun="budget rows"
      [hint]="budgetScope()"
      [flush]="true"
    >
      <form rkToolbar class="toolbar" (ngSubmit)="applyBudgets()" aria-label="Filter budget rows">
        <label>
          Month (yyyy-MM)
          <input
            class="input"
            name="period"
            placeholder="2026-12"
            [(ngModel)]="period"
            data-testid="dq-bud-period"
          />
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-bud-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
        @if (problem()) {
          <span class="problem" role="alert">{{ problem() }}</span>
        }
      </form>
      <dq-state
        [state]="budgets()"
        what="the budget rows"
        [count]="3"
        emptyText="No budget row stored for this filter: the worker writes one per queue when a month starts or the policy changes."
        (retry)="loadBudgets()"
      />
      @if (budgetRows().length) {
        <rk-split-view
          [open]="!!basisOf()"
          [title]="
            basisOf()
              ? basisOf()!.queue +
                ' · ' +
                month(basisOf()!.periodStartUtc) +
                ' · policy v' +
                basisOf()!.policyVersion
              : 'Basis'
          "
          eyebrow="Budget row basis"
          testId="dq-basis"
          (closed)="basisOf.set(null)"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Budget rows table">
            <table class="rk-table" data-testid="dq-budgets">
              <caption class="sr-only"> Budget rows by month, queue and policy version </caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Queue</th>
                  <th scope="col">Policy</th>
                  <th scope="col" class="num">Share</th>
                  @for (d of resources; track d.key) {
                    <th scope="col" class="num" [attr.title]="d.hint">{{ d.label }}</th>
                  }
                  <th scope="col">Known (UTC)</th>
                  <th scope="col"><span class="sr-only">Basis</span></th>
                </tr>
              </thead>
              <tbody>
                @for (b of budgetRows(); track b.id) {
                  <tr [attr.data-testid]="'dq-budget-' + b.id">
                    <td class="num">{{ month(b.periodStartUtc) }}</td>
                    <td>{{ b.queue }}</td>
                    <td>
                      <span class="chips">
                        <rk-chip kind="fact" [label]="'v' + b.policyVersion" />
                        @if (supersededBy(b); as v) {
                          <rk-chip tone="neutral" size="sm" [label]="'superseded by v' + v" />
                        }
                      </span>
                    </td>
                    <td class="num">{{ pct(b.share) }}</td>
                    @for (d of resources; track d.key) {
                      <td class="num">{{ cell(d.key, b.allotted) }}</td>
                    }
                    <td class="num">{{ stampShort(b.knownAtUtc) }}</td>
                    <td>
                      <button type="button" class="btn btn-sm btn-ghost" (click)="basisOf.set(b)">
                        Basis<span class="sr-only"> of budget row {{ b.id }}</span>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div rkDetail>
            @if (basisOf(); as b) {
              <rk-fact-grid [facts]="basisFacts(b)" [columns]="1" />
              <p class="small muted"
                >How the engine derived this allotment (its <code>basis</code>, as sent).</p
              >
              @if (basisEntries(b).length) {
                <rk-fact-grid [facts]="basisEntries(b)" [columns]="1" />
              } @else if (b.basis !== null && b.basis !== undefined) {
                <pre class="basis">{{ json(b.basis) }}</pre>
              } @else {
                <p class="small muted">No basis was recorded for this row.</p>
              }
            }
          </div>
        </rk-split-view>
      }
    </rk-section>
  `,
})
export class DiscoveryStatusPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly resources = RESOURCES;
  readonly adm = ADM;
  readonly ch = CH;
  readonly out = OUT;
  readonly programmes = PROGRAMMES;
  readonly pct = pctText;
  readonly month = monthKey;
  readonly monthName = monthName;
  readonly stamp = utcStamp;
  readonly stampShort = (iso: string | null | undefined) => utcStamp(iso).replace(' UTC', '');
  readonly n = (v: number) => num(v, 0);
  readonly cell = (key: (typeof RESOURCES)[number]['key'], r: DiscoveryQueueStatus['allotted']) =>
    resourceCell(key, resourceValue(r, key));
  readonly used = usedPct;
  readonly json = (v: unknown) => JSON.stringify(v, null, 2);
  /** A ready panel for the stale bar alone. */
  readonly readyState: PanelState<unknown> = { status: 'ready', data: null, message: null };

  period = '';
  asOf = '';
  private urlKey = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly status = signal<PanelState<DiscoveryStatus>>(LOADING);
  readonly budgets = signal<PanelState<DiscoveryQueueBudget[]>>(LOADING);
  readonly basisOf = signal<DiscoveryQueueBudget | null>(null);
  private sentBudgets: { period: string | null; asOf: string | null } = {
    period: null,
    asOf: null,
  };

  readonly statusPanel = computed(() =>
    this.status().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.status(),
  );
  readonly s = computed(() => (this.status().status === 'ready' ? this.status().data : null));
  readonly budgetRows = computed(() =>
    this.budgets().status === 'ready' ? (this.budgets().data ?? []) : [],
  );

  readonly modeChip = computed<RkState>(() => {
    const s = this.s();
    return {
      tone: s?.mode === 'Report' ? 'warn' : 'info',
      label: s?.mode === 'Report' ? 'Report mode' : 'Enforce',
      hint: modeHint(s?.mode),
    };
  });
  readonly switchChip = computed<RkState>(() => {
    const s = this.s();
    if (!s) return { tone: 'neutral', label: 'Unknown' };
    if (s.enabled && s.platformEnabled) return { tone: 'ok', label: 'On' };
    return { tone: 'warn', label: s.platformEnabled ? 'Off (organisation)' : 'Off (platform)' };
  });

  readonly facts = computed<RkFact[]>(() => {
    const s = this.s();
    if (!s) return [];
    const onOff = (v: boolean): RkState =>
      v ? { tone: 'ok', label: 'On' } : { tone: 'warn', label: 'Off' };
    return [
      {
        label: 'Queues',
        value: s.enabled && s.platformEnabled ? 'On' : 'Off',
        state: onOff(s.enabled && s.platformEnabled),
        testId: 'dq-switch',
      },
      {
        label: 'Platform switch',
        value: s.platformEnabled ? 'On' : 'Off',
        state: onOff(s.platformEnabled),
      },
      { label: 'Organisation switch', value: s.enabled ? 'On' : 'Off', state: onOff(s.enabled) },
      { label: 'Mode', value: s.mode, aside: modeHint(s.mode), testId: 'dq-mode' },
      { label: 'Source', value: s.source, mono: true },
      { label: 'Policy version', value: `v${s.policyVersion}` },
      {
        label: 'Month window (UTC)',
        value: utcStamp(s.periodStartUtc, false),
        aside: 'start of the month; the month to date',
      },
      {
        label: 'Shares',
        value: `Explore ${pctText(s.shares.explore)} · Challenge ${pctText(s.shares.challenge)} · Revisit ${pctText(s.shares.revisit)}`,
        route: PROGRAMMES,
        hint: 'Of the monthly budget. Changed on the RI programmes page (intel.mandate).',
        testId: 'dq-shares',
      },
      {
        label: 'Monthly budget',
        value: resourceSentence(s.monthlyBudget),
        wide: true,
        testId: 'dq-monthly',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.s();
    if (!s) return [];
    const q = s.queues;
    const allotted = sumResources(q.map((x) => x.allotted));
    const charged = sumResources(q.map((x) => x.charged));
    const reserved = sumResources(q.map((x) => x.openReserved));
    const exhausted = q.filter((x) => exhaustedResources(x.headroom).length > 0);
    const out: RkKpi[] = RESOURCES.map((d) => ({
      label: `${d.label} used`,
      value: usedPct(charged, allotted, d.key),
      caption: `${resourceCell(d.key, charged[d.key])} charged of ${resourceCell(d.key, allotted[d.key])} allotted`,
      testId: `dq-kpi-${d.key}`,
    }));
    out.push(
      {
        label: 'Open reservations',
        value: resourceFigure('computeSeconds', reserved.computeSeconds),
        caption: 'compute held for open investigations',
      },
      {
        label: 'Open investigations',
        value: num(
          q.reduce((a, x) => a + (x.openInvestigations ?? 0), 0),
          0,
        ),
        caption: `over the ${q.length} queues`,
      },
      {
        label: 'Queues exhausted',
        value: ofTotal(exhausted.length, q.length),
        tone: exhausted.length ? 'warn' : undefined,
        caption: exhausted.length
          ? exhausted.map((x) => x.queue).join(', ') + ': no headroom for a resource'
          : 'every queue has headroom',
        testId: 'dq-kpi-exhausted',
      },
    );
    return out;
  });

  readonly budgetScope = computed(() => {
    const b = this.sentBudgets;
    this.budgets();
    return `${b.period ? `${b.period} · ` : 'Every month · '}${b.asOf ? `as known at ${utcStamp(b.asOf)}` : 'as known now'} · a policy change writes new rows; the old allotment stays readable as of its time.`;
  });

  ngOnInit(): void {
    const qm = this.route.queryParamMap as Observable<ParamMap> | undefined;
    if (qm) {
      const sub = qm.subscribe((m) => this.fromUrl(m));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    } else this.fromUrl(this.route.snapshot.queryParamMap);
    this.loadStatus();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  private fromUrl(m: ParamMap): void {
    const key = queryKey(m, KEYS);
    if (key === this.urlKey) return;
    this.urlKey = key;
    this.period = m.get('period') ?? '';
    this.asOf = asOfInput(m.get('asOf'));
    this.loadBudgets();
  }

  exhaustedOf(q: DiscoveryQueueStatus): string[] {
    return exhaustedResources(q.headroom);
  }

  /** A later policy version of the same month × queue among the rows shown. */
  supersededBy(b: DiscoveryQueueBudget): number | null {
    const later = this.budgetRows().filter(
      (o) =>
        o.queue === b.queue &&
        monthKey(o.periodStartUtc) === monthKey(b.periodStartUtc) &&
        o.policyVersion > b.policyVersion,
    );
    return later.length ? Math.max(...later.map((o) => o.policyVersion)) : null;
  }

  basisFacts(b: DiscoveryQueueBudget): RkFact[] {
    return [
      { label: 'Budget row', value: `#${b.id}`, mono: true },
      { label: 'Share', value: pctText(b.share) },
      { label: 'Allotted', value: resourceSentence(b.allotted) },
      { label: 'Known', value: utcStamp(b.knownAtUtc) },
    ];
  }

  basisEntries(b: DiscoveryQueueBudget): RkFact[] {
    const v = b.basis;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => ({
      label: k,
      value:
        x === null || x === undefined
          ? null
          : typeof x === 'object'
            ? JSON.stringify(x)
            : String(x),
      mono: typeof x === 'object' && x !== null,
    }));
  }

  /** Refresh: both reads, keeping what is on screen while they run. */
  load(quiet = false): void {
    this.loadStatus(quiet);
    this.loadBudgets(quiet);
  }

  private loadStatus(quiet = false): void {
    const keep = quiet && this.status().status === 'ready';
    this.loading.set(true);
    if (!keep) this.status.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the discovery status.');
        if (keep && next.status !== 'ready' && next.status !== 'empty') {
          this.stale.set(next.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.status.set(next);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<DiscoveryStatus>(e, 'Could not load the discovery status.');
        if (keep) {
          this.stale.set(next.message ?? 'Could not load the discovery status.');
          return;
        }
        this.status.set(next);
      },
    });
  }

  /** Apply the budget filter and write it to the URL. */
  applyBudgets(): void {
    const p = this.period.trim();
    if (p && !isMonth(p)) {
      this.problem.set('The month is yyyy-MM.');
      return;
    }
    const q = cleanQuery({ period: p, asOf: asOfIso(this.asOf) });
    this.urlKey = keyOf(q, KEYS);
    void this.router.navigate([], { queryParams: q, replaceUrl: true });
    this.loadBudgets();
  }

  loadBudgets(quiet = false): void {
    const p = this.period.trim();
    if (p && !isMonth(p)) {
      this.problem.set('The month is yyyy-MM.');
      return;
    }
    this.problem.set(null);
    const keep = quiet && this.budgets().status === 'ready';
    this.sentBudgets = { period: p || null, asOf: asOfIso(this.asOf) };
    if (!keep) {
      // A new filter is a new answer: show that it is loading (stale rows would read as the filtered result).
      this.basisOf.set(null);
      this.budgets.set(LOADING);
    }
    this.api.budgets(this.sentBudgets).subscribe({
      next: (r) => {
        const next = envelopeState(r, 'The engine refused the budget rows.');
        if (keep && next.status !== 'ready' && next.status !== 'empty') {
          this.stale.set(next.message ?? 'The engine did not answer.');
          return;
        }
        this.budgets.set(next);
      },
      error: (e) => {
        const next = failureState<DiscoveryQueueBudget[]>(e, 'Could not load the budget rows.');
        if (keep) {
          this.stale.set(next.message ?? 'Could not load the budget rows.');
          return;
        }
        this.budgets.set(next);
      },
    });
  }
}
