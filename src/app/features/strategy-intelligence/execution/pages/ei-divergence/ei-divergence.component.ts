import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc, utcDate } from '@features/portfolio-intelligence/model/pi-logic';

import {
  EiDecompositionComponent,
  type DecompositionInput,
} from '../../components/ei-decomposition/ei-decomposition.component';
import { EiRouteCardComponent } from '../../components/ei-route-card/ei-route-card.component';
import {
  EXECUTION_AREA,
  delayText,
  divergenceDocument,
  evidenceOf,
  stringsOf,
  routeAbsence,
} from '../../model/execution-logic';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { ExecutionDivergenceDetail } from '../../types/execution.types';

/**
 * One divergence analysis (`GET divergences/{id}`, smx.read): the decomposition with its materiality evidence (excess,
 * comparable fills and sessions against their bars), the exact reconciliation, the hypothetical rates, the evidence (the
 * chains, cost model keys, median latency against the assumed one) and its route to research (the RI question).
 */
@Component({
  selector: 'app-ei-divergence',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    EiDecompositionComponent,
    EiRouteCardComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Divergence #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a [routerLink]="[area, 'divergences']">All divergences</a></p>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No such divergence." />
    @if (state().data; as d) {
      @let v = d.divergence;
      <section class="panel" aria-labelledby="ei-dd-h" data-testid="ei-dd-summary">
        <h3 id="ei-dd-h">
          Strategy #{{ v.strategyId }} · {{ v.symbol }} ({{ v.isPaperAccount ? 'paper' : 'live' }})
        </h3>
        <dl class="kv">
          <dt>Window (UTC)</dt>
          <dd>{{ date(v.windowFromUtc) }} – {{ date(v.windowToUtc) }}</dd>
          <dt>Decisions · comparable fills · sessions</dt>
          <dd>{{ v.decisions }} · {{ v.fills }} · {{ v.sessions }}</dd>
          <dt>Rejections · partial fills</dt>
          <dd>{{ v.rejections }} · {{ v.partialFills }}</dd>
          <dt>Latency</dt>
          <dd>
            median decision → submission {{ delay(evidence().medianDecisionToSubmitMs) }} · assumed
            {{
              evidence().assumedLatencyMs !== null ? evidence().assumedLatencyMs + ' ms' : 'unknown'
            }}
          </dd>
          <dt>Cost models</dt>
          <dd>{{ evidence().costModelKeys.join(', ') || 'none recorded' }}</dd>
          <dt>Known</dt>
          <dd>{{ utc(v.knownAtUtc) }} · analyser v{{ v.analyzerVersion }}</dd>
        </dl>
        <p class="small">
          <a
            [routerLink]="[area, 'strategy']"
            [queryParams]="{ strategyId: v.strategyId, symbol: v.symbol, paper: v.isPaperAccount }"
            >Decompose this strategy now</a
          >
          ·
          <a
            [routerLink]="[area, 'chains']"
            [queryParams]="{ strategyId: v.strategyId, symbol: v.symbol }"
            >its execution chains</a
          >
        </p>
      </section>

      <app-ei-decomposition [data]="input()!" />

      @if (evidence().chainOrderIds.length || evidence().chainIds.length) {
        <details class="panel" open data-testid="ei-dd-chains">
          <summary>
            The evidence:
            {{ evidence().chainOrderIds.length || evidence().chainIds.length }} chain(s) analysed
          </summary>
          @if (evidence().chainOrderIds.length) {
            <p class="small">Comparable fills, by order:</p>
            <ul class="plain row" data-testid="ei-dd-chain-orders">
              @for (o of evidence().chainOrderIds; track o) {
                <li>
                  <a
                    [routerLink]="[area, 'chains', o]"
                    [queryParams]="{ asOf: d.divergence.knownAtUtc }"
                    >order #{{ o }}</a
                  >
                </li>
              }
            </ul>
          }
          @if (evidence().chainIds.length) {
            <p class="small">Chain revisions as the analysis read them:</p>
            <ul class="plain row" data-testid="ei-dd-chain-revisions">
              @for (c of evidence().chainIds; track c) {
                <li>
                  <a
                    [routerLink]="[area, 'chains', 'by-id', c]"
                    [queryParams]="{ asOf: d.divergence.knownAtUtc }"
                    >revision #{{ c }}</a
                  >
                </li>
              }
            </ul>
          }
        </details>
      }

      <section class="panel" aria-labelledby="ei-dd-r-h" data-testid="ei-dd-route">
        <h3 id="ei-dd-r-h">Route to research</h3>
        @if (d.route; as r) {
          <app-ei-route-card [route]="r" />
        } @else if (absence(); as a) {
          <p
            class="small"
            [class.warn]="a.kind === 'hidden'"
            [attr.data-testid]="'ei-dd-route-' + a.kind"
          >
            {{ a.text }}
          </p>
        }
      </section>
    }
  `,
})
export class EiDivergencePageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute);
  readonly area = EXECUTION_AREA;
  readonly utc = utc;
  readonly date = utcDate;
  readonly delay = delayText;
  readonly id = signal('');
  readonly state = signal<PanelState<ExecutionDivergenceDetail>>(IDLE);
  readonly loading = signal(false);
  readonly absence = computed(() => {
    const d = this.state().data;
    return d ? routeAbsence(d.divergence, d.route) : null;
  });
  readonly evidence = computed(() => {
    const d = this.state().data?.divergence;
    return d
      ? evidenceOf(d)
      : {
          chainIds: [],
          chainOrderIds: [],
          costModelKeys: [],
          fills: null,
          comparableFills: null,
          medianDecisionToSubmitMs: null,
          assumedLatencyMs: null,
          thresholds: null,
        };
  });
  readonly input = computed<DecompositionInput | null>(() => {
    const v = this.state().data?.divergence;
    if (!v) return null;
    const doc = divergenceDocument(v);
    return {
      classification: String(v.classification),
      dominant: v.dominantComponent ? String(v.dominantComponent) : null,
      material: v.material,
      persistent: v.persistent,
      excessRatio: v.excessRatio,
      comparableFills: v.fills,
      sessions: v.sessions,
      decisions: v.decisions,
      realisedCostPerFill: v.realisedCostPerFill,
      assumedCostPerFill: v.assumedCostPerFill,
      components: doc.components,
      rates: doc.rates,
      feedFlaggedExcessShare: doc.feedFlaggedExcessShare,
      exactlyReconciled: doc.exactlyReconciled,
      reason: v.reason,
      limitations: stringsOf(v.limitations),
      thresholds: this.evidence().thresholds,
    };
  });

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
  }

  load(): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such divergence id.' });
      return;
    }
    this.loading.set(true);
    this.state.set(LOADING);
    this.api.divergence(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The divergence could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The divergence could not be read.'));
      },
    });
  }
}
