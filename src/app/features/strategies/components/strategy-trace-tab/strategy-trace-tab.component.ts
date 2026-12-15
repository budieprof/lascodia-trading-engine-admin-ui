import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { StrategiesService } from '@core/services/strategies.service';

import {
  refusalText,
  chainTimeline,
  isBlockedState,
  scopeText,
  stateLabel,
  tierLabel,
  type TraceEvent,
} from './strategy-trace.logic';
import type { StrategyTrace, StrategyTraceSignal } from './strategy-trace.types';

/**
 * Strategy detail → Trace tab (engine UI4, GET strategy/{id}/trace): why the strategy did or did not trade, without
 * SQL. The headline names where the newest (or the requested) chain ended; "Last evaluation" lists missing inputs and
 * the checks that held a signal back; each signal is one timeline — Tier-1 / Tier-2 decisions, order states, broker
 * deals (partial fills), EA commands and the position — with links to every item and its correlation id.
 * `?signalId=` / `?orderId=` on the page narrow the trace to one chain.
 */
@Component({
  selector: 'app-strategy-trace-tab',
  standalone: true,
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="trace" aria-live="polite">
      @if (loading() && !trace()) {
        <p class="muted">Loading trace…</p>
      } @else if (error(); as err) {
        <p class="error" role="alert" data-testid="trace-error">{{ err }}</p>
      } @else if (trace(); as t) {
        <header class="headline" [attr.data-tone]="t.verdict.tone" data-testid="trace-verdict">
          <div class="headline-state">
            <span class="badge" [attr.data-tone]="t.verdict.tone">{{
              stateLabel(t.verdict.state)
            }}</span>
            @if (blocked()) {
              <span class="muted small">This is why the strategy is not trading.</span>
            }
          </div>
          <p class="headline-text">{{ t.verdict.summary }}</p>
          <div class="headline-meta muted small">
            <span>{{ scopeText(t) }}</span>
            @if (t.focusSignalId || t.focusOrderId) {
              <a
                [routerLink]="[]"
                [queryParams]="{ signalId: null, orderId: null }"
                queryParamsHandling="merge"
                >Show the newest signals</a
              >
            }
            <button type="button" class="link-btn" (click)="reload()" [disabled]="loading()">
              {{ loading() ? 'Refreshing…' : 'Refresh' }}
            </button>
          </div>
          @for (h of t.hidden; track $index) {
            <p class="hidden-note small" data-testid="trace-hidden">{{ h }}</p>
          }
        </header>

        <section class="card" data-testid="trace-evaluation">
          <h3>Last evaluation</h3>
          <dl class="facts">
            <dt>Status</dt>
            <dd>
              {{ t.status }} · {{ t.lifecycleStage }}
              @if (t.pauseReason) {
                <span class="muted">({{ t.pauseReason }})</span>
              }
            </dd>
            <dt>Last signal</dt>
            <dd>
              {{
                t.evaluation.lastSignalAt
                  ? (t.evaluation.lastSignalAt | date: 'MMM d, HH:mm' : 'UTC') + ' UTC'
                  : 'never'
              }}
            </dd>
            <dt>Newest closed bar</dt>
            <dd>
              {{ t.symbol }} {{ t.timeframe }} ·
              {{
                t.evaluation.latestClosedBarAt
                  ? (t.evaluation.latestClosedBarAt | date: 'MMM d, HH:mm' : 'UTC') + ' UTC'
                  : 'none recorded'
              }}
            </dd>
            @if (t.isScript) {
              <dt>Live script</dt>
              <dd>
                {{ t.evaluation.scriptStatus ?? 'stopped' }}
                @if (t.evaluation.scriptStatusReason) {
                  <span class="muted">— {{ t.evaluation.scriptStatusReason }}</span>
                }
              </dd>
            }
          </dl>
          @if (t.evaluation.missingInputs.length > 0) {
            <h4>Missing inputs</h4>
            <ul class="missing" data-testid="trace-missing">
              @for (m of t.evaluation.missingInputs; track $index) {
                <li>{{ m }}</li>
              }
            </ul>
          } @else {
            <p class="muted small">No missing input found: market data is current.</p>
          }
          @if (t.evaluation.recentChecks.length > 0) {
            <h4>Checks that held a signal back</h4>
            <ul class="checks" data-testid="trace-checks">
              @for (c of t.evaluation.recentChecks; track $index) {
                <li>
                  <time class="muted small">{{ c.at | date: 'MMM d, HH:mm:ss' : 'UTC' }}</time>
                  <span class="check-stage">{{ c.stage }}</span>
                  <span>{{ c.plainReason }}</span>
                </li>
              }
            </ul>
          }
        </section>

        @for (s of t.signals; track s.id) {
          <section class="card chain" [attr.data-signal]="s.id" data-testid="trace-chain">
            <header class="chain-head">
              <h3>
                <a [routerLink]="['/trade-signals', s.id]">Signal #{{ s.id }}</a>
                <span class="muted small"
                  >{{ s.direction }} {{ s.symbol }} ·
                  {{ s.generatedAt | date: 'MMM d, HH:mm' : 'UTC' }} UTC</span
                >
              </h3>
              <span class="badge" [attr.data-tone]="s.verdict.tone">{{
                stateLabel(s.verdict.state)
              }}</span>
            </header>
            <p class="chain-summary">{{ s.verdict.summary }}</p>
            <p class="muted small">
              Correlation id <code>{{ s.correlationId }}</code>
              @for (o of s.orders; track o.id) {
                · order <code>{{ o.correlationId }}</code>
              }
              @if (!focused()) {
                ·
                <a
                  [routerLink]="[]"
                  [queryParams]="{ signalId: s.id, orderId: null }"
                  queryParamsHandling="merge"
                  >trace only this signal</a
                >
              }
            </p>
            <ol class="timeline">
              @for (e of timelineOf(s); track $index) {
                <li [attr.data-tone]="e.tone" [attr.data-kind]="e.kind">
                  <span class="dot" aria-hidden="true"></span>
                  <div class="t-body">
                    <div class="t-head">
                      @if (e.route) {
                        <a [routerLink]="e.route" class="t-title">{{ e.title }}</a>
                      } @else {
                        <span class="t-title">{{ e.title }}</span>
                      }
                      <time class="muted small">{{ e.at | date: 'MMM d, HH:mm:ss' : 'UTC' }}</time>
                    </div>
                    @if (e.detail) {
                      <p class="t-detail">{{ e.detail }}</p>
                    }
                    @if (e.correlationId && e.kind === 'command') {
                      <p class="muted small">
                        correlation <code>{{ e.correlationId }}</code>
                      </p>
                    }
                  </div>
                </li>
              }
            </ol>
            @for (o of s.orders; track o.id) {
              @if (o.deals.length > 0) {
                <table class="deals" [attr.aria-label]="'Broker deals of order ' + o.id">
                  <caption class="muted small">
                    Order #{{
                      o.id
                    }}
                    broker deals{{
                      o.isPartialFill ? ' — partial fill' : ''
                    }}:
                    {{
                      o.filledQuantity ?? 0
                    }}
                    of
                    {{
                      o.quantity
                    }}
                    lots
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Deal</th>
                      <th scope="col">Lots</th>
                      <th scope="col">Price</th>
                      <th scope="col">Time (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of o.deals; track d.ticket) {
                      <tr>
                        <td class="mono">{{ d.ticket }}</td>
                        <td>{{ d.quantity }}</td>
                        <td>{{ d.price }}</td>
                        <td>{{ d.filledAtUtc | date: 'MMM d, HH:mm:ss' : 'UTC' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            }
          </section>
        } @empty {
          <p class="muted">No signal to trace.</p>
        }
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: var(--text-xs, 12px);
      }
      .error {
        color: var(--danger, #ff3b30);
      }
      .trace {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .card,
      .headline {
        background: var(--bg-secondary, #f7f8fa);
        border: 1px solid var(--border, #e4e7eb);
        border-radius: 6px;
        padding: 12px 16px;
      }
      .headline[data-tone='bad'] {
        border-left: 4px solid var(--danger, #ff3b30);
      }
      .headline[data-tone='warn'] {
        border-left: 4px solid var(--warning, #ff9500);
      }
      .headline[data-tone='ok'] {
        border-left: 4px solid var(--success, #34c759);
      }
      .headline-state {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .headline-text {
        margin: 6px 0;
        font-size: var(--text-sm, 14px);
      }
      .headline-meta {
        display: flex;
        gap: 12px;
        align-items: center;
        flex-wrap: wrap;
      }
      .hidden-note {
        margin: 6px 0 0;
        color: var(--warning, #b25e00);
      }
      .badge {
        font-size: 12px;
        padding: 2px 8px;
        border-radius: 10px;
        background: var(--bg-tertiary, #eceef1);
        white-space: nowrap;
      }
      .badge[data-tone='bad'] {
        background: rgba(255, 59, 48, 0.15);
      }
      .badge[data-tone='warn'] {
        background: rgba(255, 149, 0, 0.18);
      }
      .badge[data-tone='ok'] {
        background: rgba(52, 199, 89, 0.18);
      }
      h3 {
        margin: 0 0 6px;
        font-size: var(--text-sm, 14px);
        display: flex;
        gap: 8px;
        align-items: baseline;
      }
      h4 {
        margin: 10px 0 4px;
        font-size: 12px;
      }
      .facts {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 12px;
        margin: 0;
        font-size: 12px;
      }
      .facts dt {
        color: var(--text-tertiary);
      }
      .facts dd {
        margin: 0;
      }
      .missing,
      .checks {
        margin: 0;
        padding-left: 18px;
        font-size: 12px;
      }
      .checks li {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .check-stage {
        font-weight: 600;
      }
      .chain-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
      }
      .chain-summary {
        margin: 0 0 4px;
        font-size: 13px;
      }
      .timeline {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
      }
      .timeline li {
        display: flex;
        gap: 8px;
        padding: 4px 0;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        margin-top: 6px;
        flex: none;
        background: var(--text-tertiary, #8e8e93);
      }
      li[data-tone='ok'] .dot {
        background: var(--success, #34c759);
      }
      li[data-tone='warn'] .dot {
        background: var(--warning, #ff9500);
      }
      li[data-tone='bad'] .dot {
        background: var(--danger, #ff3b30);
      }
      li[data-kind='terminal'] .t-title {
        font-weight: 700;
      }
      .t-head {
        display: flex;
        gap: 8px;
        align-items: baseline;
        flex-wrap: wrap;
      }
      .t-title {
        font-size: 13px;
      }
      .t-detail {
        margin: 2px 0 0;
        font-size: 12px;
      }
      .deals {
        margin-top: 8px;
        font-size: 12px;
        border-collapse: collapse;
      }
      .deals caption {
        text-align: left;
      }
      .deals th,
      .deals td {
        padding: 2px 10px 2px 0;
        text-align: left;
      }
      .mono,
      code {
        font-family: var(--font-mono, monospace);
        font-size: 11px;
      }
      .link-btn {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 12px;
      }
    `,
  ],
})
export class StrategyTraceTabComponent {
  private readonly strategies = inject(StrategiesService);

  readonly strategyId = input.required<number>();
  readonly signalId = input<number | null>(null);
  readonly orderId = input<number | null>(null);

  readonly trace = signal<StrategyTrace | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly focused = computed(() => !!(this.signalId() || this.orderId()));
  readonly blocked = computed(() => isBlockedState(this.trace()?.verdict.state));

  protected readonly stateLabel = stateLabel;
  protected readonly tierLabel = tierLabel;
  protected readonly scopeText = scopeText;

  private readonly timelines = new WeakMap<StrategyTraceSignal, TraceEvent[]>();
  private request = 0;

  constructor() {
    effect(() => {
      const id = this.strategyId();
      const focus = { signalId: this.signalId(), orderId: this.orderId() };
      untracked(() => this.load(id, focus));
    });
  }

  reload(): void {
    this.load(this.strategyId(), { signalId: this.signalId(), orderId: this.orderId() });
  }

  timelineOf(s: StrategyTraceSignal): TraceEvent[] {
    let t = this.timelines.get(s);
    if (!t) {
      t = chainTimeline(s);
      this.timelines.set(s, t);
    }
    return t;
  }

  private load(id: number, focus: { signalId: number | null; orderId: number | null }): void {
    const ticket = ++this.request;
    this.loading.set(true);
    this.strategies.getTrace(id, focus).subscribe({
      next: (res) => {
        if (ticket !== this.request) return; // a newer request superseded this answer
        this.loading.set(false);
        if (res.status && res.data) {
          this.error.set(null);
          this.trace.set(res.data);
        } else {
          this.trace.set(null);
          this.error.set(refusalText(res.responseCode, res.message));
        }
      },
      // The engine answers a -403 with HTTP 403 and the envelope as the body.
      error: (err: { error?: { responseCode?: string | null; message?: string | null } }) => {
        if (ticket !== this.request) return;
        this.loading.set(false);
        this.trace.set(null);
        this.error.set(refusalText(err?.error?.responseCode, err?.error?.message));
      },
    });
  }
}
