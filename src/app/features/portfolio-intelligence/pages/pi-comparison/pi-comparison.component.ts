import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  duration,
  num,
  shortSha,
  utcStamp,
  verdictState,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiAlternativesComponent } from '../../components/pi-alternatives/pi-alternatives.component';
import { PiP2EvidenceComponent } from '../../components/pi-p2-evidence/pi-p2-evidence.component';
import { PiAttributionComponent } from '../../components/pi-attribution/pi-attribution.component';
import { PiComparisonAuthorComponent } from '../../components/pi-comparison-author/pi-comparison-author.component';
import { PiDivergenceComponent } from '../../components/pi-divergence/pi-divergence.component';
import { PiStateComponent, type PiStateLike } from '../../components/pi-state/pi-state.component';
import { PiStatisticsListComponent } from '../../components/pi-statistics-list/pi-statistics-list.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  STATUS_TONE,
  VERDICT_TONE,
  alternativeRows,
  bestVsKeep,
  comparisonTitle,
  decisionOf,
  nextObservationText,
  verdictText,
  freshnessOf,
  isTerminal,
  parseJson,
  subjectIdsOf,
  uncertaintyFor,
  uncertaintyOf,
  unreconstructableOf,
} from '../../model/pi-compare';
import { positiveId, signedMoney, utc } from '../../model/pi-logic';
import { piAccountRoute, tradingRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';
import { CiBacklinkComponent } from '@features/strategy-intelligence/investigations/components/ci-backlink/ci-backlink.component';

type View = 'alternatives' | 'evidence' | 'divergence' | 'attribution';
const VIEW_KEYS: readonly View[] = ['alternatives', 'evidence', 'divergence', 'attribution'];
const VIEWS: { key: View; label: string }[] = [
  { key: 'alternatives', label: 'Alternatives' },
  { key: 'evidence', label: 'Frozen start & account bridge' },
  { key: 'divergence', label: 'First divergence' },
  { key: 'attribution', label: 'Attribution' },
];
export const COMPARISON_POLL_MS = 10_000;

/**
 * One comparison (PI-2, plan §3.3), verdict first (research kit): the answer — disposition, per-alternative verdicts,
 * claims, a deferred comparison's next observation — then the figures (best Δ vs Keep with its interval, Δ drawdown,
 * trials, evidence, window) and the views; provenance (frozen start, simulator, cost model, freshness, what cannot be
 * reconstructed, policy and reproduction) sits in the rail. The frozen start, the simulator, the cost model (labelled when it is not the
 * account's), freshness and the evidence label, the deterministic decision (Keep or Defer at P1 — nothing is applied),
 * what cannot be reconstructed, and three views: alternatives side by side, the first-divergence inspector and
 * attribution. A queued / running comparison refreshes itself (push, else every 10 s) until it ends. Until the engine
 * serves comparisons the page says so and re-probes on its own.
 */
@Component({
  selector: 'app-pi-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkSectionComponent,
    PiStateComponent,
    PiAlternativesComponent,
    PiDivergenceComponent,
    PiAttributionComponent,
    PiP2EvidenceComponent,
    PiComparisonAuthorComponent,
    PiStatisticsListComponent,
    CiBacklinkComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      :host {
        display: block;
      }
      .verdict {
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 13px;
      }
      .verdict__head {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px 10px;
        margin: 0;
      }
      .verdict__head strong {
        font-size: 15px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        list-style: none;
        margin: 0;
        padding: 0;
        align-items: center;
      }
      .chips li {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12.5px;
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
      .list li + li {
        margin-top: 3px;
      }
      .tabs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 2px;
        padding: 3px;
        margin: 0 0 10px;
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
        border-radius: 10px;
        max-width: 100%;
      }
      .tabs button {
        border: 0;
        background: transparent;
        padding: 4px 10px;
        border-radius: 7px;
        font: inherit;
        font-size: 12.5px;
        color: var(--text-secondary);
        cursor: pointer;
      }
      .tabs button:hover {
        color: var(--text-primary);
        background: var(--rk-surface-hover);
      }
      .tabs button[aria-selected='true'] {
        color: var(--text-primary);
        background: var(--rk-surface);
        box-shadow:
          0 1px 2px rgba(0, 0, 0, 0.08),
          0 0 0 1px var(--rk-hairline);
        font-weight: 600;
      }
      .rail-block {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12.5px;
      }
      .rail-block a {
        overflow-wrap: anywhere;
      }
      .hints {
        margin: 0;
        padding-left: 1rem;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      details > summary {
        cursor: pointer;
        font-size: 12.5px;
        font-weight: 600;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <app-pi-state [state]="invalidState" data-testid="pi-cmp-invalid">
        <a routerLink="/portfolio-intelligence">Back to the accounts</a>
      </app-pi-state>
    } @else if (c(); as c) {
      <rk-page-shell
        [title]="title()"
        [eyebrow]="eyebrow()"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="The answer in figures"
        [asOf]="readAt()"
        [source]="source()"
        [rail]="true"
        railLabel="Related records and provenance"
        lede="Replayed by the comparison worker from one frozen start; nothing here is applied to an account — the verdict is for an optional observer."
        testId="pi-cmp-page"
        titleTestId="pi-cmp-title"
      >
        <ng-container rkStatus>
          @if (decision(); as d) {
            <rk-chip [state]="dispositionState()" data-testid="pi-cmp-disposition" />
          }
          <rk-chip [tone]="statusTone()" [label]="c.status" data-testid="pi-cmp-status" />
          @if (c.invalidatedAtUtc) {
            <rk-chip tone="warn" label="Stale" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>

        <div class="pi-stack">
          @if (decision(); as d) {
            <rk-section
              title="Verdict"
              [level]="3"
              [tone]="d.disposition === 'Keep' ? 'info' : 'warn'"
              hint="The deterministic decision: Keep or Defer at P1. A shadow candidate is studied, never applied."
              testId="pi-cmp-verdict"
            >
              <div class="verdict">
                <p class="verdict__head" data-testid="pi-cmp-decision">
                  <strong>Decision: {{ d.disposition }}</strong>
                  <span>— {{ d.summary }}</span>
                  @if (d.shadowCandidate) {
                    <span class="small"
                      >· shadow candidate: {{ d.shadowCandidate }} (does not establish a durable
                      advantage)</span
                    >
                  }
                </p>
                @if (d.alternatives?.length) {
                  <ul
                    class="chips"
                    data-testid="pi-cmp-verdicts"
                    aria-label="Verdict per alternative"
                  >
                    @for (j of d.alternatives; track j.ordinal) {
                      <li>
                        {{ j.label }}
                        <rk-chip
                          [tone]="chipTone(verdictTone[j.verdict])"
                          [label]="verdictText(j.verdict)"
                          size="sm"
                        />
                      </li>
                    }
                  </ul>
                }
                @if (d.nextObservation; as n) {
                  <div
                    class="notice notice--warn"
                    role="status"
                    data-testid="pi-cmp-deferred-evidence"
                  >
                    <span>
                      <strong>Deferred for want of evidence.</strong> No alternative has the
                      independent episodes a verdict needs. Smallest useful next observation ({{
                        n.alternative
                      }}): {{ n.what }}
                      <span class="small">— {{ nextText(n) }}</span>
                    </span>
                  </div>
                }
                @if (d.insufficientEvidence?.length) {
                  <ul class="list" data-testid="pi-cmp-insufficient">
                    @for (n of d.insufficientEvidence; track n.alternative) {
                      <li>
                        <rk-chip tone="warn" label="insufficient evidence" size="sm" />
                        <strong>{{ n.alternative }}</strong> — {{ nextText(n) }}
                      </li>
                    }
                  </ul>
                }
                @if (d.claims?.length) {
                  <ul class="list" data-testid="pi-cmp-claims">
                    @for (cl of d.claims; track $index) {
                      <li>
                        <rk-chip
                          [tone]="cl.stands ? 'ok' : 'bad'"
                          [label]="cl.stands ? 'stands' : 'does not stand'"
                          size="sm"
                        />
                        {{ cl.claim }} ({{ cl.alternative }}) — {{ cl.reason }}
                      </li>
                    }
                  </ul>
                }
                @if (d.reasons?.length) {
                  <details>
                    <summary>Why ({{ d.reasons!.length }} reasons from the engine)</summary>
                    <ul class="list">
                      @for (r of d.reasons; track $index) {
                        <li>{{ r }}</li>
                      }
                    </ul>
                  </details>
                }
                @if (d.withdrawnConclusions?.length) {
                  <p class="notice notice--bad small" role="status">
                    Withdrawn: {{ d.withdrawnConclusions!.join('; ') }}
                    @if (d.firstUnavailableObservation; as v) {
                      — first observation used before it was available: {{ v.field }} of
                      <code>{{ v.opportunityId }}</code> at {{ utc(v.decisionAtUtc) }} (available
                      {{ utc(v.availableAtUtc) }}).
                    }
                  </p>
                }
                <app-pi-comparison-author [comparison]="c" part="notices" />
              </div>
            </rk-section>
          } @else {
            <app-pi-comparison-author [comparison]="c" part="notices" />
          }
          @if (c.failureReason) {
            <p class="notice notice--bad small" role="alert" data-testid="pi-cmp-failure">
              {{ c.failureReason }}
            </p>
          }

          @if (c.alternatives.length) {
            <div>
              <div
                class="tabs"
                role="tablist"
                aria-label="Comparison view"
                (keydown)="onTabKey($event)"
              >
                @for (v of views; track v.key) {
                  <button
                    type="button"
                    role="tab"
                    [id]="'pi-cmp-tab-' + v.key"
                    [attr.aria-selected]="view() === v.key"
                    [attr.aria-controls]="'pi-cmp-panel'"
                    [attr.tabindex]="view() === v.key ? 0 : -1"
                    (click)="pick(v.key)"
                    [attr.data-testid]="'pi-cmp-view-' + v.key"
                  >
                    {{ v.label }}
                  </button>
                }
              </div>
              <div
                id="pi-cmp-panel"
                role="tabpanel"
                [attr.aria-labelledby]="'pi-cmp-tab-' + view()"
              >
                @switch (view()) {
                  @case ('alternatives') {
                    <app-pi-alternatives [comparison]="c" [currency]="currency()" />
                  }
                  @case ('divergence') {
                    <app-pi-divergence
                      [comparisonId]="c.id"
                      [alternatives]="c.alternatives"
                      [currency]="currency()"
                    />
                  }
                  @case ('attribution') {
                    <app-pi-attribution [comparisonId]="c.id" [currency]="currency()" />
                  }
                  @case ('evidence') {
                    <app-pi-p2-evidence [comparison]="c" [currency]="currency()" />
                  }
                }
              </div>
            </div>
          } @else if (!terminal()) {
            <p class="muted" role="status" data-testid="pi-cmp-running">
              The comparison is {{ c.status.toLowerCase() }} on the research role (queued
              {{ utc(c.queuedAtUtc) }}{{ c.startedAtUtc ? ', started ' + utc(c.startedAtUtc) : ''
              }}{{ c.attempts > 1 ? ', attempt ' + c.attempts : '' }}); this page updates when it
              ends.
            </p>
          }
        </div>

        <ng-container rkRail>
          <!-- UX gaps 2026-12-23: the SX-6 investigations whose evidence cites this comparison (nothing when none / no smx.read). -->
          <ci-backlink [portfolioComparisonId]="c.id" />
          <rk-section title="Related records" [level]="3">
            <div class="rail-block" data-testid="pi-cmp-related">
              @if (c.tradingAccountId) {
                <a [routerLink]="accountRoute(c.tradingAccountId, 'timeline')"
                  >Account #{{ c.tradingAccountId }} · timeline</a
                >
                <a [routerLink]="accountRoute(c.tradingAccountId, 'comparisons')"
                  >This account's comparisons</a
                >
              }
              @if (c.portfolioBacktestRunId) {
                <a [routerLink]="portfolioBacktestRoute(c.portfolioBacktestRunId)"
                  >Portfolio backtest #{{ c.portfolioBacktestRunId }}</a
                >
              }
              @for (sid of subjectIds(); track sid) {
                <a [routerLink]="strategyRoute(sid)">Subject: Strategy #{{ sid }}</a>
              }
              @if (c.policyId) {
                <a
                  [routerLink]="['/portfolio-intelligence/policies', c.policyId]"
                  [queryParams]="{ version: c.policyVersion }"
                  >Policy #{{ c.policyId }} v{{ c.policyVersion }}</a
                >
              }
              <a
                routerLink="/portfolio-intelligence/stress-runs"
                [queryParams]="{ comparisonId: c.id }"
                >Stress runs of this comparison</a
              >
              <a
                routerLink="/portfolio-intelligence/proposals"
                [queryParams]="{ comparisonId: c.id }"
                >Proposals from this comparison</a
              >
              <a
                routerLink="/portfolio-intelligence/decisions"
                [queryParams]="{ comparisonId: c.id }"
                data-testid="pi-cmp-decisions-link"
                >Decisions from this comparison</a
              >
            </div>
          </rk-section>

          <rk-section
            title="Statistics"
            [level]="3"
            hint="What the engine stored for this comparison, newest first."
          >
            <details
              (toggle)="statsOpen.set($any($event.target).open)"
              data-testid="pi-cmp-statistics"
            >
              <summary>Statistics of comparison #{{ c.id }}</summary>
              @if (statsOpen()) {
                <app-pi-statistics-list
                  [comparisonId]="c.id"
                  label="Statistics of this comparison"
                  testId="pi-cmp-statistics-list"
                  linkPrefix="pi-cmp-statistic-"
                  emptyText="No statistic is stored for this comparison yet."
                />
              }
            </details>
          </rk-section>

          @if (hints().length) {
            <rk-section title="What this means" [level]="3">
              <ul class="hints" data-testid="pi-cmp-hints">
                @for (h of hints(); track $index) {
                  <li>{{ h }}</li>
                }
              </ul>
            </rk-section>
          }

          <rk-section title="Provenance" [level]="3" hint="How the comparison was replayed.">
            <div data-testid="pi-cmp-facts-list">
              <rk-fact-grid [facts]="facts()" [columns]="2" />
            </div>
          </rk-section>

          <rk-section title="Policy, diagnosis and reproduction" [level]="3">
            <app-pi-comparison-author [comparison]="c" part="detail" [currency]="currency()" />
          </rk-section>

          @if (unreconstructable().length || freshness()) {
            <rk-section
              title="Limits of the evidence"
              [level]="3"
              [count]="unreconstructable().length"
              countNoun="items that cannot be reconstructed"
            >
              @if (unreconstructable().length) {
                <ul class="list" data-testid="pi-cmp-unreconstructable">
                  @for (u of unreconstructable(); track $index) {
                    <li>
                      @if (u.blocking) {
                        <rk-chip tone="bad" label="blocking" size="sm" />
                      }
                      <strong>{{ u.what }}</strong> — {{ u.why }}
                    </li>
                  }
                </ul>
              }
              @if (freshness(); as f) {
                <details data-testid="pi-cmp-freshness">
                  <summary>
                    Freshness of the history used ({{ f.label ?? 'not labelled' }} ·
                    {{ (f.looks ?? []).length }} looks)
                  </summary>
                  <p class="small">{{ f.note ?? '' }}</p>
                  <ul class="list">
                    @for (l of f.looks ?? []; track $index) {
                      <li>
                        {{ l.symbol }} {{ l.timeframe }} · {{ l.purpose }}:
                        {{ l.allowed ? 'allowed' : 'refused'
                        }}{{ l.reason ? ' — ' + l.reason : '' }}
                      </li>
                    }
                    @for (r of f.reused ?? []; track $index) {
                      <li class="muted">reused: {{ r }}</li>
                    }
                  </ul>
                </details>
              }
            </rk-section>
          }
        </ng-container>
      </rk-page-shell>
    } @else {
      <rk-section title="Comparison #{{ id }}" [level]="2">
        <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
        <app-pi-state
          [state]="state() ?? loadingState"
          shape="kpis"
          unavailableTestId="pi-cmp-unavailable"
          loadingLabel="Loading the comparison…"
          (retry)="load()"
        >
          <a routerLink="/portfolio-intelligence">Back to the accounts</a>
        </app-pi-state>
      </rk-section>
    }
  `,
})
export class PiComparisonPageComponent implements OnInit {
  private readonly api = inject(PiCompareApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly views = VIEWS;
  readonly nextText = nextObservationText;
  readonly verdictTone = VERDICT_TONE;
  readonly verdictText = verdictText;
  readonly utc = utc;
  readonly loadingState = LOADING;
  readonly accountRoute = piAccountRoute;
  readonly strategyRoute = tradingRoute.strategy;
  readonly portfolioBacktestRoute = tradingRoute.portfolioBacktest;
  raw = '';
  id: number | null = null;
  invalidState: PiStateLike = { status: 'notFound', message: null };

  readonly state = signal<PiState<PortfolioComparisonDto> | null>(null);
  readonly loading = signal(false);
  /** When this page last read the comparison (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** The comparison's statistics (`GET statistics/list?comparisonId`) are read once their list is opened. */
  readonly statsOpen = signal(false);
  readonly view = signal<View>('alternatives');
  readonly c = computed(() => {
    const s = this.state();
    return s && s.status === 'ready' ? s.data : null;
  });
  readonly terminal = computed(() => isTerminal(this.c()?.status ?? 'Queued'));
  readonly decision = computed(() => (this.c() ? decisionOf(this.c()!) : null));
  readonly unreconstructable = computed(() => (this.c() ? unreconstructableOf(this.c()!) : []));
  readonly freshness = computed(() => (this.c() ? freshnessOf(this.c()!) : null));
  readonly currency = computed(
    () => parseJson<{ currency?: string }>(this.c()?.startStateJson)?.currency ?? null,
  );
  readonly subjectIds = computed(() => (this.c() ? subjectIdsOf(this.c()!) : []));
  readonly subjects = computed(() => {
    const ids = this.subjectIds();
    return ids.length ? ids.map((s) => `Strategy #${s}`).join(', ') : '—';
  });
  readonly rows = computed(() => (this.c() ? alternativeRows(this.c()!) : []));
  readonly best = computed(() => bestVsKeep(this.rows()));

  readonly title = computed(() =>
    this.c() ? comparisonTitle(this.c()!) : `Comparison #${this.id}`,
  );
  readonly eyebrow = computed(() => {
    const c = this.c();
    if (!c) return null;
    const where = c.tradingAccountId
      ? `Account #${c.tradingAccountId}`
      : c.portfolioBacktestRunId
        ? `Portfolio backtest #${c.portfolioBacktestRunId}`
        : 'no account';
    return `Comparison #${c.id} · ${c.kind === 'WhatDidThisAdd' ? 'What did this add' : 'Explicit alternatives'} · ${where}`;
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const c = this.c();
    const t: RkCrumb[] = [{ label: 'Portfolio Intelligence', route: '/portfolio-intelligence' }];
    if (c?.tradingAccountId)
      t.push({
        kind: 'Account',
        label: `#${c.tradingAccountId}`,
        route: piAccountRoute(c.tradingAccountId, 'comparisons') ?? undefined,
      });
    else if (c?.portfolioBacktestRunId)
      t.push({
        kind: 'Portfolio backtest',
        label: `#${c.portfolioBacktestRunId}`,
        route: tradingRoute.portfolioBacktest(c.portfolioBacktestRunId) ?? undefined,
      });
    t.push({ kind: 'Comparison', label: `#${this.id}` });
    return t;
  });

  /** The disposition as a kit verdict state (Keep reads info — a result, not an error). */
  readonly dispositionState = computed<RkState>(() => {
    const d = this.decision();
    const v = verdictState(d?.disposition);
    return { ...v, label: d ? `Decision: ${d.disposition}` : v.label };
  });
  readonly statusTone = computed<RkTone>(() => this.chipTone(STATUS_TONE[this.c()?.status ?? '']));

  chipTone(t: string | undefined): RkTone {
    return t === 'ok' || t === 'warn' || t === 'bad' || t === 'info' ? t : 'neutral';
  }

  /** The answer in figures — every one derived from the rows the engine sent, with its unit. */
  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.c();
    if (!c) return [];
    const ccy = this.currency() ?? undefined;
    const b = this.best();
    const u = b ? uncertaintyFor(uncertaintyOf(c), b.dto.ordinal) : null;
    const r = u?.paired?.paired?.result;
    const days = Math.round(
      (new Date(c.windowToUtc).getTime() - new Date(c.windowFromUtc).getTime()) / 86_400_000,
    );
    const k: RkKpi[] = [
      {
        label: 'Best Δ net vs Keep',
        value: b ? signedMoney(b.vsKeep?.net) : null,
        unit: ccy,
        caption: b ? b.label : 'no alternative has a difference from Keep',
        tone: b && (b.vsKeep?.net ?? 0) > 0 ? 'ok' : undefined,
        testId: 'pi-cmp-kpi-best',
      },
      {
        label: 'Its daily difference interval',
        value:
          r && r.low !== undefined && r.high !== undefined
            ? `${signedMoney(r.low)} … ${signedMoney(r.high)}`
            : null,
        unit: r && r.low !== undefined ? ccy : undefined,
        caption: r
          ? r.intervalIncludesZero
            ? 'includes zero: not a difference'
            : 'excludes zero'
          : 'no paired interval recorded',
        tone: r?.intervalIncludesZero ? 'warn' : undefined,
      },
      {
        label: 'Its Δ max drawdown',
        value:
          b?.vsKeep?.drawdownPp === null || b?.vsKeep?.drawdownPp === undefined
            ? null
            : `${b.vsKeep.drawdownPp > 0 ? '+' : ''}${b.vsKeep.drawdownPp.toFixed(2)}`,
        unit: 'pp',
        caption: 'percentage points vs Keep (negative = shallower)',
      },
      {
        label: 'Trials in family',
        value: num(c.trialCount),
        unit: c.trialCount === 1 ? 'search' : 'searches',
        caption: c.trialFamilyKey ?? 'no trial family',
      },
      {
        label: 'Evidence',
        value: c.evidenceLabel ?? null,
        caption: `cut-off ${utcStamp(c.informationCutoffUtc, false)}`,
      },
      {
        label: 'Window',
        value: Number.isFinite(days) ? num(days) : null,
        unit: 'days',
        caption: `${utcStamp(c.windowFromUtc, false)} → ${utcStamp(c.windowToUtc, false)} (UTC)`,
      },
    ];
    return k;
  });
  readonly source = computed(() => {
    const c = this.c();
    if (!c) return null;
    return `engine comparison #${c.id}${c.engineVersion ? ' · engine ' + c.engineVersion : ''}${this.currency() ? ' · amounts in ' + this.currency() : ''}`;
  });

  /** Provenance facts (the rail): every field the DTO sends about how the replay was made. */
  readonly facts = computed<RkFact[]>(() => {
    const c = this.c();
    if (!c) return [];
    const foreign = !!c.costModelKey && !c.costModelIsAccounts;
    return [
      { label: 'Entry point', value: c.entryPoint },
      { label: 'Subject', value: this.subjects() },
      {
        label: 'Window (UTC)',
        value: `${utc(c.windowFromUtc)} → ${utc(c.windowToUtc)}`,
        wide: true,
      },
      {
        label: 'Information cut-off',
        value: utc(c.informationCutoffUtc),
        aside: c.evidenceLabel ? 'evidence ' + c.evidenceLabel : undefined,
      },
      {
        label: 'Frozen start',
        value: c.startStateDigest,
        mono: true,
        empty: 'not frozen yet',
        hint: c.startStateDigest ?? undefined,
        wide: true,
      },
      {
        label: 'Cost model',
        value: c.costModelKey,
        mono: true,
        wide: true,
        aside: foreign ? "not the account's own — labelled: cannot back a P3 decision" : undefined,
        testId: 'pi-cmp-cost',
      },
      { label: 'Simulator', value: c.simulator },
      {
        label: 'Objective / rules',
        value: `${c.objectiveVersion ? 'objective v' + c.objectiveVersion : 'objective not stamped'} · ${c.rulesVersion ? 'rules v' + c.rulesVersion : 'no rule set'}`,
      },
      {
        label: 'Trial family',
        value: c.trialFamilyKey,
        mono: true,
        aside: `${c.trialCount} search(es) charged`,
        wide: true,
      },
      {
        label: 'Queued',
        value: utc(c.queuedAtUtc),
        aside: `by ${c.requestedByKind} ${c.requestedById}`,
        wide: true,
      },
      {
        label: 'Started',
        value: c.startedAtUtc ? utc(c.startedAtUtc) : null,
        empty: 'not started',
      },
      {
        label: 'Finished',
        value: c.completedAtUtc ? utc(c.completedAtUtc) : null,
        empty: 'not finished',
        aside: c.elapsedMs !== null ? duration(c.elapsedMs / 1000) : undefined,
      },
      { label: 'Attempts', value: c.attempts },
      { label: 'Engine version', value: c.engineVersion, mono: true },
      ...(c.resultDigest
        ? [
            {
              label: 'Result digest',
              value: shortSha(c.resultDigest),
              mono: true,
              hint: c.resultDigest,
            },
          ]
        : []),
    ];
  });

  /** "What this means" — at most three hints, read only from this comparison. */
  readonly hints = computed<string[]>(() => {
    const c = this.c();
    if (!c) return [];
    const h: string[] = [];
    const b = this.best();
    const r = b ? uncertaintyFor(uncertaintyOf(c), b.dto.ordinal)?.paired?.paired?.result : null;
    if (b && r?.intervalIncludesZero)
      h.push(
        `The best alternative (${b.label}) has a daily-difference interval that includes zero: its lead may be noise.`,
      );
    if (c.costModelKey && !c.costModelIsAccounts)
      h.push("The cost model is not the account's own: this result cannot back a P3 decision.");
    if (c.invalidatedAtUtc)
      h.push('A later policy revision changed a stage this result ran on: it is stale.');
    if (this.unreconstructable().some((u) => u.blocking))
      h.push('Something the decision needs cannot be reconstructed (see Limits of the evidence).');
    h.push('Nothing is applied: a comparison only informs a decision.');
    return h.slice(0, 3);
  });

  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    // Every view is deep-linkable, `evidence` included (it was written to the URL but ignored on reload).
    const v = this.route.snapshot.queryParamMap.get('view');
    if (v && (VIEW_KEYS as readonly string[]).includes(v)) this.view.set(v as View);
    if (this.id === null) {
      this.invalidState = { status: 'notFound', message: `“${this.raw}” is not a comparison id.` };
      return;
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe((t) => {
        if (t.event && t.event.subjectId !== this.id) return;
        if (t.cause === 'poll' && this.terminal() && this.state()?.status !== 'unavailable') return;
        this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state()?.status !== 'ready') this.state.set(LOADING);
    this.api.get(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(piEnvelope(r, 'The engine refused the comparison.'));
        this.readAt.set(new Date().toISOString());
        this.schedule();
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the comparison.'));
        this.schedule();
      },
    });
  }

  pick(v: View): void {
    this.view.set(v);
    void this.router.navigate([], {
      queryParams: { view: v },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Arrow keys move between the view tabs (WAI-ARIA tabs pattern); Home / End jump to the ends. */
  onTabKey(e: KeyboardEvent): void {
    const i = VIEW_KEYS.indexOf(this.view());
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % VIEW_KEYS.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + VIEW_KEYS.length) % VIEW_KEYS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? VIEW_KEYS.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    this.pick(VIEW_KEYS[next]);
    const host = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
      `#pi-cmp-tab-${VIEW_KEYS[next]}`,
    );
    host?.focus();
  }

  /** While queued / running (or not served yet) the page refreshes itself; never while the tab is hidden. */
  private schedule(): void {
    this.clearTimer();
    const s = this.state();
    const waiting =
      s?.status === 'unavailable'
        ? 60_000
        : this.c() && !this.terminal()
          ? COMPARISON_POLL_MS
          : null;
    if (
      waiting === null ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    )
      return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load(true);
    }, waiting);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
