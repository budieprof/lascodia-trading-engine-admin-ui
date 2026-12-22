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

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import { asOfIso, monthKey, resourceText } from '../../model/discovery-logic';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryCharge } from '../../types/discovery.types';

/**
 * One charge (`GET discovery/charges/{id}?asOf=`): the RI ledger row it attributes (source kind + unique source key),
 * the queue and investigation it is charged to and why, the amount, and the report-only flags. Charges are append-only:
 * `asOf` only decides whether the charge was known then (a charge known later is not found).
 */
@Component({
  selector: 'app-discovery-charge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="dq-cd-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not a charge id.
        <a routerLink="/strategy-intelligence/discovery/charges">All charges</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Charge #{{ id }}</h2>
        <a class="small" routerLink="/strategy-intelligence/discovery/charges">All charges</a>
      </div>
      <form class="filters" (ngSubmit)="applyAsOf()" aria-label="Read the charge as of an instant">
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOfInput"
            data-testid="dq-cd-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Read as of</button>
      </form>
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
      @if (c(); as c) {
        <section class="panel" aria-labelledby="dq-cd-h" data-testid="dq-cd">
          <h3 id="dq-cd-h">{{ c.queue }} · {{ c.sourceKind }}</h3>
          <dl class="kv small">
            <dt>Ledger source</dt>
            <dd data-testid="dq-cd-source">
              <code>{{ c.sourceKey }}</code>
            </dd>
            <dt>Attribution</dt>
            <dd>
              {{ c.attribution }}
              @if (c.investigationId) {
                ·
                <a
                  [routerLink]="['/research-studio/intelligence/investigations', c.investigationId]"
                  >investigation #{{ c.investigationId }}</a
                >
              }
              @if (c.mandateId) {
                ·
                <a [routerLink]="['/research-studio/intelligence/mandates', c.mandateId]"
                  >mandate #{{ c.mandateId }}</a
                >
              }
            </dd>
            <dt>Amount</dt>
            <dd data-testid="dq-cd-amount">{{ res(c.amount) }}</dd>
            <dt>Instrument</dt>
            <dd>
              {{ c.symbol ? c.symbol + ' ' + c.timeframe + ' · ' + c.outcomeFamily : '—' }} ·
              outcomes {{ c.outcomesVisible ? 'visible' : 'not visible' }}
            </dd>
            <dt>Flags</dt>
            <dd>
              {{
                c.freshnessReportOnly
                  ? 'charged while freshness enforcement was off (report-only)'
                  : 'freshness enforced'
              }}
              ·
              {{ c.queueReportOnly ? 'queues in Report mode' : 'queues enforced' }}
            </dd>
            @if (c.note) {
              <dt>Note</dt>
              <dd>{{ c.note }}</dd>
            }
            <dt>Month · occurred · known</dt>
            <dd>
              {{ month(c.periodStartUtc) }} · {{ utc(c.occurredAtUtc) }} · {{ utc(c.knownAtUtc) }}
            </dd>
          </dl>
        </section>
      }
    }
  `,
})
export class DiscoveryChargePageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly utc = utc;
  readonly month = monthKey;
  readonly res = resourceText;
  raw = '';
  id: number | null = null;
  asOf: string | null = null;
  asOfInput = '';
  readonly state = signal<PanelState<DiscoveryCharge>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly c = computed(() => (this.state().status === 'ready' ? this.state().data : null));

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    this.asOf = this.route.snapshot.queryParamMap.get('asOf');
    if (this.asOf) this.asOfInput = this.asOf.slice(0, 16);
    if (this.id !== null) this.load();
  }

  applyAsOf(): void {
    this.asOf = asOfIso(this.asOfInput);
    void this.router.navigate([], { queryParams: { asOf: this.asOf }, replaceUrl: true });
    this.load();
  }

  load(): void {
    if (this.id === null) return;
    this.state.set(LOADING);
    this.api.charge(this.id, this.asOf).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the charge.')),
      error: (e) => this.state.set(failureState(e, 'Could not load the charge.')),
    });
  }
}
