import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc, utcDate } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  EiDecompositionComponent,
  type DecompositionInput,
} from '../../components/ei-decomposition/ei-decomposition.component';
import {
  CLASS_LABEL,
  CLASS_TONE,
  EXECUTION_AREA,
  RI_INVESTIGATION,
  barsOf,
  delayText,
  pctText,
} from '../../model/execution-logic';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { DivergenceAnalysis, ExecutionHealthInput } from '../../types/execution.types';

/**
 * A strategy's execution (FR-X19 / FR-X20): the decomposition computed NOW from the stored chains of a window
 * (`GET strategies/{id}/decomposition`, writes nothing) — spread + delay + slippage + commission realised against assumed,
 * re-added exactly, materiality against its bars, rejection / partial-fill rates kept apart as hypothetical — and the
 * strategy-health input (`GET strategies/{id}/health-input`): the newest divergence per symbol / mode with its route.
 * Both smx.read. `?strategyId=&symbol=&paper=` deep-links it.
 */
@Component({
  selector: 'app-ei-strategy',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, EiDecompositionComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Strategy decomposition</h2>
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Choose a strategy and window">
      <label>
        Strategy id
        <input
          class="input"
          name="strategy"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="ei-st-strategy"
        />
      </label>
      <label>
        Symbol
        <input
          class="input"
          name="symbol"
          maxlength="20"
          [(ngModel)]="symbol"
          data-testid="ei-st-symbol"
        />
      </label>
      <label class="check">
        <input type="checkbox" name="paper" [(ngModel)]="paper" data-testid="ei-st-paper" />
        Paper accounts
      </label>
      <label>
        From (UTC)
        <input class="input" type="datetime-local" name="from" [(ngModel)]="from" />
      </label>
      <label>
        To (UTC)
        <input class="input" type="datetime-local" name="to" [(ngModel)]="to" />
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asOf" [(ngModel)]="asOf" />
      </label>
      <button type="submit" class="btn btn-sm btn-primary" data-testid="ei-st-load">
        Decompose
      </button>
    </form>
    @for (p of problems(); track p) {
      <p class="small bad" role="alert">{{ p }}</p>
    }
    <p class="small muted" role="note">
      Computed now from the stored chains; nothing is written. Default window: the last 60 days.
    </p>

    <section aria-labelledby="ei-st-dec-h">
      <h3 id="ei-st-dec-h" class="sr-only">Decomposition</h3>
      @if (analysis().status === 'idle') {
        <p class="small" data-testid="ei-st-idle">
          Choose a strategy and a symbol, then Decompose.
        </p>
      }
      <app-rs-panel-state [state]="analysis()" (retry)="load()" />
      @if (analysis().data; as a) {
        <p class="small" data-testid="ei-st-window">
          #{{ a.strategyId }} · {{ a.symbol }} ({{ a.isPaperAccount ? 'paper' : 'live' }}) ·
          {{ date(a.windowFromUtc) }} – {{ date(a.windowToUtc) }} · {{ a.fills }} fill(s),
          {{ a.comparableFills }} comparable · median decision → submission
          {{ delay(a.medianDecisionToSubmitMs) }} (assumed
          {{ a.assumedLatencyMs !== null ? a.assumedLatencyMs + ' ms' : 'unknown' }}) ·
          <a
            [routerLink]="[area, 'chains']"
            [queryParams]="{ strategyId: a.strategyId, symbol: a.symbol }"
            >the chains</a
          >
        </p>
        <app-ei-decomposition [data]="input()!" />
      }
    </section>

    <section class="panel" aria-labelledby="ei-st-h-h" data-testid="ei-st-health">
      <h3 id="ei-st-h-h">Strategy-health input</h3>
      <p class="small muted">
        What execution intelligence tells the strategy's health review. It never pauses, retires or
        sizes anything.
      </p>
      <app-rs-panel-state
        [state]="health()"
        (retry)="load()"
        emptyText="No divergence analysis for this strategy yet."
      />
      @if (health().data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Strategy-health input">
          <table class="tbl" data-testid="ei-st-health-table">
            <caption class="sr-only">
              The newest divergence per symbol and mode
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Class</th>
                <th scope="col">Excess</th>
                <th scope="col">Signal</th>
                <th scope="col">Divergence · route</th>
                <th scope="col">Known (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (h of health().data!; track h.divergenceId) {
                <tr [attr.data-testid]="'ei-st-health-' + h.divergenceId">
                  <td>
                    {{ h.symbol }}
                    <span class="small muted">{{ h.isPaperAccount ? 'paper' : 'live' }}</span>
                  </td>
                  <td>
                    <span
                      class="pill"
                      [class]="'pill tone-' + (tone[h.classification] ?? 'muted')"
                      >{{ label[h.classification] ?? h.classification }}</span
                    >
                  </td>
                  <td>{{ pct(h.excessRatio) }}{{ h.dominant ? ' · ' + h.dominant : '' }}</td>
                  <td>
                    @if (h.executionDeterioration) {
                      <span class="pill tone-warn">execution deterioration</span>
                    } @else if (h.brokenInput) {
                      <span class="pill tone-bad"
                        >broken input — not evidence against the strategy</span
                      >
                    } @else {
                      —
                    }
                  </td>
                  <td>
                    <a [routerLink]="[area, 'divergences', h.divergenceId]"
                      >#{{ h.divergenceId }}</a
                    >
                    @if (h.routeId) {
                      · route #{{ h.routeId }} {{ h.routeState ?? '' }}
                    }
                    @if (h.investigationId) {
                      ·
                      <a [routerLink]="[investigation, h.investigationId]"
                        >investigation #{{ h.investigationId }}</a
                      >
                    }
                  </td>
                  <td>{{ utc(h.knownAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class EiStrategyPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly area = EXECUTION_AREA;
  readonly investigation = RI_INVESTIGATION;
  readonly tone = CLASS_TONE;
  readonly label = CLASS_LABEL;
  readonly pct = pctText;
  readonly utc = utc;
  readonly date = utcDate;
  readonly delay = delayText;
  strategy = '';
  symbol = '';
  paper = false;
  from = '';
  to = '';
  asOf = '';
  readonly problems = signal<string[]>([]);
  readonly analysis = signal<PanelState<DivergenceAnalysis>>(IDLE);
  readonly health = signal<PanelState<ExecutionHealthInput[]>>(IDLE);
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
    };
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.symbol = q?.get('symbol') ?? '';
    this.paper = q?.get('paper') === 'true';
    if (this.strategy && this.symbol) this.load();
  }

  load(): void {
    const p: string[] = [];
    const strategyId = positiveId(this.strategy.trim());
    if (strategyId === null) p.push('The strategy id is a positive whole number.');
    if (!this.symbol.trim()) p.push('symbol is required.');
    const f = asOfIso(this.from);
    const t = asOfIso(this.to);
    if (f && t && f >= t) p.push('from must precede to.');
    this.problems.set(p);
    if (p.length || strategyId === null) return;
    this.analysis.set(LOADING);
    this.health.set(LOADING);
    const asOf = asOfIso(this.asOf);
    this.api
      .decomposition(strategyId, {
        symbol: this.symbol.trim().toUpperCase(),
        paper: this.paper,
        from: f,
        to: t,
        asOf,
      })
      .subscribe({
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
