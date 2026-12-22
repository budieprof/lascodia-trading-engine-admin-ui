import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  EXECUTION_AREA,
  OUTCOME_TONE,
  chainCostRows,
  chainSumCheck,
  delayRows,
  flagTone,
  hypotheticalOf,
  stageRows,
  stringsOf,
} from '../../model/execution-logic';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { ExecutionChainDetail } from '../../types/execution.types';

/**
 * One order's execution chain (`GET chains/{orderId}?asOf`, smx.read; FR-X18): the six stages, each with its time, prices
 * and the CLOCK it was read on (engine, broker tick received by the engine, EA, broker) — a stage without a time is
 * UNKNOWN, never zero; the delays between them; the realised costs per unit beside the research assumption (a component
 * that does not apply says so, an unknown one is unknown), re-added exactly; the hypothetical part (no actual fill, never a
 * cost); feed / execution flags; every unknown in the engine's words; and the append-only revision history.
 */
@Component({
  selector: 'app-ei-chain',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>
        @if (chainId()) {
          Chain revision #{{ chainId()
          }}{{ state().data ? ' · order #' + state().data!.chain.orderId : '' }}
        } @else {
          Order #{{ orderId() }} execution chain
        }
      </h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a [routerLink]="[area, 'chains']">All execution chains</a>
      @if (asOf) {
        · as of {{ utc(asOf) }}
      }
    </p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No execution chain for this order."
    />
    @if (state().data; as d) {
      @let c = d.chain;
      <section class="panel" aria-labelledby="ei-cd-h" data-testid="ei-cd-summary">
        <h3 id="ei-cd-h">
          {{ c.symbol }} {{ c.side }} · {{ c.executionType }}
          <span
            class="pill"
            [class]="'pill tone-' + (tone[c.outcome] ?? 'muted')"
            data-testid="ei-cd-outcome"
            >{{ c.outcome }}</span
          >
          <span class="pill tone-muted">revision {{ c.revision }}</span>
        </h3>
        <dl class="kv">
          <dt>Strategy</dt>
          <dd>
            @if (c.strategyId) {
              <a
                [routerLink]="[area, 'strategy']"
                [queryParams]="{
                  strategyId: c.strategyId,
                  symbol: c.symbol,
                  paper: c.isPaperAccount,
                }"
                >#{{ c.strategyId }} decomposition</a
              >
            } @else {
              no strategy (manual / venue order)
            }
          </dd>
          <dt>Account</dt>
          <dd>#{{ c.tradingAccountId }} ({{ c.isPaperAccount ? 'paper' : 'live' }})</dd>
          <dt>Lots</dt>
          <dd>
            {{ c.filledLots }} filled of {{ c.requestedLots }} requested · {{ c.fillCount }} deal(s)
            · {{ c.requoteCount }} requote(s)
          </dd>
          @if (c.rejectionReason || c.brokerRetcode !== null) {
            <dt>Broker</dt>
            <dd>
              {{ c.rejectionReason ?? '' }}
              {{ c.brokerRetcode !== null ? '(retcode ' + c.brokerRetcode + ')' : '' }}
            </dd>
          }
          <dt>Opportunity</dt>
          <dd>
            <code>{{ c.opportunityId }}</code>{{
              c.opportunityRecordId ? ' · record #' + c.opportunityRecordId : ''
            }}
          </dd>
          <dt>Research assumption</dt>
          <dd>
            {{ c.costModelKey ?? 'no cost model' }}
            @if (c.evidenceBacktestRunId) {
              · evidence backtest #{{ c.evidenceBacktestRunId }}
            }
            · assumed latency
            {{ c.assumedLatencyMs !== null ? c.assumedLatencyMs + ' ms' : 'unknown' }}
          </dd>
          <dt>Known</dt>
          <dd>{{ utc(c.knownAtUtc) }} · builder v{{ c.builderVersion }}</dd>
        </dl>
        @if (flags().length) {
          <p data-testid="ei-cd-flags">
            @for (f of flags(); track f) {
              <span class="pill" [class]="'pill tone-' + flagTone(f)">{{ f }}</span>
            }
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ei-cd-st-h">
        <h3 id="ei-cd-st-h">Stages</h3>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stages">
          <table class="tbl" data-testid="ei-cd-stages">
            <caption class="sr-only">
              The chain's stages, each with the clock its time was read on
            </caption>
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Time (UTC)</th>
                <th scope="col">Clock</th>
                <th scope="col">Price</th>
                <th scope="col">Quote</th>
                <th scope="col">Quote source</th>
              </tr>
            </thead>
            <tbody>
              @for (s of stages(); track s.stage) {
                <tr [attr.data-testid]="'ei-cd-stage-' + s.stage">
                  <th scope="row">
                    {{ s.label }}
                    @if (s.note) {
                      <div class="small muted">{{ s.note }}</div>
                    }
                  </th>
                  <td>
                    @if (s.known) {
                      {{ utc(s.atUtc) }}
                    } @else {
                      <span class="pill tone-warn">unknown</span>
                    }
                  </td>
                  <td>{{ s.clock }}</td>
                  <td>{{ s.price ?? '—' }}</td>
                  <td class="small">{{ s.quote ?? '—' }}</td>
                  <td class="small">{{ s.source }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <h4>Delays</h4>
        <dl class="kv" data-testid="ei-cd-delays">
          @for (x of delays(); track x.label) {
            <dt>{{ x.label }}</dt>
            <dd [class.muted]="!x.known">{{ x.text }}</dd>
          }
        </dl>
      </section>

      <section class="panel" aria-labelledby="ei-cd-cost-h">
        <h3 id="ei-cd-cost-h">Cost per unit (price units, cost-positive)</h3>
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Cost per unit">
          <table class="tbl" data-testid="ei-cd-costs">
            <caption class="sr-only">
              Realised against the research assumption
            </caption>
            <thead>
              <tr>
                <th scope="col">Component</th>
                <th scope="col">Realised</th>
                <th scope="col">Assumed</th>
                <th scope="col">Excess</th>
              </tr>
            </thead>
            <tbody>
              @for (r of costs(); track r.key) {
                <tr [attr.data-testid]="'ei-cd-cost-' + r.key">
                  <th scope="row">{{ r.label }}</th>
                  <td>{{ r.realised }}</td>
                  <td>{{ r.assumed }}</td>
                  <td>{{ r.excess }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{{ realisedCheck().total }}</td>
                <td>{{ assumedCheck().total }}</td>
                <td>{{ c.excess?.total ?? (c.excess ? 'unknown' : '—') }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="small" data-testid="ei-cd-sum">
          @if (realisedCheck().checkable) {
            @if (realisedCheck().exact) {
              Realised spread + delay + slippage + commission = {{ realisedCheck().sum }}, the
              total, exactly.
            } @else {
              <span class="bad"
                >Realised components sum to {{ realisedCheck().sum }}, not the total
                {{ realisedCheck().total }}.</span
              >
            }
          } @else {
            The realised total is unknown until every component is known (never a partial sum).
          }
        </p>
        <p class="small muted">
          Commission basis: {{ c.commissionBasis }}.
          @if (c.riskPerUnit !== null) {
            R = {{ c.riskPerUnit }} per unit.
          } @else {
            No stop loss: no R.
          }
          @if (c.pipSize !== null) {
            Pip = {{ c.pipSize }}.
          }
        </p>
      </section>

      @if (hypothetical(); as h) {
        <section class="panel" aria-labelledby="ei-cd-hyp-h" data-testid="ei-cd-hypothetical">
          <h3 id="ei-cd-hyp-h">
            Hypothetical part <span class="pill tone-muted">no actual fill</span>
          </h3>
          <dl class="kv">
            @if (h.unfilledLots !== null) {
              <dt>Unfilled lots</dt>
              <dd>{{ h.unfilledLots }}</dd>
            }
            @if (h.intendedLots !== null) {
              <dt>Intended lots</dt>
              <dd>{{ h.intendedLots }}</dd>
            }
            @if (h.intendedPrice !== null) {
              <dt>Intended price</dt>
              <dd>{{ h.intendedPrice }}</dd>
            }
          </dl>
          @if (h.note) {
            <p class="small">{{ h.note }}</p>
          }
        </section>
      }

      @if (unknowns().length) {
        <section class="panel" aria-labelledby="ei-cd-unk-h" data-testid="ei-cd-unknowns">
          <h3 id="ei-cd-unk-h">Unknown ({{ unknowns().length }})</h3>
          <ul class="plain">
            @for (u of unknowns(); track $index) {
              <li class="small">{{ u }}</li>
            }
          </ul>
        </section>
      }

      <section class="panel" aria-labelledby="ei-cd-rev-h">
        <h3 id="ei-cd-rev-h">Revisions</h3>
        <ul class="plain" data-testid="ei-cd-revisions">
          @for (r of d.revisions; track r.revision) {
            <li class="small">
              <a [routerLink]="[area, 'chains', c.orderId]" [queryParams]="{ asOf: r.knownAtUtc }"
                >revision {{ r.revision }}</a
              >
              · known {{ utc(r.knownAtUtc) }} · <code>{{ r.contentDigest.slice(0, 12) }}</code>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class EiChainPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = EXECUTION_AREA;
  readonly tone = OUTCOME_TONE;
  readonly utc = utc;
  readonly flagTone = flagTone;
  readonly orderId = signal<string>('');
  /** Set on `chains/by-id/:chainId` (a divergence's evidence): one revision by row id. */
  readonly chainId = signal<string>('');
  asOf: string | null = null;
  readonly state = signal<PanelState<ExecutionChainDetail>>(IDLE);
  readonly loading = signal(false);
  private readonly chain = computed(() => this.state().data?.chain ?? null);
  readonly stages = computed(() => (this.chain() ? stageRows(this.chain()!) : []));
  readonly delays = computed(() => (this.chain() ? delayRows(this.chain()!) : []));
  readonly costs = computed(() => (this.chain() ? chainCostRows(this.chain()!) : []));
  readonly realisedCheck = computed(() => chainSumCheck(this.chain()?.realised ?? null));
  readonly assumedCheck = computed(() => chainSumCheck(this.chain()?.assumed ?? null));
  readonly hypothetical = computed(() => (this.chain() ? hypotheticalOf(this.chain()!) : null));
  readonly flags = computed(() => stringsOf(this.chain()?.flags));
  readonly unknowns = computed(() => stringsOf(this.chain()?.unknowns));

  ngOnInit(): void {
    const snap = this.route.snapshot;
    this.orderId.set(snap.paramMap.get('orderId') ?? '');
    this.chainId.set(snap.paramMap.get('chainId') ?? '');
    this.asOf = snap.queryParamMap.get('asOf');
    this.load();
    // A revision link changes only `?asOf=` on the same route: re-read the chain as of that instant.
    const qp = this.route.queryParamMap?.subscribe?.((m) => {
      const next = m.get('asOf');
      if (next !== this.asOf) {
        this.asOf = next;
        this.load();
      }
    });
    if (qp) this.destroyRef.onDestroy(() => qp.unsubscribe());
    if (this.activity) {
      const sub = this.activity
        .changes('chains')
        .subscribe(() => !this.loading() && !this.asOf && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const byId = !!this.chainId();
    const id = positiveId(byId ? this.chainId() : this.orderId());
    if (id === null) {
      this.state.set({
        status: 'notFound',
        data: null,
        message: byId ? 'No such chain id.' : 'No such order id.',
      });
      return;
    }
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    (byId ? this.api.chainById(id, this.asOf) : this.api.chain(id, this.asOf)).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The chain could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The chain could not be read.'));
      },
    });
  }
}
