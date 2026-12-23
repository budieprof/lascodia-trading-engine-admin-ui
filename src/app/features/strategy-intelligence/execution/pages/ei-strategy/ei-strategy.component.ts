import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';

import {
  RkChipComponent,
  RkKpiStripComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  ofTotal,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  EiDecompositionComponent,
  type DecompositionInput,
} from '../../components/ei-decomposition/ei-decomposition.component';
import {
  EiSegmentedComponent,
  EiVenueControlComponent,
} from '../../components/ei-controls/ei-controls.component';
import { EXECUTION_AREA, RI_INVESTIGATION, barsOf, pctText } from '../../model/execution-logic';
import {
  chainsLink,
  classState,
  eiStatus,
  msText,
  perFillInUnit,
  routeStateOf,
  unitNumber,
  unitWord,
  venueOf,
  venueOfPaper,
  venueState,
  type EiVenue,
} from '../../model/execution-view';
import { MARKET_LINK_AREA, strategyMarketLinks } from '../../../market/model/market-links';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import type { DivergenceAnalysis, ExecutionHealthInput } from '../../types/execution.types';

const PRESETS = [
  { value: '30', label: '30 days' },
  { value: '60', label: '60 days (default)' },
  { value: '90', label: '90 days' },
  { value: 'custom', label: 'Custom' },
];

const localInput = (iso: string | null): string => {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
};

const EVIDENCE_CAP = 12;

/**
 * A strategy's execution (FR-X19 / FR-X20): the decomposition computed NOW from the stored chains of a window
 * (`GET strategies/{id}/decomposition`, writes nothing) — the verdict reconciled with its bars, the excess bridge in the
 * area's unit, realised vs assumed per component re-added exactly, rejection / partial-fill rates kept apart as
 * hypothetical — and the strategy-health input (`GET strategies/{id}/health-input`): the newest divergence per symbol /
 * mode with its route. Both smx.read. `?strategyId=&symbol=&paper=true&from=&to=&asOf=` deep-links it (paper = true for
 * paper accounts, absent for live: the request shape the engine reads). Test ids `ei-sg-*` (the Status page owns
 * `ei-st-*`).
 */
@Component({
  selector: 'app-ei-strategy',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkKpiStripComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    EiDecompositionComponent,
    EiSegmentedComponent,
    EiVenueControlComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  template: `
    <rk-page-shell
      [title]="title()"
      eyebrow="Strategy decomposition · computed now · writes nothing"
      [lede]="
        analysis().data?.reason ??
        'Does realised execution cost more than the research assumed, by how much per component, and is it material and persistent? Choose a strategy, a symbol and a venue.'
      "
      [rail]="!!analysis().data"
      railLabel="Related records"
    >
      <ng-container rkStatus>
        @if (analysis().data; as a) {
          <rk-chip [state]="cls(a.classification)" />
          <rk-chip [state]="venue$(a.isPaperAccount)" />
        }
      </ng-container>

      <rk-section
        title="What to decompose"
        hint="Computed now from the stored chains; nothing is written."
      >
        <form class="ei-filters" (ngSubmit)="decompose()" aria-label="Choose a strategy and window">
          <label>
            Strategy id
            <input
              class="input id"
              name="strategy"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="ei-sg-strategy"
            />
          </label>
          <label>
            Symbol
            <input
              class="input id"
              name="symbol"
              maxlength="20"
              [(ngModel)]="symbol"
              data-testid="ei-sg-symbol"
            />
          </label>
          <ei-venue-control
            label="Venue"
            [value]="venue"
            [allowBoth]="false"
            testId="ei-sg-paper"
            (changed)="venue = $event"
          />
          <ei-segmented
            label="Window"
            [options]="presets"
            [value]="preset"
            testId="ei-sg-preset"
            (changed)="preset = $event"
          />
          @if (preset === 'custom') {
            <label>
              From (UTC)
              <input class="input" type="datetime-local" name="from" [(ngModel)]="from" />
            </label>
            <label>
              To (UTC)
              <input class="input" type="datetime-local" name="to" [(ngModel)]="to" />
            </label>
          }
          <label>
            As of (UTC)
            <input class="input" type="datetime-local" name="asOf" [(ngModel)]="asOf" />
          </label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="ei-sg-load">
            Decompose
          </button>
        </form>
        @for (p of problems(); track p) {
          <p class="problem" role="alert">{{ p }}</p>
        }
      </rk-section>

      @if (analysis().status === 'idle') {
        <p class="hint" data-testid="ei-sg-idle">Choose a strategy and a symbol, then Decompose.</p>
      }
      @if (analysis().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="6" label="Computing the decomposition…" />
        <rk-skeleton shape="chart" />
      }
      <rk-state
        [status]="analysis().status === 'loading' ? null : st(analysis())"
        [message]="analysis().message"
        permission="smx.read"
        (retry)="load()"
      />
      @if (analysis().data; as a) {
        <div data-testid="ei-sg-window">
          <rk-kpi-strip [kpis]="kpis()" label="The decomposition in figures" />
          <p class="prov">
            computed now (as of {{ asOfShown() }}) · window {{ stamp(a.windowFromUtc, false) }} –
            {{ stamp(a.windowToUtc, false) }} UTC · {{ count(a.decisions) }} decisions · writes
            nothing ·
            <button type="button" class="btn btn-sm btn-ghost" (click)="load()">Recompute</button>
          </p>
        </div>
        <app-ei-decomposition [data]="input()!" />

        <rk-section
          title="Evidence"
          hint="The cost models the chains were priced with, and the comparable fills by order."
        >
          <p class="chips">
            <span class="muted">Cost models:</span>
            @for (k of a.costModelKeys; track k) {
              <rk-chip kind="fact" [mono]="true" [label]="k" />
            } @empty {
              <span class="unknown">none recorded</span>
            }
          </p>
          @if (orderIds().length) {
            <p class="chips" data-testid="ei-sg-evidence-orders">
              <span class="muted">Comparable fills ({{ orderIds().length }}):</span>
              @for (o of shownOrders(); track o) {
                <a class="link" [routerLink]="[area, 'chains', o]">order #{{ o }}</a>
              }
              @if (orderIds().length > cap && !showAll()) {
                <button type="button" class="btn btn-sm btn-ghost" (click)="showAll.set(true)">
                  Show all {{ orderIds().length }}
                </button>
              }
            </p>
          }
        </rk-section>
      }

      <rk-section
        title="Strategy-health input"
        hint="What execution intelligence tells the strategy's health review. It never pauses, retires or sizes anything."
        [flush]="true"
        testId="ei-sg-health"
      >
        <div class="st-pad">
          <rk-state
            [status]="st(health())"
            [message]="health().message"
            emptyText="No divergence analysis for this strategy yet."
            permission="smx.read"
            [compact]="true"
            (retry)="load()"
          />
        </div>
        @if (health().data?.length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Strategy-health input table"
          >
            <table class="rk-table" data-testid="ei-sg-health-table">
              <caption class="sr-only">
                The newest divergence per symbol and venue
              </caption>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Venue</th>
                  <th scope="col">Class</th>
                  <th scope="col" class="num">Excess (%)</th>
                  <th scope="col">Dominant</th>
                  <th scope="col">Signal</th>
                  <th scope="col">Divergence</th>
                  <th scope="col">Route</th>
                  <th scope="col">Research</th>
                  <th scope="col">Known (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (h of health().data!; track h.divergenceId) {
                  <tr [attr.data-testid]="'ei-sg-health-' + h.divergenceId">
                    <td>{{ h.symbol }}</td>
                    <td><rk-chip size="sm" [state]="venue$(h.isPaperAccount)" /></td>
                    <td><rk-chip size="sm" [state]="cls(h.classification)" /></td>
                    <td class="num">{{ pct(h.excessRatio) }}</td>
                    <td>{{ h.dominant ?? '—' }}</td>
                    <td>
                      @if (h.executionDeterioration) {
                        <rk-chip size="sm" tone="warn" label="execution deterioration" />
                      } @else if (h.brokenInput) {
                        <rk-chip
                          size="sm"
                          tone="bad"
                          label="broken input — not evidence against the strategy"
                        />
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>
                      <a
                        class="link"
                        [routerLink]="[area, 'divergences', h.divergenceId]"
                        [attr.data-testid]="'ei-sg-health-link-' + h.divergenceId"
                        >Divergence #{{ h.divergenceId }}</a
                      >
                    </td>
                    <td>
                      @if (h.routeId) {
                        <a
                          class="link"
                          [routerLink]="[area, 'routes']"
                          [queryParams]="{ id: h.routeId, strategyId: h.strategyId }"
                          >Route #{{ h.routeId }}</a
                        >
                        <rk-chip size="sm" [state]="route$(h.routeState)" />
                      } @else {
                        <span class="muted">not routed</span>
                      }
                    </td>
                    <td>
                      @if (h.investigationId) {
                        <a class="link" [routerLink]="[investigation, h.investigationId]"
                          >Investigation #{{ h.investigationId }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>{{ stamp(h.knownAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </rk-section>

      <ng-container rkRail>
        @if (analysis().data; as a) {
          <rk-section title="Related records">
            <ul class="rail-list">
              <li>
                <span class="k">Strategy</span
                ><a class="link" [routerLink]="['/strategies', a.strategyId]"
                  >Strategy #{{ a.strategyId }}</a
                >
              </li>
              <li>
                <span class="k">Dossier</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/dossier/strategies', a.strategyId]"
                  >Strategy dossier (SX-4)</a
                >
              </li>
              <li>
                <span class="k">Investigations</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/investigations/strategies', a.strategyId]"
                  >Stitched timeline (SX-6)</a
                >
              </li>
              <li>
                <span class="k">Chains</span
                ><a class="link" [routerLink]="[area, 'chains']" [queryParams]="chainsParams()"
                  >{{ a.symbol }} {{ a.isPaperAccount ? 'paper' : 'live' }} chains</a
                >
              </li>
              <li>
                <span class="k">Divergences</span
                ><a
                  class="link"
                  [routerLink]="[area, 'divergences']"
                  [queryParams]="{ strategyId: a.strategyId, symbol: a.symbol }"
                  >Stored analyses</a
                >
              </li>
              @if (latestStored(); as l) {
                <li>
                  <span class="k">Latest stored</span
                  ><a class="link" [routerLink]="[area, 'divergences', l]">Divergence #{{ l }}</a>
                </li>
              }
              <li>
                <span class="k">Replay</span
                ><a
                  class="link"
                  [routerLink]="[area, 'replay']"
                  [queryParams]="replayParams()"
                  data-testid="ei-sg-replay-link"
                  >Replay these costs</a
                >
              </li>
              <li>
                <span class="k">Routes</span
                ><a
                  class="link"
                  [routerLink]="[area, 'routes']"
                  [queryParams]="{ strategyId: a.strategyId }"
                  >Routes to research</a
                >
              </li>
              @for (l of marketLinks(); track l.testId) {
                <li>
                  <span class="k">{{ l.kind }}</span><a
                    class="link"
                    [routerLink]="l.route"
                    [queryParams]="l.queryParams"
                    [attr.data-testid]="l.testId"
                    >{{ l.label }}</a
                  >
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="What this means">
            <ul class="hints">
              @for (h of hints(); track $index) {
                <li>{{ h }}</li>
              }
            </ul>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>
  `,
  styles: [
    `
      .st-pad {
        padding: 0 14px;
      }
      .st-pad:empty {
        display: none;
      }
      [data-testid='ei-sg-window'] .prov {
        margin-top: 6px;
      }
    `,
  ],
})
export class EiStrategyPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly prefs = inject(ExecutionPrefsService);
  readonly area = EXECUTION_AREA;
  readonly investigation = RI_INVESTIGATION;
  readonly presets = PRESETS;
  readonly cap = EVIDENCE_CAP;
  readonly cls = classState;
  readonly venue$ = venueState;
  readonly route$ = routeStateOf;
  readonly pct = pctText;
  readonly st = eiStatus;
  strategy = '';
  symbol = '';
  venue: EiVenue = 'live';
  preset = '60';
  from = '';
  to = '';
  asOf = '';
  readonly problems = signal<string[]>([]);
  readonly analysis = signal<PanelState<DivergenceAnalysis>>(IDLE);
  readonly health = signal<PanelState<ExecutionHealthInput[]>>(IDLE);
  readonly showAll = signal(false);
  readonly appliedAsOf = signal<string | null>(null);
  readonly unit = this.prefs.units;
  private readonly auth = inject(AuthService);
  /**
   * Follow-ups 2026-12-23: SX-2 for the decomposed strategy — the regime labels over the analysed window (symbol, from,
   * to), its decline flags and comparisons — at the as-of applied here. Only for a person who can open the market area.
   */
  readonly marketLinks = computed(() => {
    const a = this.analysis().data;
    if (!a || !this.auth.canSeePath(MARKET_LINK_AREA)) return [];
    return strategyMarketLinks(
      {
        strategyId: a.strategyId,
        symbol: a.symbol,
        from: a.windowFromUtc,
        to: a.windowToUtc,
        asOf: this.appliedAsOf(),
      },
      'ei-sg-market',
    );
  });

  readonly title = computed(() => {
    const a = this.analysis().data;
    return a
      ? `Strategy #${a.strategyId} · ${a.symbol} · ${a.isPaperAccount ? 'Paper' : 'Live'}`
      : 'Choose a strategy to decompose';
  });

  readonly input = computed<DecompositionInput | null>(() => {
    const a = this.analysis().data;
    if (!a) return null;
    return {
      classification: String(a.classification),
      dominant: a.dominant ? String(a.dominant) : null,
      material: a.material,
      persistent: a.persistent,
      excessRatio: a.excessRatio,
      excessRatioLower: a.excessRatioLower ?? null,
      excessRatioUpper: a.excessRatioUpper ?? null,
      comparableFills: a.comparableFills,
      sessions: a.sessions,
      decisions: a.decisions,
      realisedCostPerFill: a.realisedCostPerFill,
      assumedCostPerFill: a.assumedCostPerFill,
      components: a.components ?? [],
      rates: a.rates ?? [],
      feedFlaggedExcessShare: a.feedFlaggedExcessShare ?? null,
      exactlyReconciled: a.exactlyReconciled ?? null,
      reason: a.reason,
      limitations: a.limitations ?? [],
      thresholds: barsOf(a.bars),
      routable: a.routable ?? null,
      pipSize: a.pipSize ?? null,
      persistence: a.persistence ?? null,
    };
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.analysis().data;
    if (!a) return [];
    const u = this.unit();
    const r = perFillInUnit(
      a.components ?? [],
      'realised',
      a.realisedCostPerFill,
      u,
      a.pipSize ?? null,
    );
    const as = perFillInUnit(
      a.components ?? [],
      'assumed',
      a.assumedCostPerFill,
      u,
      a.pipSize ?? null,
    );
    const ci =
      a.excessRatioLower != null && a.excessRatioUpper != null
        ? `95 % ${pctText(a.excessRatioLower)} – ${pctText(a.excessRatioUpper)}`
        : undefined;
    return [
      {
        label: 'Excess over the assumption',
        value: pctText(a.excessRatio),
        delta: ci,
        deltaTone: 'neutral',
      },
      {
        label: 'Realised / fill',
        value: unitNumber(r.value, r.unit),
        unit: unitWord(r.unit),
        caption: r.fellBack
          ? `${unitWord(u)} not sent`
          : u === 'price'
            ? undefined
            : 'Σ of the components',
      },
      {
        label: 'Assumed / fill',
        value: unitNumber(as.value, as.unit),
        unit: unitWord(as.unit),
        caption: as.fellBack ? `${unitWord(u)} not sent` : undefined,
      },
      { label: 'Comparable fills', value: ofTotal(a.comparableFills, a.fills), unit: 'fills' },
      {
        label: 'Distinct sessions',
        value: num(a.sessions),
        caption: 'FX trading days, New York 17:00',
      },
      {
        label: 'Decision → submission',
        value: msText(a.medianDecisionToSubmitMs),
        caption: `median · assumed ${a.assumedLatencyMs !== null ? msText(a.assumedLatencyMs) : 'unknown'}`,
      },
    ];
  });

  readonly orderIds = computed(() => this.analysis().data?.chainOrderIds ?? []);
  readonly shownOrders = computed(() =>
    this.showAll() ? this.orderIds() : this.orderIds().slice(0, EVIDENCE_CAP),
  );

  readonly chainsParams = computed(() => {
    const a = this.analysis().data;
    return a ? chainsLink(a.strategyId, a.symbol, venueOfPaper(a.isPaperAccount)) : {};
  });

  readonly replayParams = computed(() => {
    const a = this.analysis().data;
    return a
      ? { strategyId: a.strategyId, symbol: a.symbol, from: a.windowFromUtc, to: a.windowToUtc }
      : {};
  });

  /** The newest stored divergence of the same symbol and venue, from the health input (the engine's newest per mode). */
  readonly latestStored = computed<number | null>(() => {
    const a = this.analysis().data;
    const h = this.health().data ?? [];
    return (
      h.find((x) => a && x.symbol === a.symbol && x.isPaperAccount === a.isPaperAccount)
        ?.divergenceId ?? null
    );
  });

  readonly hints = computed<string[]>(() => {
    const a = this.analysis().data;
    if (!a) return [];
    const out: string[] = [];
    if (a.material && a.persistent)
      out.push(
        `Material and persistent: ${a.dominant ?? 'no single component'} dominates the excess.`,
      );
    else if (!a.persistent)
      out.push('Not persistent yet: the evidence is below the bars this analysis used.');
    if (a.feedFlaggedExcessShare > 0)
      out.push(`${pctText(a.feedFlaggedExcessShare)} of the excess sits on feed-flagged chains.`);
    if (a.routable)
      out.push('Routable: a stored persistent analysis of this class becomes one RI question.');
    return out.slice(0, 3);
  });

  readonly asOfShown = computed(() => {
    const v = this.appliedAsOf();
    return v ? utcStamp(v) : 'now';
  });

  stamp(iso: string | null | undefined, withTime = true): string {
    return iso ? utcStamp(iso, withTime) : 'unknown';
  }

  count(n: number): string {
    return num(n);
  }

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.symbol = q?.get('symbol') ?? '';
    // The request shape the engine reads: paper=true for paper accounts, absent for live.
    this.venue = q?.get('paper') === 'true' ? 'paper' : venueOf(q?.get('venue'), false);
    this.from = localInput(q?.get('from') ?? null);
    this.to = localInput(q?.get('to') ?? null);
    this.asOf = localInput(q?.get('asOf') ?? null);
    if (this.from || this.to) this.preset = 'custom';
    if (this.strategy && this.symbol) this.load();
  }

  decompose(): void {
    this.load(true);
  }

  load(writeUrl = false): void {
    const p: string[] = [];
    const strategyId = positiveId(this.strategy.trim());
    if (strategyId === null) p.push('The strategy id is a positive whole number.');
    if (!this.symbol.trim()) p.push('symbol is required.');
    let f: string | null = null;
    let t: string | null = null;
    if (this.preset === 'custom') {
      f = asOfIso(this.from);
      t = asOfIso(this.to);
      if (f && t && f >= t) p.push('from must precede to.');
    } else if (this.preset !== '60') {
      // 60 days is the engine's own default: send no window. Otherwise from = now − N days, to = now (omitted).
      f = new Date(Date.now() - Number(this.preset) * 86_400_000).toISOString();
    }
    this.problems.set(p);
    if (p.length || strategyId === null) return;
    const asOf = asOfIso(this.asOf);
    this.appliedAsOf.set(asOf);
    const symbol = this.symbol.trim().toUpperCase();
    const paper = this.venue === 'paper';
    if (writeUrl)
      void this.router
        .navigate([], {
          replaceUrl: true,
          queryParams: {
            strategyId,
            symbol,
            paper: paper ? true : null,
            from: this.preset === 'custom' ? f : null,
            to: this.preset === 'custom' ? t : null,
            asOf,
          },
        })
        .catch(() => undefined);
    this.showAll.set(false);
    this.analysis.set(LOADING);
    this.health.set(LOADING);
    this.api.decomposition(strategyId, { symbol, paper, from: f, to: t, asOf }).subscribe({
      next: (r) =>
        this.analysis.set(envelopeState(r, 'The engine refused the decomposition.', () => false)),
      error: (e) => this.analysis.set(failureState(e, 'Could not compute the decomposition.')),
    });
    this.api.healthInput(strategyId, asOf).subscribe({
      next: (r) => this.health.set(envelopeState(r, 'The engine refused the health input.')),
      error: (e) => this.health.set(failureState(e, 'Could not load the health input.')),
    });
  }
}
